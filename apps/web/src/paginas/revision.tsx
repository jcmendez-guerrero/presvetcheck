import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Search, XCircle } from 'lucide-react';
import { lineasSinRespuesta, type AvisoContacto, type RecetaConfirmadaInput } from '@mmx/shared';
import { ApiError, api, get, post, put } from '../lib/api';
import { CN, fecha, type Motivo } from '../lib/textos';
import { ListaMotivos } from '../componentes/estado';
import { Pagina } from '../componentes/layout';
import { EstadoBusqueda, ListaResultados } from '../componentes/estado-busqueda';
import { RelacionarSiweb } from '../componentes/relacionar-siweb';
import { TextoReconocido, VisorReceta } from '../componentes/visor-receta';

export { TextoReconocido };
import { Boton, Campo, Cargando, Etiqueta, Info, Mensaje, Tarjeta } from '../componentes/ui';
import { AYUDA } from '../lib/ayudas';
import { useBusquedaMedicamentos } from '../lib/busqueda';
import { documentoValido } from '@mmx/domain';
import { editar, type DatosVeterinario } from '../lib/ficha-veterinario';
import { CampoDeVeterinario, FichaVeterinario } from '../componentes/ficha-veterinario';
import { AvisosContacto } from '../componentes/avisos-contacto';
import { SelectorEspecie, useEspecies } from '../componentes/selector-especie';

type Linea = NonNullable<RecetaConfirmadaInput['lineas']>[number];
interface RecetaApi {
  id: string;
  estado: string;
  imagenes: { pagina: number; url: string; mime: string }[];
  /** escaneo | manual (alta sin imagen, specs/011). */
  origen?: string;
  motivoAlta?: string | null;
  custodiaPapel?: string | null;
  confirmacion: RecetaConfirmadaInput | null;
  dudosos: string[];
  /** Resultado de la lectura automática (null si no se pudo leer). */
  extraccion: { ocrTexto: string | null; modelo: string } | null;
  /** Lo que se leyó, antes de cualquier corrección. */
  extraido: { especie?: { texto?: string | null }; lineas?: { orden: number }[] } | null;
  /** Líneas guardadas; `entregada`, si tienen alguna entrega, aunque sea en parte. */
  lineas: { orden: number; entregada: boolean }[];
  correcciones: { campo: string; corregido: unknown; porNombre: string; at: string }[];
}
/** Datos de CIMAVet de la presentación elegida (GET /api/medicamentos/presentaciones/:cn/resumen). */
interface ResumenCimavet {
  cn: string;
  nregistro: string;
  presentacion: string;
  medicamento: string;
  labtitular: string | null;
  comerc: boolean;
  forma: string | null;
  principiosActivos: string | null;
  concentracion: string | null;
  autorizadoEspecie: boolean | null;
  psum: boolean | null;
}
interface StockFefo {
  estado: string;
  propuesta: {
    disponibleTotal: number;
    recomendado: { lote: string; caducidad: string | null } | null;
  } | null;
  fracciones: { estado: string; formatos: { formato: string; disponible: number }[] } | null;
}
interface Validez {
  validaHasta: string;
  caso: string;
  plazoMaximo: string;
  caducada: boolean;
}
const fechaEs = (iso: string) => iso.split('-').reverse().join('/');
const resumenDe = (cn: string, especie: number | null) =>
  get<ResumenCimavet>(
    `/api/medicamentos/presentaciones/${cn}/resumen${especie ? `?especie=${especie}` : ''}`,
  );

interface Candidato {
  cn: string;
  nregistro: string;
  nombre: string;
  labtitular: string | null;
  comerc: boolean | null;
  puntuacion: number;
  autorizadoEspecie: boolean | null;
}

/** Guarda la revisión y devuelve los avisos sobre el veterinario y la clínica (specs/027). */
const guardar = async (id: string, r: RecetaConfirmadaInput) =>
  (await put<{ avisos?: AvisoContacto[] }>(`/api/recetas/${id}/confirmacion`, r)).avisos ?? [];

/**
 * El borrador nunca va marcado como comprobado: eso solo lo guarda el botón que confirma. Si no, un dato a medio
 * escribir registraría al veterinario en Siweb360, donde no se puede borrar (specs/027).
 */
const guardarBorrador = (id: string, r: RecetaConfirmadaInput) =>
  put(`/api/recetas/${id}/confirmacion`, { ...r, comprobadoConOriginal: false, registroDiferido: false });

