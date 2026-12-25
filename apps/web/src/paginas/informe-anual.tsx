import { useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CIFRAS_INFORME,
  MAX_UNIDADES_INFORME,
  textoAvisoInforme,
  type Establecimiento,
  type InformeAnual as Informe,
  type VersionInformeAnual,
} from '@mmx/shared';
import {
  ConfirmarExistencias,
  DialogoMotivo,
  SIN_DATOS_PERSONALES,
} from '../componentes/confirmar-existencias';
import { DocumentoInformeAnual } from '../componentes/documento-informe-anual';
import { Pagina } from '../componentes/layout';
import { Boton, Campo, Cargando, Mensaje, Pildora, Tarjeta } from '../componentes/ui';
import { Check, FilePenLine } from 'lucide-react';
import { ApiError, get, patch, post, put } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fecha, hoyIso } from '../lib/textos';

const consulta = (anio: number) => ({
  queryKey: ['informe-anual', anio],
  queryFn: () => get<Informe>(`/api/informe-anual/${anio}`),
  // Las cifras cambian con cualquier registro: se piden de nuevo al volver a la pantalla.
  staleTime: 0,
  // Mientras se lee Siweb360 en segundo plano, se mira si ha acabado.
  refetchInterval: (q: { state: { data?: Informe | undefined } }) =>
    q.state.data?.confirmacion.listaEstado === 'leyendo' ? 2000 : false,
});