/** Pantalla de revisión obligatoria (SPEC §4.1.1.3, §8.3). */
export function Revision() {
  const { id } = useParams({ from: '/recetas/$id/revision' });
  const nav = useNavigate();
  // Siempre del servidor al entrar: la copia en caché puede ser anterior a lo guardado (al volver del resultado).
  const q = useQuery({
    queryKey: ['receta', id],
    queryFn: () => get<RecetaApi>(`/api/recetas/${id}`),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const [r, setR] = useState<RecetaConfirmadaInput | null>(null);
  const [msg, setMsg] = useState<{ t: 'ok' | 'error'; m: string } | null>(null);
  const [sinGuardar, setSinGuardar] = useState<string | null>(null);
  const [faltan, setFaltan] = useState<Motivo[] | null>(null);
  const [comprobando, setComprobando] = useState(false);
  const [avisarSinRespuesta, setAvisarSinRespuesta] = useState(false);
  const [avisos, setAvisos] = useState<AvisoContacto[]>([]);
  const plataformas = useQuery({
    queryKey: ['plataformas'],
    queryFn: () =>
      get<{ id: string; nombre: string; reconocidaMapa: boolean | null }[]>('/api/admin/plataformas'),
  });
  const especies = useEspecies();
  const cambiado = useRef(false);

  // Validez con los datos del formulario: el aviso de caducada sale aquí, antes de enviar.
  const claveValidez = r && [
    r.fechaEmision,
    r.plazoValidezDeclarado,
    r.tipoTratamiento,
    r.antimicrobianos,
    r.especieProduccion,
    r.cronicoPlanSanitario,
    r.fechaOriginal,
    (r.lineas ?? []).map((l) => [l.nregistro, l.enReceta]),
  ];
  const validez = useQuery({
    queryKey: ['validez', id, JSON.stringify(claveValidez)],
    queryFn: () => post<{ validez: Validez | null }>(`/api/recetas/${id}/validez`, r),
    enabled: !!r?.fechaEmision,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (q.data && q.isFetchedAfterMount && !r)
      setR(q.data.confirmacion ?? ({ tipo: 'papel', lineas: [{ orden: 1 }] } as RecetaConfirmadaInput));
  }, [q.data, q.isFetchedAfterMount, r]);

  // Borrador en servidor: no se pierden datos al recargar ni al salir de la página (SPEC §8).
  const pendiente = useRef<RecetaConfirmadaInput | null>(null);
  const enviando = useRef<Promise<boolean>>(Promise.resolve(true));
  /** Si falla, se avisa y lo escrito se vuelve a enviar con el siguiente cambio o al salir (specs/032). */
  const guardarYAvisar = useCallback(
    (x: RecetaConfirmadaInput) =>
      (enviando.current = guardarBorrador(id, x).then(
        () => {
          setSinGuardar(null);
          return true;
        },
        (e: unknown) => {
          pendiente.current ??= x;
          setSinGuardar(e instanceof ApiError ? e.message : 'Comprueba la conexión.');
          return false;
        },
      )),
    [id],
  );
  useEffect(() => {
    if (!r || !cambiado.current) return;
    pendiente.current = r;
    const t = setTimeout(() => {
      // Vacío si entretanto se ha confirmado.
      if (!pendiente.current) return;
      pendiente.current = null;
      void guardarYAvisar(r);
    }, 1000);
    return () => clearTimeout(t);
  }, [r, guardarYAvisar]);
  useEffect(
    () => () => {
      if (pendiente.current) void guardarBorrador(id, pendiente.current).catch(() => {});
    },
    [id],
  );

  if (!q.data || !r) return <Cargando />;
  const manual = q.data.origen === 'manual';
  const dud = (k: string) => q.data.dudosos.includes(k);
  const set = (f: (x: RecetaConfirmadaInput) => RecetaConfirmadaInput) => {
    cambiado.current = true;
    setR((x) => (x ? f(x) : x));
  };
  const v = r.veterinario ?? {};
  const setLinea = (i: number, l: Partial<Linea>) =>
    set((x) => ({ ...x, lineas: (x.lineas ?? []).map((y, j) => (j === i ? { ...y, ...l } : y)) }));
  const txt = (s: string) => (s.trim() === '' ? null : s);
  // Con más de un medicamento leído, la persona dice de cada uno si está en la receta (specs/032).
  const detectadas = manual ? [] : (q.data.extraido?.lineas ?? []);
  const sinRespuesta = lineasSinRespuesta(detectadas, r.lineas ?? []);
  // Si las reglas no dicen si la especie es productora de alimentos, lo dice la persona (specs/037).
  const produccionSinConstar = especies.data?.find((e) => e.id === r.especie?.especieId)?.produccion === null;

  // Datos obligatorios (firma, fechas, colegiado…) que impiden dispensar: se avisan aquí, antes de seguir,
  // para corregirlos con la receta delante. `continuar` permite ver el resultado igualmente.
  const evaluar = async (continuar = false) => {
    if (sinRespuesta.length) {
      setAvisarSinRespuesta(true);
      document.querySelector<HTMLElement>(`input[name="en-receta-${sinRespuesta[0]}"]`)?.focus();
      return;
    }
    if (produccionSinConstar && !r.especieProduccionRespondida) {
      setMsg({ t: 'error', m: 'Indica si el animal es productor de alimentos.' });
      document.querySelector<HTMLElement>('input[name="especie-produccion"]')?.focus();
      return;
    }
    setMsg(null);
    setComprobando(true);
    try {
      // Un borrador que llegara después desharía la confirmación.
      pendiente.current = null;
      await enviando.current;
      pendiente.current = null;
      const nuevos = await guardar(id, r);
      setSinGuardar(null);
      setAvisos(nuevos);
      if (!continuar) {
        const c = await post<{ incidencias: Motivo[] }>(`/api/recetas/${id}/comprobar`);
        if (c.incidencias.length) {
          setFaltan(c.incidencias);
          setTimeout(() => {
            document.getElementById('resumen-errores')?.focus();
          }, 50);
          return;
        }
      }
      setFaltan(null);
      await nav({
        to: '/recetas/$id/resultado',
        params: { id },
        search: nuevos.length ? { avisos: nuevos.join(',') } : {},
      });
    } catch (e) {
      // Si no se ha podido confirmar, lo escrito se guarda como borrador al salir.
      pendiente.current ??= r;
      setMsg({
        t: 'error',
        m: e instanceof ApiError ? e.message : 'Error al guardar',
      });
    } finally {
      setComprobando(false);
    }
  };

  return (
    <Pagina
      titulo="Revisión de datos"
      descripcion="Comprueba cada dato con la receta original. Los campos marcados «Revisar» se han leído con poca seguridad o no se han encontrado."
    >
      {!q.data.extraccion && !manual && (
        <Mensaje tipo="aviso">
          No se ha podido leer la receta automáticamente (el servicio no ha respondido a tiempo o no está
          configurado). Introduce los datos a mano.
        </Mensaje>
      )}
      {sinGuardar && (
        <div className="sticky top-[calc(var(--altura-cabecera)+8px)] z-10">
          <Mensaje tipo="error">Lo que escribes no se está guardando. {sinGuardar}</Mensaje>
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
        {manual && !q.data.imagenes.length ? (
          <Tarjeta titulo="Receta dada de alta a mano, sin imagen">
            <p className="text-sm">
              <span className="font-semibold">Motivo:</span> {q.data.motivoAlta}
            </p>
            {q.data.custodiaPapel && (
              <p className="mt-1 text-sm">
                <span className="font-semibold">Receta en papel guardada en:</span> {q.data.custodiaPapel}
              </p>
            )}
            <p className="mt-3 text-sm text-texto-atenuado">
              Elige el medicamento y la especie de la lista de CIMAVet: la forma, el principio activo y la
              concentración se rellenan solos.
            </p>
            <label className="mt-4 flex min-h-11 cursor-pointer flex-col gap-1 text-sm">
              <span className="font-medium">Adjuntar imagen de la receta (opcional)</span>
              <input
                data-testid="adjuntar-imagen"
                type="file"
                accept="image/png,image/jpeg,image/heic,application/pdf"
                onChange={async (e) => {
                  const fichero = e.target.files?.[0];
                  if (!fichero) return;
                  const fd = new FormData();
                  fd.append('pagina', fichero, fichero.name);
                  try {
                    await api('POST', `/api/recetas/${id}/imagenes`, fd);
                    await q.refetch();
                  } catch (err) {
                    setMsg({
                      t: 'error',
                      m: err instanceof ApiError ? err.message : 'No se ha podido adjuntar la imagen',
                    });
                  }
                }}
              />
            </label>
          </Tarjeta>
        ) : (
          <VisorReceta imagenes={q.data.imagenes} ocrTexto={q.data.extraccion?.ocrTexto} />
        )}

        <div className="flex flex-col gap-5">
          {faltan && faltan.length > 0 && (
            <div
              id="resumen-errores"
              role="alert"
              tabIndex={-1}
              aria-labelledby="titulo-resumen-errores"
              className="rounded-xl border-2 border-noconforme bg-noconforme-bg/85 p-4 shadow-sm focus:outline-none focus:ring-3 focus:ring-dorado"
            >
              <h2
                id="titulo-resumen-errores"
                className="flex items-center gap-2 text-base font-bold text-noconforme"
              >
                <XCircle aria-hidden className="h-5 w-5 shrink-0" />
                <span>
                  Hay {faltan.length} {faltan.length === 1 ? 'incidencia' : 'incidencias'} que revisar con la
                  receta original:
                </span>
              </h2>
              <div className="mt-3">
                <ListaMotivos motivos={faltan} />
              </div>
            </div>
          )}
          <Tarjeta titulo="1 · Para dispensar">
            <p className="mb-3 text-sm text-texto-atenuado">
              Lo imprescindible para saber si se puede dispensar y cruzarlo con el envase que vas a entregar.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2 rounded-lg border border-dashed border-borde-campo p-3 bg-fondo">
                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={r.modo === 'retrospectivo'}
                    onChange={(e) =>
                      set((x) => ({
                        ...x,
                        modo: e.target.checked ? 'retrospectivo' : 'en_vivo',
                        fechaOriginal: e.target.checked
                          ? x.fechaOriginal || new Date().toISOString().slice(0, 10)
                          : null,
                      }))
                    }
                  />
                  <span className="text-sm font-medium">
                    Modo formación (retrospectivo)
                    <span className="block text-sm font-normal text-texto-atenuado">
                      Permite revisar y practicar con transacciones históricas donde los medicamentos ya
                      fueron entregados.
                    </span>
                  </span>
                </label>
                {r.modo === 'retrospectivo' && (
                  <div className="mt-2 max-w-xs">
                    <Campo
                      etiqueta="Fecha original de dispensación"
                      type="date"
                      value={r.fechaOriginal ?? ''}
                      onChange={(e) => set((x) => ({ ...x, fechaOriginal: e.target.value || null }))}
                    />
                  </div>
                )}
              </div>
              <label className="flex flex-col gap-1 text-sm">
                <Etiqueta texto="Tipo de receta" info={AYUDA.tipo} />
                <select
                  className="min-h-11 rounded-lg border px-2"
                  value={r.tipo}
                  onChange={(e) => set((x) => ({ ...x, tipo: e.target.value as 'papel' | 'electronica' }))}
                >
                  <option value="papel">Papel</option>
                  <option value="electronica">Electrónica</option>
                </select>
              </label>
              <label className="flex items-center gap-3 self-end pb-2">
                <input
                  type="checkbox"
                  className="h-6 w-6"
                  checked={!!r.antimicrobianos}
                  onChange={(e) => set((x) => ({ ...x, antimicrobianos: e.target.checked }))}
                />
                <span>
                  Receta de antimicrobianos <Info texto={AYUDA.antimicrobianos} />{' '}
                  {dud('receta.antimicrobianos') && (
                    <span className="rounded bg-dorado/30 px-1.5 text-xs">Revisar</span>
                  )}
                  <span className="block text-sm text-texto-atenuado">
                    Validez de 5 días y declaración del art. 107.3 y 4 en cada medicamento
                  </span>
                </span>
              </label>
              {r.tipo === 'electronica' && (
                <label className="flex flex-col gap-1 text-sm">
                  <Etiqueta texto="Plataforma" info={AYUDA.plataforma} />
                  <select
                    className="min-h-11 rounded-lg border px-2"
                    value={r.plataformaId ?? ''}
                    onChange={(e) => set((x) => ({ ...x, plataformaId: txt(e.target.value) }))}
                  >
                    <option value="">(No figura en la lista)</option>
                    {plataformas.data?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                        {p.reconocidaMapa === null
                          ? ' (pendiente de verificar)'
                          : p.reconocidaMapa
                            ? ''
                            : ' (no reconocida)'}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Campo
                etiqueta="Nº de receta"
                info={AYUDA.numero}
                dudoso={dud('receta.numero')}
                value={r.numero ?? ''}
                onChange={(e) => set((x) => ({ ...x, numero: txt(e.target.value) }))}
              />
              <div className="flex flex-col gap-1">
                <Campo
                  etiqueta="Fecha de emisión"
                  info={AYUDA.fechaEmision}
                  type="date"
                  dudoso={dud('receta.fechaEmision')}
                  value={r.fechaEmision ?? ''}
                  onChange={(e) => set((x) => ({ ...x, fechaEmision: txt(e.target.value) }))}
                />
                {manual && (
                  <Campo
                    data-testid="fecha-entrega"
                    etiqueta="Fecha en que se entregó"
                    ayuda="La validez de la receta se comprueba en esta fecha"
                    type="date"
                    value={r.fechaOriginal ?? ''}
                    onChange={(e) => set((x) => ({ ...x, fechaOriginal: txt(e.target.value) }))}
                  />
                )}
                {r.fechaEmision && validez.data?.validez && (
                  <p
                    data-testid="aviso-validez"
                    className={`rounded-lg px-2 py-1 text-sm font-semibold ${validez.data.validez.caducada ? 'bg-noconforme-bg text-noconforme' : 'text-texto-atenuado'}`}
                  >
                    {validez.data.validez.caducada
                      ? `Receta caducada: era válida hasta el ${fechaEs(validez.data.validez.validaHasta)} (plazo máximo ${validez.data.validez.plazoMaximo}). No se puede dispensar.`
                      : `Válida hasta el ${fechaEs(validez.data.validez.validaHasta)} (plazo máximo ${validez.data.validez.plazoMaximo})`}
                  </p>
                )}
                {/* Modo formación: la API rechaza una fecha original fuera de la emisión y hoy (specs/017, FR-012). */}
                {validez.error instanceof ApiError && (
                  <p
                    data-testid="error-validez"
                    role="alert"
                    className="rounded-lg bg-noconforme-bg px-2 py-1 text-sm font-semibold text-noconforme"
                  >
                    {validez.error.message}
                  </p>
                )}
              </div>
              <label className="flex flex-col gap-1 text-sm">
                <Etiqueta
                  texto="Tipo de dispensación"
                  info={AYUDA.tipoDispensacion}
                  dudoso={dud('receta.tipoDispensacion')}
                />
                <select
                  className="min-h-11 rounded-lg border px-2"
                  value={r.tipoDispensacion ?? ''}
                  onChange={(e) =>
                    set((x) => ({ ...x, tipoDispensacion: (txt(e.target.value) as never) ?? null }))
                  }
                >
                  <option value="">(No consta)</option>
                  <option value="dispensacion">De dispensación</option>
                  <option value="botiquin">De botiquín</option>
                  <option value="no_dispensacion">De no dispensación</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <Etiqueta
                  texto="Clase de prescripción"
                  info={AYUDA.clasePrescripcion}
                  dudoso={dud('receta.clasePrescripcion')}
                />
                <select
                  className="min-h-11 rounded-lg border px-2"
                  value={r.clasePrescripcion ?? ''}
                  onChange={(e) =>
                    set((x) => ({ ...x, clasePrescripcion: (txt(e.target.value) as never) ?? null }))
                  }
                >
                  <option value="">(No consta: se bloquea la sustitución)</option>
                  <option value="ordinaria">Ordinaria</option>
                  <option value="excepcional">Excepcional</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <Etiqueta texto="Tipo de tratamiento" info={AYUDA.tipoTratamiento} />
                <select
                  className="min-h-11 rounded-lg border px-2"
                  value={r.tipoTratamiento ?? ''}
                  onChange={(e) =>
                    set((x) => ({ ...x, tipoTratamiento: (txt(e.target.value) as never) ?? null }))
                  }
                >
                  <option value="">(No consta: agudo)</option>
                  <option value="agudo">Agudo</option>
                  <option value="cronico">Crónico</option>
                  <option value="preventivo">Preventivo</option>
                </select>
              </label>
            </div>
          </Tarjeta>

          <Tarjeta titulo="Veterinario">
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo
                etiqueta="Nº de colegiado"
                info={AYUDA.vetColegiado}
                dudoso={dud('receta.veterinarioNumColegiado')}
                value={v.numColegiado ?? ''}
                onChange={(e) => {
                  const num = txt(e.target.value);
                  set((x) => ({ ...x, veterinario: editar(x.veterinario ?? {}, 'numColegiado', num) }));
                }}
              />
            </div>
            <label className="mt-3 flex items-center gap-3">
              <input
                type="checkbox"
                className="h-6 w-6"
                checked={!!r.talonarioColegial}
                onChange={(e) => set((x) => ({ ...x, talonarioColegial: e.target.checked }))}
              />
              <span>
                Talonario colegial con numeración que incluye el nº de colegiado{' '}
                <Info texto={AYUDA.talonario} />
              </span>
            </label>
            <label className="mt-2 flex items-center gap-3">
              <input
                data-testid="firma"
                type="checkbox"
                className="h-6 w-6"
                checked={!!r.firmaConfirmada}
                onChange={(e) => set((x) => ({ ...x, firmaConfirmada: e.target.checked }))}
              />
              <span>
                {r.tipo === 'papel'
                  ? 'Tiene firma manuscrita en el original (no es una copia)'
                  : 'Consta el registro de emisión en la plataforma'}{' '}
                <Info texto={AYUDA.firma} />
              </span>
            </label>
          </Tarjeta>

          <Tarjeta titulo="Animal">
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectorEspecie
                etiqueta={manual ? 'Especie' : `Especie (leído: ${q.data.extraido?.especie?.texto ?? '—'})`}
                info={AYUDA.especie}
                valor={r.especie?.especieId ?? null}
                nombre={r.especie?.texto}
                onElegir={(e) =>
                  set((x) => ({
                    ...x,
                    especie: { texto: e?.nombre ?? null, especieId: e?.id ?? null },
                    especieProduccion: e?.produccion ?? false,
                    especieProduccionRespondida: false,
                  }))
                }
              />
              {produccionSinConstar ? (
                <fieldset>
                  <legend className="font-medium">
                    ¿Es un animal productor de alimentos? <Info texto={AYUDA.produccion} />
                  </legend>
                  <div className="flex gap-6">
                    {[true, false].map((si) => (
                      <label key={String(si)} className="flex min-h-11 items-center gap-2">
                        <input
                          type="radio"
                          name="especie-produccion"
                          className="h-6 w-6"
                          checked={!!r.especieProduccionRespondida && !!r.especieProduccion === si}
                          onChange={() =>
                            set((x) => ({ ...x, especieProduccion: si, especieProduccionRespondida: true }))
                          }
                        />
                        {si ? 'Sí' : 'No'}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : (
                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-6 w-6"
                    checked={!!r.especieProduccion}
                    onChange={(e) => set((x) => ({ ...x, especieProduccion: e.target.checked }))}
                  />
                  <span>
                    Animal productor de alimentos <Info texto={AYUDA.produccion} />
                  </span>
                </label>
              )}
              {r.especieProduccion && r.tipoTratamiento === 'cronico' && (
                <label className="flex items-center gap-3 sm:col-span-2">
                  <input
                    type="checkbox"
                    className="h-6 w-6"
                    checked={!!r.cronicoPlanSanitario}
                    onChange={(e) => set((x) => ({ ...x, cronicoPlanSanitario: e.target.checked }))}
                  />
                  Confirmo que este tratamiento crónico está en el plan sanitario de la explotación o lo pauta
                  el veterinario de la ADS (validez de 3 meses) <Info texto={AYUDA.cronicoPlan} />
                </label>
              )}
              {r.especieProduccion && (
                <Campo
                  etiqueta="Código REGA"
                  info={AYUDA.rega}
                  dudoso={dud('receta.rega')}
                  value={r.rega ?? ''}
                  onChange={(e) => set((x) => ({ ...x, rega: txt(e.target.value) }))}
                />
              )}
            </div>
          </Tarjeta>

          {detectadas.length > 1 && (
            <Mensaje tipo="aviso">
              Se han detectado {detectadas.length} medicamentos. Indica, para cada uno, si está en la receta.
              Si está pero el propietario no lo quiere, lo podrás marcar en el paso siguiente.
            </Mensaje>
          )}
          {(r.lineas ?? []).map((l, i) => (
            <LineaForm
              key={l.orden}
              l={l}
              i={i}
              dud={dud}
              setLinea={setLinea}
              especie={r.especie?.especieId ?? null}
              pregunta={
                detectadas.length > 1 && (
                  <PreguntaEnReceta
                    l={l}
                    entregado={q.data.lineas.some((x) => x.orden === l.orden && x.entregada)}
                    quitado={q.data.correcciones.findLast((c) => c.campo === `lineas[${i}].enReceta`)}
                    falta={avisarSinRespuesta && sinRespuesta.includes(l.orden)}
                    responder={(enReceta) => setLinea(i, { enReceta })}
                  />
                )
              }
              // No autorizado para la especie = uso en cascada: prescripción excepcional.
              onCascada={() =>
                set((x) => (x.clasePrescripcion ? x : { ...x, clasePrescripcion: 'excepcional' }))
              }
            />
          ))}

          {/* Animales productores de alimentos: los datos de registro se piden antes de dispensar. */}
          {r.especieProduccion && (
            <Tarjeta titulo="Datos de la explotación y del tratamiento (animal de producción)">
              <p className="mb-3 text-sm text-texto-atenuado">
                En animales productores de alimentos estos datos se comprueban antes de dispensar.
              </p>
              <DatosRegistro r={r} set={set} dud={dud} soloLecturaCimavet={manual} />
            </Tarjeta>
          )}
          {/* Alta manual: no hay "anotar después"; todos los datos se completan ahora (specs/011). */}
          {manual && !r.especieProduccion && (
            <Tarjeta titulo="Datos del registro">
              <DatosRegistro r={r} set={set} dud={dud} soloLecturaCimavet />
            </Tarjeta>
          )}

          <Tarjeta>
            <label className="flex items-start gap-3">
              <input
                data-testid="comprobado"
                type="checkbox"
                className="mt-1 h-7 w-7 shrink-0"
                checked={!!r.comprobadoConOriginal}
                // En compañía, el resto de datos de la receta (titular, veterinario, posología…) se transcribe tras
                // dispensar: con esta casilla la persona confirma que constan en la receta.
                onChange={(e) =>
                  set((x) => ({
                    ...x,
                    comprobadoConOriginal: e.target.checked,
                    registroDiferido: e.target.checked && !x.especieProduccion && !manual,
                  }))
                }
              />
              <span>
                <span className="text-lg font-semibold">
                  He comprobado con la receta original los datos para dispensar
                </span>{' '}
                <Info texto={AYUDA.comprobado} />
                {!r.especieProduccion && !manual && (
                  <span className="block text-sm text-texto-atenuado">
                    y que incluye el resto de datos obligatorios (titular, veterinario, indicación,
                    posología), que se anotan después de dispensar.
                  </span>
                )}
              </span>
            </label>
            {msg && <Mensaje tipo={msg.t}>{msg.m}</Mensaje>}
            {avisarSinRespuesta && sinRespuesta.length > 0 && (
              <Mensaje tipo="error">
                Falta indicar si está en la receta: medicamento {sinRespuesta.join(', ')}.
              </Mensaje>
            )}
            <AvisosContacto avisos={avisos} />
            {faltan && (
              <div data-testid="faltan-datos" role="alert" className="mt-4 flex flex-col gap-2">
                <p className="font-semibold text-noconforme">
                  Antes de seguir, revisa {faltan.length === 1 ? 'esto' : `estas ${faltan.length} cosas`} con
                  la receta original:
                </p>
                <ListaMotivos motivos={faltan} />
                <p className="text-sm text-texto-atenuado">
                  Corrige los datos arriba y vuelve a pulsar «Ver qué dispensar». Si de verdad no consta en la
                  receta, puedes continuar: el resultado lo indicará.
                </p>
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-3">
              <Boton
                data-testid="evaluar"
                disabled={!r.comprobadoConOriginal || comprobando}
                onClick={() => void evaluar()}
              >
                {comprobando ? 'Comprobando…' : 'Ver qué dispensar'}
              </Boton>
              {faltan && (
                <Boton variante="secundario" disabled={comprobando} onClick={() => void evaluar(true)}>
                  Continuar igualmente
                </Boton>
              )}
              <Boton
                variante="secundario"
                onClick={() =>
                  void guardarYAvisar(r).then((ok) => setMsg(ok ? { t: 'ok', m: 'Borrador guardado' } : null))
                }
              >
                Guardar borrador
              </Boton>
            </div>
          </Tarjeta>
        </div>
      </div>
    </Pagina>
  );
}

/**
 * Datos para el registro (titular, veterinario, indicación, posología…). En animales de compañía se pueden
 * transcribir después de dispensar si la receta los incluye (dispensación ágil); en producción, antes.
 */
export function DatosRegistro({
  r,
  set,
  dud,
  soloLecturaCimavet = false,
  numFijo = false,
}: {
  r: RecetaConfirmadaInput;
  set: (f: (x: RecetaConfirmadaInput) => RecetaConfirmadaInput) => void;
  dud: (k: string) => boolean;
  /** Alta manual: principio activo, forma y concentración solo pueden venir de CIMAVet (specs/011). */
  soloLecturaCimavet?: boolean;
  /** Registro posterior a la dispensación: el número de colegiado ya no cambia. */
  numFijo?: boolean;
}) {
  const v = r.veterinario ?? {};
  const cambiarVet = (f: (v: DatosVeterinario) => DatosVeterinario) =>
    set((x) => ({ ...x, veterinario: f(x.veterinario ?? {}) }));
  const txt = (s: string) => (s.trim() === '' ? null : s);
  const setLinea = (i: number, l: Partial<Linea>) =>
    set((x) => ({ ...x, lineas: (x.lineas ?? []).map((y, j) => (j === i ? { ...y, ...l } : y)) }));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo
          etiqueta="Indicación"
          info={AYUDA.indicacion}
          dudoso={dud('receta.indicacion')}
          value={r.indicacion ?? ''}
          onChange={(e) => set((x) => ({ ...x, indicacion: txt(e.target.value) }))}
        />
        <Campo
          etiqueta="Nombre del veterinario"
          info={AYUDA.vetNombre}
          dudoso={dud('receta.veterinarioNombre')}
          value={v.nombre ?? ''}
          onChange={(e) => set((x) => ({ ...x, veterinario: { ...v, nombre: txt(e.target.value) } }))}
        />
        <CampoDeVeterinario
          campo="colegio"
          v={v}
          cambiar={cambiarVet}
          etiqueta="Colegio (provincia)"
          info={AYUDA.vetColegio}
          dudoso={dud('receta.veterinarioColegio') || !v.colegio}
          ayuda={v.colegio ? undefined : 'Sin el colegio no se puede registrar al veterinario en Siweb360.'}
        />
        <CampoDeVeterinario
          campo="telefono"
          v={v}
          cambiar={cambiarVet}
          etiqueta="Teléfono del veterinario"
          info={AYUDA.vetTelefono}
          dudoso={dud('receta.veterinarioTelefono')}
        />
        <CampoDeVeterinario
          campo="email"
          v={v}
          cambiar={cambiarVet}
          etiqueta="Correo del veterinario"
          info={AYUDA.vetCorreo}
        />
        <CampoDeVeterinario
          campo="clinica"
          v={v}
          cambiar={cambiarVet}
          etiqueta="Clínica"
          info={AYUDA.vetClinica}
        />
        <CampoDeVeterinario
          campo="direccion"
          v={v}
          cambiar={cambiarVet}
          etiqueta="Dirección del veterinario o de la clínica"
          info={AYUDA.vetDireccion}
          dudoso={dud('receta.veterinarioDireccion')}
        />
        <FichaVeterinario v={v} cambiar={cambiarVet} numFijo={numFijo} />
        <Campo
          etiqueta="Nombre del titular"
          info={AYUDA.titularNombre}
          dudoso={dud('receta.titularNombre')}
          value={r.titular?.nombre ?? ''}
          onChange={(e) => set((x) => ({ ...x, titular: { ...x.titular, nombre: txt(e.target.value) } }))}
        />
        <Campo
          etiqueta="Teléfono del titular"
          info={AYUDA.titularTelefono}
          dudoso={dud('receta.titularTelefono')}
          value={r.titular?.telefono ?? ''}
          onChange={(e) => set((x) => ({ ...x, titular: { ...x.titular, telefono: txt(e.target.value) } }))}
        />
        <Campo
          etiqueta="Dirección del titular (opcional)"
          dudoso={dud('receta.titularDireccion')}
          info={AYUDA.titularDireccion}
          autoComplete="off"
          value={r.titular?.direccion ?? ''}
          onChange={(e) => set((x) => ({ ...x, titular: { ...x.titular, direccion: txt(e.target.value) } }))}
        />
        <Campo
          etiqueta="DNI, NIE u otro documento del titular (opcional)"
          dudoso={dud('receta.titularDni')}
          info={AYUDA.titularDni}
          autoComplete="off"
          value={r.titular?.dni ?? ''}
          onChange={(e) =>
            set((x) => ({ ...x, titular: { ...x.titular, dni: txt(e.target.value.toUpperCase()) } }))
          }
          ayuda={
            !r.titular?.dni || documentoValido(r.titular.dni)
              ? undefined
              : r.titular.dni.startsWith('****')
                ? 'Oculto porque el registro ya está completado. Para cambiarlo, escribe el documento entero.'
                : documentoValido(r.titular.dni, 'OTRO')
                  ? 'No es un DNI ni un NIE: se guarda como pasaporte u otro documento.'
                  : 'El documento no es correcto: si es un DNI o un NIE, revisa la letra'
          }
        />
        <Campo
          etiqueta="Identificación (microchip o lote)"
          info={AYUDA.animalIdentificacion}
          dudoso={dud('receta.animalIdentificacion')}
          value={r.animalIdentificacion ?? ''}
          onChange={(e) => set((x) => ({ ...x, animalIdentificacion: txt(e.target.value) }))}
        />
        <Campo
          etiqueta="Nº de animales"
          info={AYUDA.numAnimales}
          type="number"
          min={1}
          value={r.numAnimales ?? ''}
          onChange={(e) =>
            set((x) => ({ ...x, numAnimales: e.target.value ? Number(e.target.value) : null }))
          }
        />
      </div>
      {(r.lineas ?? []).map((l, i) => {
        // Quitado de la receta: no va al registro, pero los demás conservan su posición.
        if (l.enReceta === false) return null;
        const k = (c: string) => dud(`lineas.${i}.${c}`);
        return (
          <fieldset key={l.orden} className="rounded-xl border border-borde p-3">
            <legend className="px-1 font-semibold">
              Medicamento {l.orden}
              {l.medicamentoTexto ? ` · ${l.medicamentoTexto}` : ''}
            </legend>
            {l.cn && (
              <CimavetRegistro l={l} especie={r.especie?.especieId ?? null} aplicar={(x) => setLinea(i, x)} />
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo
                etiqueta={`Principio(s) activo(s)${l.cn ? ' (de CIMAVet)' : ''}`}
                info={AYUDA.principioActivo}
                dudoso={k('principioActivo')}
                value={l.principioActivoTexto ?? ''}
                readOnly={soloLecturaCimavet}
                onChange={(e) => setLinea(i, { principioActivoTexto: txt(e.target.value) })}
              />
              <Campo
                etiqueta={`Forma farmacéutica${l.cn ? ' (de CIMAVet)' : ''}`}
                info={AYUDA.forma}
                dudoso={k('forma')}
                value={l.formaTexto ?? ''}
                readOnly={soloLecturaCimavet}
                onChange={(e) => setLinea(i, { formaTexto: txt(e.target.value) })}
              />
              <Campo
                etiqueta={`Concentración${l.cn ? ' (de CIMAVet)' : ''}`}
                info={AYUDA.concentracion}
                dudoso={k('concentracion')}
                value={l.concentracionTexto ?? ''}
                readOnly={soloLecturaCimavet}
                onChange={(e) => setLinea(i, { concentracionTexto: txt(e.target.value) })}
              />
              <Campo
                etiqueta="Formato"
                info={AYUDA.formato}
                value={l.formatoTexto ?? ''}
                onChange={(e) => setLinea(i, { formatoTexto: txt(e.target.value) })}
              />
              <Campo
                etiqueta="Vía"
                info={AYUDA.via}
                value={l.posologia?.via ?? ''}
                onChange={(e) => setLinea(i, { posologia: { ...l.posologia, via: txt(e.target.value) } })}
              />
              <Campo
                etiqueta="Dosis"
                info={AYUDA.dosis}
                value={l.posologia?.dosis ?? ''}
                onChange={(e) => setLinea(i, { posologia: { ...l.posologia, dosis: txt(e.target.value) } })}
              />
              <Campo
                etiqueta="Duración (días)"
                info={AYUDA.duracion}
                type="number"
                value={l.posologia?.duracionDias ?? ''}
                onChange={(e) =>
                  setLinea(i, {
                    posologia: {
                      ...l.posologia,
                      duracionDias: e.target.value ? Number(e.target.value) : null,
                    },
                  })
                }
              />
              <Campo
                etiqueta="Tiempo de espera"
                info={AYUDA.tiempoEspera}
                dudoso={k('tiempoEspera')}
                value={l.tiempoEsperaTexto ?? ''}
                onChange={(e) => setLinea(i, { tiempoEsperaTexto: txt(e.target.value) })}
              />
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

/** «¿Está en la receta?», sin respuesta marcada de antemano (specs/032). */
function PreguntaEnReceta({
  l,
  entregado,
  quitado,
  falta,
  responder,
}: {
  l: Linea;
  entregado: boolean;
  /** Última respuesta guardada: quién y cuándo. */
  quitado: RecetaApi['correcciones'][number] | undefined;
  falta: boolean;
  responder: (enReceta: boolean) => void;
}) {
  const nota = `en-receta-${l.orden}-nota`;
  return (
    <fieldset
      className={`mb-4 rounded-xl border p-3 ${falta ? 'border-noconforme' : 'border-borde'}`}
      aria-describedby={entregado || falta ? nota : undefined}
    >
      <legend className="px-1 font-semibold">¿Está el medicamento {l.orden} en la receta?</legend>
      <div className="flex flex-wrap gap-x-6">
        {[true, false].map((valor) => (
          <label key={String(valor)} className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="radio"
              name={`en-receta-${l.orden}`}
              className="h-6 w-6"
              checked={l.enReceta === valor}
              disabled={!valor && entregado}
              onChange={() => responder(valor)}
            />
            {valor ? 'Está en la receta' : 'No está en la receta'}
          </label>
        ))}
      </div>
      {(entregado || falta) && (
        <p id={nota} className={`text-sm font-semibold ${falta ? 'text-noconforme' : ''}`}>
          {falta ? 'Elige una de las dos opciones.' : 'Ya se ha entregado: no se puede quitar.'}
        </p>
      )}
      {l.enReceta === false && quitado?.corregido === false && (
        <p className="text-sm text-texto-atenuado">
          Quitado por {quitado.porNombre} el {fecha(quitado.at)}
        </p>
      )}
    </fieldset>
  );
}

function LineaForm({
  l,
  i,
  dud,
  setLinea,
  especie,
  pregunta,
  onCascada,
}: {
  l: Linea;
  i: number;
  dud: (k: string) => boolean;
  setLinea: (i: number, l: Partial<Linea>) => void;
  especie: number | null;
  pregunta: ReactNode;
  onCascada: () => void;
}) {
  const ficha = useQuery({
    queryKey: ['resumen', l.cn, especie],
    queryFn: () => resumenDe(l.cn as string, especie),
    enabled: !!l.cn,
  });
  // Stock antes de validar: se ve si hay (y cuánto) antes de comprobar la receta (SPEC §4.4).
  const stock = useQuery({
    queryKey: ['stock-revision', l.cn, l.cantidadEnvases],
    queryFn: () => get<StockFefo>(`/api/stock/${l.cn}/fefo?unidades=${l.cantidadEnvases ?? 1}`),
    enabled: !!l.cn,
  });
  const elegir = async (c: Candidato) => {
    setLinea(i, { cn: c.cn, nregistro: c.nregistro });
    setBuscar(false);
    // Forma, principios activos y concentración salen de CIMAVet, no de lo leído.
    const f = await resumenDe(c.cn, especie).catch(() => null);
    if (f)
      setLinea(i, {
        formaTexto: f.forma ?? l.formaTexto ?? null,
        principioActivoTexto: f.principiosActivos ?? l.principioActivoTexto ?? null,
        concentracionTexto: f.concentracion ?? l.concentracionTexto ?? null,
      });
    if (c.autorizadoEspecie === false) onCascada();
  };
  const [busqueda, setBusqueda] = useState(l.medicamentoTexto ?? l.principioActivoTexto ?? '');
  const [buscar, setBuscar] = useState(!l.cn);
  const cand = useBusquedaMedicamentos<Candidato>(busqueda, { especie, activo: buscar });
  const k = (c: string) => dud(`lineas.${i}.${c}`);
  const txt = (s: string) => (s.trim() === '' ? null : s);
  // Nombre y búsqueda en CIMAVet van juntos mientras no se separen: se escribe una sola vez (en cualquiera de
  // los dos) y el otro se rellena solo. Si la persona los cambia por separado, cada uno conserva lo suyo.
  const enSincronia = (l.medicamentoTexto ?? '') === busqueda || !l.medicamentoTexto;
  const cambiarBusqueda = (v: string) => {
    if (enSincronia) setLinea(i, { medicamentoTexto: txt(v) });
    setBusqueda(v);
  };
  const cambiarNombre = (v: string) => {
    if (buscar && (busqueda === (l.medicamentoTexto ?? '') || !busqueda)) setBusqueda(v);
    setLinea(i, { medicamentoTexto: txt(v) });
  };
  if (l.enReceta === false)
    return (
      <Tarjeta titulo={`Medicamento ${l.orden}`}>
        {pregunta}
        <p className="text-texto-atenuado">Quitado: {l.medicamentoTexto ?? 'sin nombre'}</p>
      </Tarjeta>
    );
  return (
    <Tarjeta titulo={`Medicamento ${l.orden}`}>
      {pregunta}
      <div className="mb-4 rounded-xl bg-fondo p-3">
        <p className="font-semibold">
          Medicamento en CIMAVet <Info texto={AYUDA.cimavet} />
        </p>
        {l.cn && !buscar ? (
          <div className="mt-1" data-testid="ficha-cimavet">
            {ficha.data ? (
              <>
                <p className="text-lg font-semibold">{ficha.data.presentacion}</p>
                <p className="text-sm text-texto">
                  {[
                    ficha.data.forma,
                    ficha.data.principiosActivos &&
                      `${ficha.data.principiosActivos}${ficha.data.concentracion ? ` ${ficha.data.concentracion}` : ''}`,
                    ficha.data.labtitular,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {ficha.data.autorizadoEspecie === false && (
                  <p className="mt-1 text-sm font-semibold text-sustituir">
                    No autorizado para esta especie: uso excepcional por cascada
                  </p>
                )}
                {!ficha.data.comerc && (
                  <p className="mt-1 text-sm font-semibold text-sustituir">No comercializado</p>
                )}
                {ficha.data.psum && (
                  <p data-testid="psum-revision" className="mt-1 text-sm font-semibold text-noconforme">
                    Problemas de suministro según CIMAVet
                  </p>
                )}
              </>
            ) : ficha.isError ? (
              <p className="text-sm font-semibold text-noconforme">Este código nacional no está en CIMAVet</p>
            ) : (
              <Cargando texto="Consultando CIMAVet…" />
            )}
            <PanelStock
              s={stock.data}
              cargando={stock.isLoading}
              fallo={stock.isError}
              pedidos={l.cantidadEnvases ?? null}
              cn={l.cn}
              onRelacionado={() => void stock.refetch()}
            />
            <p className="text-sm text-texto-atenuado">
              {CN} <strong>{l.cn}</strong> · nº de registro {l.nregistro}{' '}
              <Boton variante="texto" onClick={() => setBuscar(true)}>
                Cambiar
              </Boton>
            </p>
          </div>
        ) : (
          <>
            <div className="mt-2 flex gap-2">
              <input
                aria-label="Buscar medicamento"
                className="min-h-11 min-w-0 flex-1 rounded-lg border px-3"
                value={busqueda}
                placeholder="Escribe el nombre o el principio activo"
                onChange={(e) => cambiarBusqueda(e.target.value)}
              />
              <Search aria-hidden className="h-6 w-6 self-center text-marca" />
            </div>
            <p className="mt-1 text-sm text-texto-atenuado">
              Elige el medicamento y la presentación exactos. Nunca se elige solo.
            </p>
            <EstadoBusqueda
              estado={cand.estado}
              texto={busqueda}
              resultados={cand.resultados.length}
              onReintentar={cand.reintentar}
            />
            <ListaResultados desfasada={cand.desfasada}>
              <ul className="mt-2 flex flex-col gap-2">
                {cand.resultados.map((c, j) => (
                  <li
                    key={c.cn}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg bg-superficie p-2.5 ring-1 text-texto ${j === 0 ? 'ring-marca' : 'ring-borde'}`}
                  >
                    <span className="text-sm">
                      {c.nombre}
                      <br />
                      <span className="text-texto-atenuado">
                        {CN} {c.cn} · {c.labtitular ?? '—'} {c.comerc === false && '· no comercializado'}
                      </span>
                      {c.autorizadoEspecie === false && (
                        <span className="mt-1 block font-semibold text-sustituir">
                          No autorizado para esta especie (uso excepcional por cascada)
                        </span>
                      )}
                    </span>
                    <Boton
                      data-testid={`elegir-${c.cn}`}
                      variante="secundario"
                      onClick={() => void elegir(c)}
                    >
                      Elegir
                    </Boton>
                  </li>
                ))}
              </ul>
            </ListaResultados>
          </>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo
          etiqueta="Nombre del medicamento (como pone la receta)"
          info={AYUDA.medicamento}
          dudoso={k('medicamento')}
          value={l.medicamentoTexto ?? ''}
          onChange={(e) => cambiarNombre(e.target.value)}
        />
        <Campo
          etiqueta="Nº de envases que pone la receta"
          info={AYUDA.envasesReceta}
          type="number"
          min={1}
          dudoso={k('cantidadEnvases')}
          value={l.cantidadEnvases ?? ''}
          onChange={(e) => setLinea(i, { cantidadEnvases: e.target.value ? Number(e.target.value) : null })}
        />
        <Campo
          etiqueta="Unidades (comprimidos, pipetas…) — solo si la receta las indica"
          info={AYUDA.unidades}
          type="number"
          min={1}
          value={l.unidadesForma ?? ''}
          onChange={(e) => setLinea(i, { unidadesForma: e.target.value ? Number(e.target.value) : null })}
        />
      </div>
      <label className="mt-3 flex items-center gap-3">
        <input
          type="checkbox"
          className="h-6 w-6"
          checked={!!l.declaracionAntimicrobiano?.declarada}
          onChange={(e) =>
            setLinea(i, {
              declaracionAntimicrobiano: e.target.checked ? { declarada: true, finalidad: null } : null,
            })
          }
        />
        <span>
          Consta la declaración del art. 107.3 y 4 del Reglamento (UE) 2019/6 (antimicrobianos){' '}
          <Info texto={AYUDA.declaracion} />
        </span>
      </label>
    </Tarjeta>
  );
}

/** Stock en la farmacia del medicamento elegido, comparado con los envases que pide la receta. */
function PanelStock({
  s,
  cargando,
  fallo,
  pedidos,
  cn,
  onRelacionado,
}: {
  s: StockFefo | undefined;
  cargando: boolean;
  fallo: boolean;
  pedidos: number | null;
  cn: string;
  onRelacionado: () => void;
}) {
  if (cargando) return <Cargando texto="Consultando el stock en Siweb360…" />;
  if (!s && !fallo) return null;
  if (!s || s.estado !== 'OK' || !s.propuesta)
    return (
      <>
        <p className="mt-2 rounded-lg bg-sustituir-bg px-2 py-1 text-sm font-semibold text-sustituir">
          {s?.estado === 'SIN_MAPEO'
            ? 'Sin relación con Siweb360: no se puede validar el stock'
            : 'No se ha podido validar el stock en Siweb360 ahora'}
        </p>
        <RelacionarSiweb
          cn={cn}
          estado={s?.estado === 'SIN_MAPEO' ? 'SIN_MAPEO' : 'NO_DISPONIBLE'}
          onRelacionado={onRelacionado}
        />
      </>
    );
  const hay = s.propuesta.disponibleTotal;
  const falta = pedidos !== null && hay < pedidos;
  const rec = s.propuesta.recomendado;
  const enFraccion = (s.fracciones?.formatos ?? []).filter((f) => f.disponible > 0);
  if (hay === 0 && enFraccion.length > 0)
    return (
      <p
        data-testid="stock-revision"
        className="mt-2 rounded-lg bg-sustituir-bg px-2 py-1 text-sm font-semibold text-sustituir"
      >
        Sin envases completos. En fracción:{' '}
        {enFraccion.map((f) => `${f.formato}, ${f.disponible}`).join(' · ')}
      </p>
    );
  if (hay === 0 && s.fracciones?.estado === 'NO_DISPONIBLE')
    return (
      <p
        data-testid="stock-revision"
        className="mt-2 rounded-lg bg-sustituir-bg px-2 py-1 text-sm font-semibold text-sustituir"
      >
        Sin envases completos. No se han podido comprobar las fracciones en Siweb360.
      </p>
    );
  return (
    <p
      data-testid="stock-revision"
      className={`mt-2 rounded-lg px-2 py-1 text-sm font-semibold ${hay === 0 ? 'bg-noconforme-bg text-noconforme' : falta ? 'bg-sustituir-bg text-sustituir' : 'bg-dispensar-bg text-dispensar'}`}
    >
      {hay === 0 ? 'Sin stock en la farmacia' : `En stock: ${hay} ${hay === 1 ? 'envase' : 'envases'}`}
      {pedidos !== null && ` · la receta pide ${pedidos}`}
      {falta && hay > 0 && ' (no llega)'}
      {rec && ` · lote a usar: ${rec.lote}${rec.caducidad ? ` (caduca el ${fechaEs(rec.caducidad)})` : ''}`}
    </p>
  );
}

const igual = (a: string | null | undefined, b: string | null | undefined) =>
  !a ||
  !b ||
  a
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim() ===
    b
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

/**
 * Registro de salidas: los datos de CIMAVet del medicamento elegido junto a lo transcrito, para verificarlos.
 * Marca lo que no coincide y permite copiar los datos de CIMAVet a los campos.
 */
function CimavetRegistro({
  l,
  especie,
  aplicar,
}: {
  l: Linea;
  especie: number | null;
  aplicar: (x: Partial<Linea>) => void;
}) {
  const f = useQuery({
    queryKey: ['resumen', l.cn, especie],
    queryFn: () => resumenDe(l.cn as string, especie),
    enabled: !!l.cn,
  });
  if (!f.data)
    return f.isError ? (
      <Mensaje tipo="error">Este código nacional no está en CIMAVet</Mensaje>
    ) : f.isFetching ? (
      <Cargando texto="Consultando CIMAVet…" />
    ) : null;
  const d = f.data;
  const filas: [string, string | null, string | null | undefined][] = [
    ['Principio(s) activo(s)', d.principiosActivos, l.principioActivoTexto],
    ['Forma farmacéutica', d.forma, l.formaTexto],
    ['Concentración', d.concentracion, l.concentracionTexto],
  ];
  const distintos = filas.filter(([, c, t]) => !igual(c, t));
  return (
    <div data-testid="cimavet-registro" className="mb-3 rounded-xl bg-fondo p-3 text-sm">
      <p className="font-semibold">
        Según CIMAVet <Info texto={AYUDA.cimavet} />
      </p>
      <p className="font-semibold">{d.presentacion}</p>
      <p className="text-texto-atenuado">
        {CN} {d.cn} · nº de registro {d.nregistro}
        {d.labtitular ? ` · ${d.labtitular}` : ''}
      </p>
      <dl className="mt-2 grid gap-x-3 gap-y-1 sm:grid-cols-[auto_1fr]">
        {filas.map(([e, c, t]) => (
          <div key={e} className="contents">
            <dt className="text-texto-atenuado">{e}</dt>
            <dd className={!igual(c, t) ? 'font-semibold text-sustituir' : ''}>
              {c ?? '—'}
              {!igual(c, t) && <span className="ml-2 text-sm">(transcrito: {t})</span>}
            </dd>
          </div>
        ))}
      </dl>
      {d.psum && <p className="mt-1 font-semibold text-noconforme">Problemas de suministro según CIMAVet</p>}
      {distintos.length > 0 && (
        <Boton
          variante="texto"
          onClick={() =>
            aplicar({
              principioActivoTexto: d.principiosActivos ?? l.principioActivoTexto ?? null,
              formaTexto: d.forma ?? l.formaTexto ?? null,
              concentracionTexto: d.concentracion ?? l.concentracionTexto ?? null,
            })
          }
        >
          Usar los datos de CIMAVet
        </Boton>
      )}
    </div>
  );
}