/** Informe anual de existencias (specs/030): datos, confirmación de existencias, documento y versiones definitivas. */
export function InformeAnual() {
  const { tiene } = useAuth();
  const permitido = tiene('veterinaria_responsable', 'admin');
  const { anio: elegido, version } = useSearch({ from: '/informe-anual' });
  const navigate = useNavigate();
  const actual = Number(hoyIso().slice(0, 4));
  // Sin año en la dirección: el anterior si está empezado y sin cerrar; si no, el actual.
  const qActual = useQuery({ ...consulta(actual), enabled: permitido && !elegido });
  const anterior = qActual.data?.calculo.avisos.some((a) => a.codigo === 'ANIO_ANTERIOR_SIN_CERRAR');
  const anio = elegido ?? (qActual.data ? (anterior ? actual - 1 : actual) : null);
  const q = useQuery({ ...consulta(anio ?? actual), enabled: permitido && anio !== null && !version });

  if (!permitido) return <Mensaje tipo="error">No tienes permiso para ver el informe anual.</Mensaje>;
  if (elegido && version) return <Version key={`${elegido}-${version}`} anio={elegido} version={version} />;
  const error = q.error ?? qActual.error;
  if (error)
    return (
      <Mensaje tipo="error">
        {error instanceof ApiError ? error.message : 'No se ha podido cargar el informe.'}
      </Mensaje>
    );
  if (!q.data || !anio) return <Cargando />;
  // Una explicación escrita para otra diferencia no sale en el documento hasta que se revise.
  const documento = explicacionPorRevisar(q.data) ? { ...q.data, explicacion: null } : q.data;
  const anios = [...new Set([...Array.from({ length: 6 }, (_, i) => actual - i), anio])].sort(
    (a, b) => b - a,
  );
  return (
    <>
      <div className="print:hidden">
        <Pagina
          titulo="Informe anual"
          descripcion="Inspección anual de medicamentos veterinarios, con las cifras de los registros de la app."
          acciones={
            <div className="flex items-center gap-3">
              <Estado informe={q.data} />
              <label className="flex items-center gap-2 text-sm font-medium">
                Año
                <select
                  className="min-h-11 rounded-lg border border-borde-campo bg-superficie px-3"
                  value={anio}
                  onChange={(e) =>
                    void navigate({ to: '/informe-anual', search: { anio: Number(e.target.value) } })
                  }
                >
                  {anios.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
            </div>
          }
        >
          <Avisos informe={q.data} />
          {/* Otro año empieza con los formularios limpios. */}
          <DatosYBalance key={anio} informe={q.data} />
          <ConfirmarExistencias key={`existencias-${anio}`} informe={q.data} />
          <DiferenciasYDocumento key={`documento-${anio}`} informe={q.data} />
        </Pagina>
      </div>
      <div className="mt-5 print:mt-0">
        <DocumentoInformeAnual informe={documento} />
      </div>
    </>
  );
}

function Avisos({ informe }: { informe: Informe }) {
  const { avisos } = informe.calculo;
  if (!avisos.length) return null;
  return (
    <Mensaje tipo="aviso">
      <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="Avisos">
        {avisos.map((a) => (
          <li key={a.codigo}>
            {textoAvisoInforme(a)}{' '}
            {a.codigo === 'REGISTROS_INCOMPLETOS' && (
              <Link to="/registros" className="underline">
                Ir a los registros
              </Link>
            )}
            {a.codigo === 'MOVIMIENTOS_SIN_CONFIRMAR' && (
              <a href="#movimientos-sin-confirmar" className="underline">
                Ver los movimientos
              </a>
            )}
            {a.codigo === 'ANIO_ANTERIOR_SIN_CERRAR' && (
              <Link to="/informe-anual" search={{ anio: informe.anio - 1 }} className="underline">
                Abrir el informe de {informe.anio - 1}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Mensaje>
  );
}

const CAMPOS: [keyof Establecimiento, string][] = [
  ['nombre', 'Nombre del establecimiento'],
  ['nif', 'NIF'],
  ['direccion', 'Dirección'],
  ['poblacion', 'Población'],
];
const VACIO: Establecimiento = { nombre: '', nif: '', direccion: '', poblacion: '' };
const ORIGEN: Record<Informe['iniciales']['origen'], string> = {
  primer_informe: 'Es el primer informe: se parte de 0.',
  anio_anterior: 'Son las existencias confirmadas del año anterior.',
  manual: 'Escritas a mano.',
  falta: 'No hay informe definitivo del año anterior: escríbelas.',
};

function DatosYBalance({ informe }: { informe: Informe }) {
  const { iniciales, calculo } = informe;
  const qc = useQueryClient();
  const [datos, setDatos] = useState(informe.establecimiento ?? VACIO);
  const [valor, setValor] = useState(String(iniciales.valor ?? ''));
  const [motivo, setMotivo] = useState(iniciales.motivo ?? '');
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  const guardar = async (accion: () => Promise<unknown>, texto: string) => {
    setMensaje(null);
    setGuardando(true);
    try {
      await accion();
      await qc.invalidateQueries({ queryKey: ['informe-anual'] });
      setMensaje({ tipo: 'ok', texto });
    } catch (e) {
      setMensaje({ tipo: 'error', texto: e instanceof ApiError ? e.message : 'No se ha podido guardar.' });
    } finally {
      setGuardando(false);
    }
  };
  const cambiarIniciales = (body: { iniciales: number | null; inicialesMotivo: string | null }) =>
    guardar(async () => {
      const r = await patch<Informe>(`/api/informe-anual/${informe.anio}`, body);
      setValor(String(r.iniciales.valor ?? ''));
      setMotivo(r.iniciales.motivo ?? '');
    }, 'Existencias iniciales guardadas.');

  // El documento ya lleva el resto de las cifras; estas no salen en él (FR-013).
  const soloPantalla: [string, number][] = [
    ['Robo o pérdida (incluidos en las salidas)', calculo.otrasSalidas.roboPerdida],
    ['Otros motivos (incluidos en las salidas)', calculo.otrasSalidas.otros],
    ['Revisiones de inventario que suman (no cuentan)', calculo.revisiones.entradas],
    ['Revisiones de inventario que restan (no cuentan)', calculo.revisiones.salidas],
  ];
  return (
    <Tarjeta titulo="Paso 1. Datos y balance">
      <div className="flex flex-col gap-6">
        {mensaje && <Mensaje tipo={mensaje.tipo}>{mensaje.texto}</Mensaje>}
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar(
              () => put('/api/informe-anual/establecimiento', datos),
              'Datos del establecimiento guardados.',
            );
          }}
        >
          <h3 className="font-bold">Datos del establecimiento</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {CAMPOS.map(([campo, etiqueta]) => (
              <Campo
                key={campo}
                etiqueta={etiqueta}
                required
                value={datos[campo]}
                onChange={(e) => setDatos({ ...datos, [campo]: e.target.value })}
              />
            ))}
          </div>
          <div>
            <Boton type="submit" variante="secundario" disabled={guardando}>
              Guardar los datos
            </Boton>
          </div>
        </form>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void cambiarIniciales({ iniciales: Number(valor), inicialesMotivo: motivo });
          }}
        >
          <h3 className="font-bold">Existencias a 1 de enero</h3>
          <p className="text-sm text-texto-atenuado">{ORIGEN[iniciales.origen]}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo
              etiqueta="Existencias iniciales (unidades)"
              type="number"
              min={0}
              max={MAX_UNIDADES_INFORME}
              step={1}
              required
              value={valor}
              onChange={(e) => setValor(e.target.value)}
            />
            <Campo
              etiqueta="Motivo del cambio"
              ayuda={SIN_DATOS_PERSONALES}
              required
              minLength={5}
              maxLength={500}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <Boton type="submit" variante="secundario" disabled={guardando}>
              Cambiar las existencias iniciales
            </Boton>
            {iniciales.origen === 'manual' && (
              <Boton
                variante="texto"
                disabled={guardando}
                onClick={() => void cambiarIniciales({ iniciales: null, inicialesMotivo: null })}
              >
                Quitar el cambio
              </Boton>
            )}
          </div>
        </form>
        <div>
          <h3 className="font-bold">Otras cifras del año</h3>
          <p className="text-sm text-texto-atenuado">Solo se ven aquí: no salen en el documento.</p>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm sm:max-w-lg">
            {soloPantalla.map(([concepto, n]) => (
              <div key={concepto} className="contents">
                <dt>{concepto}</dt>
                <dd className="text-right font-semibold">{n}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Tarjeta>
  );
}

function Estado({ informe }: { informe: Informe }) {
  const ultima = informe.versiones[0];
  if (ultima)
    return (
      <Pildora tono="dispensar" icono={<Check aria-hidden />}>
        Definitivo, versión {ultima.version}
      </Pildora>
    );
  return informe.faltaParaDefinitivo.length ? (
    <Pildora tono="sustituir" icono={<FilePenLine aria-hidden />}>
      Borrador
    </Pildora>
  ) : (
    <Pildora tono="pedir" icono={<Check aria-hidden />}>
      Listo para dar por definitivo
    </Pildora>
  );
}

const FALTA: Record<Informe['faltaParaDefinitivo'][number], string> = {
  ANIO_SIN_TERMINAR: 'Que acabe el año.',
  ESTABLECIMIENTO: 'Los datos del establecimiento (paso 1).',
  INICIALES: 'Las existencias a 1 de enero (paso 1).',
  CONFIRMACION: 'Terminar la confirmación de existencias (paso 2).',
  EXPLICACION: 'Revisar y guardar la explicación de las diferencias (paso 3).',
};

const textoDiferencia = (d: number) =>
  d
    ? `Existen diferencias: ${d < 0 ? 'faltan' : 'sobran'} ${Math.abs(d)} unidades.`
    : 'No existen diferencias.';

/** Paso 3: resultado, explicación, impresión y versiones definitivas. El documento va debajo. */
function DiferenciasYDocumento({ informe }: { informe: Informe }) {
  const {
    anio,
    diferencia,
    versiones,
    cambiosDesdeDefinitivo: cambios,
    faltaParaDefinitivo: falta,
  } = informe;
  const ultima = versiones[0];
  const navigate = useNavigate();
  const [confirmando, setConfirmando] = useState(false);
  const { balance } = informe.calculo;
  return (
    <Tarjeta titulo="Paso 3. Diferencias y documento">
      <div className="flex flex-col gap-5">
        {ultima && (
          <Mensaje tipo={cambios?.length ? 'aviso' : 'info'}>
            <p>
              El informe de {anio} ya es definitivo. Lo que ves en esta página es un borrador, por si hay que
              corregirlo.
            </p>
            {cambios && cambios.length > 0 && (
              <>
                <p className="mt-2">Desde la versión {ultima.version} han cambiado estas cifras:</p>
                <ul className="list-disc pl-5" aria-label="Cifras que han cambiado">
                  {cambios.map((c) => (
                    <li key={c.cifra}>
                      {CIFRAS_INFORME[c.cifra]}: eran {c.guardada ?? 'sin dato'} y ahora son{' '}
                      {c.actual ?? 'sin dato'}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Mensaje>
        )}
        {diferencia === null ? (
          <p>El resultado sale al terminar la confirmación de existencias.</p>
        ) : (
          <>
            <p className="font-bold">{textoDiferencia(diferencia)}</p>
            {/* Con otra diferencia, la explicación propuesta es otra. */}
            {diferencia !== 0 && <Explicacion key={diferencia} informe={informe} />}
          </>
        )}
        <div className="flex flex-wrap gap-3">
          <Boton variante="secundario" onClick={() => window.print()}>
            Imprimir o guardar en PDF
          </Boton>
          <Boton disabled={falta.length > 0} onClick={() => setConfirmando(true)}>
            {ultima ? 'Corregir el informe definitivo' : 'Dar por definitivo'}
          </Boton>
        </div>
        {falta.length > 0 && (
          <div className="text-sm">
            <p>Para darlo por definitivo falta:</p>
            <ul className="list-disc pl-5" aria-label="Lo que falta">
              {falta.map((f) => (
                <li key={f}>{FALTA[f]}</li>
              ))}
            </ul>
          </div>
        )}
        {versiones.length > 0 && (
          <div>
            <h3 className="font-bold">Versiones definitivas</h3>
            <ul className="mt-1 flex flex-col gap-1">
              {versiones.map((v) => (
                <li key={v.version}>
                  <Link to="/informe-anual" search={{ anio, version: v.version }} className="underline">
                    Versión {v.version}
                  </Link>{' '}
                  del {fecha(v.creadoAt)}
                  {v.motivoCorreccion && `. Corrección: ${v.motivoCorreccion}`}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {confirmando && (
        <DialogoMotivo
          titulo={ultima ? `Corregir el informe de ${anio}` : `Dar por definitivo el informe de ${anio}`}
          etiqueta={ultima ? 'Motivo de la corrección' : null}
          aceptar={ultima ? `Guardar la versión ${ultima.version + 1}` : 'Dar por definitivo'}
          onCerrar={() => setConfirmando(false)}
          onAceptar={async (motivo) => {
            const { version } = await post<{ version: number }>(`/api/informe-anual/${anio}/definitivo`, {
              huella: informe.huella,
              ...(ultima ? { motivoCorreccion: motivo } : {}),
            });
            void navigate({ to: '/informe-anual', search: { anio, version } });
          }}
        >
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            {(
              [
                ['Existencias a 1 de enero', balance.iniciales],
                ['Entradas', balance.entradas],
                ['Salidas', balance.salidas],
                ['No conformes, incluidos en las salidas', informe.calculo.noConformes.total],
                ['Total a 31 de diciembre', balance.total],
                ['Existencias confirmadas', informe.confirmacion.existencias],
              ] as const
            ).map(([concepto, n]) => (
              <div key={concepto} className="contents">
                <dt>{concepto}</dt>
                <dd className="text-right font-semibold">{n}</dd>
              </div>
            ))}
          </dl>
          {diferencia !== null && <p className="font-bold">{textoDiferencia(diferencia)}</p>}
          {informe.siguienteDefinitivo && (
            <Mensaje tipo="aviso">
              El informe de {anio + 1} ya es definitivo. Esta corrección puede cambiar sus existencias
              iniciales: revísalo después.
            </Mensaje>
          )}
          <p>Después no se puede cambiar. Para corregirlo se crea otra versión.</p>
        </DialogoMotivo>
      )}
    </Tarjeta>
  );
}

const explicacionPorRevisar = (i: Informe) =>
  i.explicacion !== null && i.faltaParaDefinitivo.includes('EXPLICACION');

function Explicacion({ informe }: { informe: Informe }) {
  const qc = useQueryClient();
  const [texto, setTexto] = useState(informe.explicacion ?? informe.explicacionPropuesta ?? '');
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const propuesta = informe.explicacionPropuesta;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setMensaje(null);
        patch(`/api/informe-anual/${informe.anio}`, {
          explicacion: texto,
          explicacionDiferencia: informe.diferencia,
        })
          .then(() => qc.invalidateQueries({ queryKey: ['informe-anual'] }))
          .then(() => setMensaje({ tipo: 'ok', texto: 'Explicación guardada.' }))
          .catch((err: unknown) =>
            setMensaje({
              tipo: 'error',
              texto: err instanceof ApiError ? err.message : 'No se ha podido guardar.',
            }),
          );
      }}
    >
      {explicacionPorRevisar(informe) && (
        <Mensaje tipo="aviso">
          <p>La diferencia ha cambiado desde que se guardó esta explicación. Revísala y guárdala otra vez.</p>
          {propuesta && propuesta !== texto && (
            <Boton variante="texto" onClick={() => setTexto(propuesta)}>
              Usar la propuesta nueva
            </Boton>
          )}
        </Mensaje>
      )}
      <label className="flex flex-col gap-1 text-sm font-medium">
        Explicación de las diferencias
        <textarea
          required
          rows={5}
          maxLength={2000}
          className="rounded-lg border border-borde-campo bg-superficie p-3 text-base font-normal"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
      </label>
      <p className="text-sm text-texto-atenuado">
        {informe.explicacion ? '' : 'Es una propuesta con los motivos de cada lote: revísala y guárdala. '}
        Sale en el documento. {SIN_DATOS_PERSONALES}
      </p>
      {mensaje && <Mensaje tipo={mensaje.tipo}>{mensaje.texto}</Mensaje>}
      <div>
        <Boton type="submit" variante="secundario">
          Guardar la explicación
        </Boton>
      </div>
    </form>
  );
}

/** Versión guardada: solo su copia, sin pedir las cifras actuales (FR-027, SC-004). */
function Version({ anio, version }: { anio: number; version: number }) {
  const q = useQuery({
    queryKey: ['informe-anual', anio, 'version', version],
    queryFn: () => get<VersionInformeAnual>(`/api/informe-anual/${anio}/versiones/${version}`),
    staleTime: Infinity,
  });
  if (q.error)
    return (
      <Mensaje tipo="error">
        {q.error instanceof ApiError ? q.error.message : 'No se ha podido cargar el informe.'}
      </Mensaje>
    );
  if (!q.data) return <Cargando />;
  return (
    <>
      <div className="print:hidden">
        <Pagina
          titulo={`Informe anual ${anio}, versión ${version}`}
          descripcion={`Definitivo desde el ${fecha(q.data.creadoAt)}. Es la copia guardada: no cambia aunque cambien los registros.`}
        >
          {q.data.motivoCorreccion && <p>Motivo de la corrección: {q.data.motivoCorreccion}</p>}
          <div className="flex flex-wrap items-center gap-4">
            <Boton onClick={() => window.print()}>Imprimir o guardar en PDF</Boton>
            <Link to="/informe-anual" search={{ anio }} className="underline">
              Volver al informe de {anio}
            </Link>
          </div>
        </Pagina>
      </div>
      <div className="mt-5 print:mt-0">
        <DocumentoInformeAnual informe={q.data} />
      </div>
    </>
  );
}
