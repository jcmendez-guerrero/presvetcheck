import { useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  MAX_RETIRADAS_LISTA,
  MOTIVOS_RETIRADA,
  TEXTO_MOTIVO_RETIRADA,
  type CrearRetiradaResponse,
  type LotesRetiradaResponse,
  type MotivoRetirada,
  type RetiradaResumen,
} from '@mmx/shared';
import { Pagina } from '../componentes/layout';
import { CampoEscaneo } from '../componentes/escaner';
import {
  ACCIONES_FIJAS,
  Boton,
  CabeceraOrden,
  Campo,
  Cargando,
  Etiqueta,
  FiltrosPlegables,
  FILA_TABLA,
  Mensaje,
  Tarjeta,
  textoOrden,
} from '../componentes/ui';
import { ApiError, get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AYUDA_RETIRADA as AY } from '../lib/ayudas';
import { ordenar, type Orden, type Tabla } from '../lib/registros-tabla';
import { CN, fecha } from '../lib/textos';

/** Retiradas de medicamentos con albarán (specs/018): lista con filtros y alta. */

interface LineaForm {
  clave: number;
  cn: string;
  info: LotesRetiradaResponse | null;
  buscando: boolean;
  errorCn: string | null;
  lote: string;
  caducidad: string;
  unidades: string;
  motivo: MotivoRetirada;
  referenciaAlerta: string;
  nota: string;
  /** '' desconocido · `d:<id>` distribuidor de la app · `t:<nombre>` proveedor importado · 'otro' texto libre. */
  proveedor: string;
  proveedorTexto: string;
  actualizarStock: boolean;
  devueltoPorCliente: boolean;
  /** Valores puestos por la app para el lote actual; se quitan al cambiar de lote o de código nacional. */
  auto: { caducidad: string; proveedor: string };
}

const SIN_AUTO = { caducidad: '', proveedor: '' };

let siguiente = 1;
const nuevaLinea = (): LineaForm => ({
  clave: siguiente++,
  cn: '',
  info: null,
  buscando: false,
  errorCn: null,
  lote: '',
  caducidad: '',
  unidades: '1',
  motivo: 'CADUCADO',
  referenciaAlerta: '',
  nota: '',
  proveedor: '',
  proveedorTexto: '',
  actualizarStock: true,
  devueltoPorCliente: false,
  auto: SIN_AUTO,
});

/** Quita la caducidad y el proveedor que puso la app; lo que haya elegido la persona se queda. */
const sinAuto = (l: LineaForm): LineaForm => ({
  ...l,
  caducidad: l.caducidad === l.auto.caducidad ? '' : l.caducidad,
  proveedor: l.proveedor === l.auto.proveedor ? '' : l.proveedor,
  auto: SIN_AUTO,
});

/** Si el lote está en el registro de entradas, propone su caducidad y, si solo hay uno, su proveedor. */
const proponer = (l: LineaForm): LineaForm => {
  const k = l.info?.lotes.find((x) => x.lote.toLowerCase() === l.lote.trim().toLowerCase());
  if (!k) return l;
  const b = sinAuto(l);
  const unico = k.proveedores.length === 1 ? k.proveedores[0]! : null;
  const auto = {
    caducidad: b.caducidad ? '' : k.caducidad,
    proveedor: b.proveedor || !unico ? '' : unico.id ? `d:${unico.id}` : `t:${unico.nombre}`,
  };
  return { ...b, caducidad: b.caducidad || auto.caducidad, proveedor: b.proveedor || auto.proveedor, auto };
};

const proveedorBody = (l: LineaForm) =>
  l.proveedor.startsWith('d:')
    ? { distribuidorId: l.proveedor.slice(2) }
    : l.proveedor.startsWith('t:')
      ? { texto: l.proveedor.slice(2) }
      : l.proveedor === 'otro' && l.proveedorTexto.trim()
        ? { texto: l.proveedorTexto.trim() }
        : null;

const SELECT = 'min-h-11 rounded-lg border px-2';

export function NuevaRetirada() {
  const { tiene, config } = useAuth();
  const [lineas, setLineas] = useState<LineaForm[]>([nuevaLinea()]);
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<CrearRetiradaResponse | null>(null);
  const todos = useQuery({
    queryKey: ['retiradas-proveedores'],
    queryFn: () => get<{ id: string; nombre: string }[]>('/api/retiradas/proveedores'),
  });
  if (!tiene('empleado', 'veterinaria_responsable', 'admin'))
    return <Mensaje tipo="error">No tienes permiso para registrar retiradas.</Mensaje>;

  const actualizar = (clave: number, f: (l: LineaForm) => LineaForm) =>
    setLineas((ls) => ls.map((l) => (l.clave === clave ? f(l) : l)));
  const cambiar = (clave: number, p: Partial<LineaForm>) => actualizar(clave, (l) => ({ ...l, ...p }));

  const buscar = async (l: LineaForm) => {
    const cn = l.cn.trim();
    if (!/^\d{6,7}$/.test(cn)) return cambiar(l.clave, { errorCn: `${CN}: 6 o 7 cifras`, info: null });
    cambiar(l.clave, { buscando: true, errorCn: null });
    try {
      const info = await get<LotesRetiradaResponse>(`/api/retiradas/lotes?cn=${cn}`);
      // Si entretanto han cambiado el código nacional, esta respuesta ya no es de la línea.
      actualizar(l.clave, (x) =>
        x.cn.trim() === cn ? proponer({ ...x, info, buscando: false }) : { ...x, buscando: false },
      );
    } catch (e) {
      const errorCn = e instanceof ApiError ? e.message : 'No se ha podido buscar';
      actualizar(l.clave, (x) =>
        x.cn.trim() === cn ? { ...x, info: null, buscando: false, errorCn } : { ...x, buscando: false },
      );
    }
  };

  /** DataMatrix: rellena la última línea vacía (o una nueva) con código nacional, lote y caducidad. */
  const escanear = async (raw: string) => {
    setError(null);
    const s = await post<{ ok: boolean; cn: string | null; lote: string | null; caducidad: string | null }>(
      '/api/scan/parse',
      { raw },
    ).catch(() => null);
    if (!s?.ok || !s.cn) return setError('No se ha podido leer el código: escribe los datos del envase');
    const caducidad = s.caducidad ?? '';
    const base = nuevaLinea();
    const leido = {
      clave: base.clave,
      cn: s.cn,
      lote: s.lote ?? '',
      caducidad,
      info: null,
      auto: { caducidad, proveedor: '' },
    };
    // Se mira la última línea al aplicar el cambio: otra lectura puede haberla ocupado mientras tanto.
    setLineas((ls) => {
      const ultima = ls[ls.length - 1]!;
      return ultima.cn.trim()
        ? [...ls, { ...base, ...leido }]
        : [...ls.slice(0, -1), { ...ultima, ...leido }];
    });
    await buscar({ ...base, ...leido });
  };

  const confirmar = async () => {
    setError(null);
    setEnviando(true);
    try {
      const r = await post<CrearRetiradaResponse>('/api/retiradas', {
        ...(nota.trim() ? { nota: nota.trim() } : {}),
        lineas: lineas.map((l) => ({
          cn: l.cn.trim(),
          lote: l.lote.trim(),
          caducidad: l.caducidad,
          unidades: Number(l.unidades),
          motivo: l.motivo,
          ...(l.motivo === 'ALERTA_SANITARIA' ? { referenciaAlerta: l.referenciaAlerta.trim() } : {}),
          ...(l.nota.trim() ? { nota: l.nota.trim() } : {}),
          proveedor: proveedorBody(l),
          actualizarStock: l.actualizarStock,
          devueltoPorCliente: l.devueltoPorCliente,
        })),
      });
      setHecho(r);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se ha podido registrar la retirada');
    } finally {
      setEnviando(false);
    }
  };

  if (hecho)
    return (
      <Pagina titulo="Retirada registrada">
        <Mensaje tipo="ok">
          Albarán {hecho.numero} registrado.{' '}
          {hecho.escrituraStock === 'encolada' && 'Las unidades marcadas se darán de baja en Siweb360.'}
        </Mensaje>
        {hecho.recordatorios.length > 0 && (
          <Mensaje tipo="aviso">
            {hecho.escrituraStock === 'no_marcada'
              ? 'No has marcado «Actualizar stock en Siweb360»: el stock de Siweb360 no se ha cambiado.'
              : hecho.escrituraStock === 'desactivada'
                ? 'La escritura de retiradas en Siweb360 está desactivada: el stock de Siweb360 no se ha cambiado.'
                : 'Estas líneas no se han enviado a Siweb360 (desmarcadas o con el medicamento sin enlazar): su stock no se ha cambiado.'}{' '}
            Da de baja a mano en Siweb360:
            <ul className="mt-1 list-disc pl-5">
              {hecho.recordatorios.map((r, i) => (
                <li key={i}>
                  {CN} {r.cn} · lote {r.lote} · {r.unidades} {r.unidades === 1 ? 'unidad' : 'unidades'}
                </li>
              ))}
            </ul>
          </Mensaje>
        )}
        <div className="flex flex-wrap gap-3">
          <Link to="/retiradas/$id" params={{ id: hecho.id }} search={{ original: '1' }}>
            <Boton>Ver e imprimir el albarán</Boton>
          </Link>
          <Boton
            variante="secundario"
            onClick={() => {
              setHecho(null);
              setLineas([nuevaLinea()]);
              setNota('');
            }}
          >
            Registrar otra retirada
          </Boton>
        </div>
      </Pagina>
    );

  return (
    <Pagina titulo="Nueva retirada de medicamentos">
      <CampoEscaneo
        autoFoco={false}
        etiqueta="Escanea el envase (o escribe los datos en la línea)"
        gsSubstitute={config?.scannerGsSubstitute}
        onLectura={(raw) => void escanear(raw)}
      />
      {lineas.map((l, i) => {
        const proveedores = [
          ...new Map(
            (l.info?.lotes ?? [])
              .flatMap((x) => x.proveedores)
              .map((p) => [p.id ? `d:${p.id}` : `t:${p.nombre}`, p.nombre]),
          ),
        ];
        const delLote = new Set(proveedores.map(([v]) => v));
        const otros = (todos.data ?? []).filter((d) => !delLote.has(`d:${d.id}`));
        const stockLote = l.info?.stock?.find((s) => s.lote === l.lote.trim().toLowerCase());
        return (
          <Tarjeta
            key={l.clave}
            titulo={`Línea ${i + 1}`}
            acciones={
              lineas.length > 1 && (
                <Boton
                  variante="secundario"
                  tamano="sm"
                  onClick={() => setLineas((ls) => ls.filter((x) => x.clave !== l.clave))}
                >
                  Quitar línea
                </Boton>
              )
            }
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-end gap-2">
                <Campo
                  etiqueta={CN}
                  info={AY.cn}
                  inputMode="numeric"
                  value={l.cn}
                  error={l.errorCn}
                  onChange={(e) =>
                    actualizar(l.clave, (x) => ({ ...sinAuto(x), cn: e.target.value, info: null }))
                  }
                  onBlur={() => l.cn.trim() && !l.info && void buscar(l)}
                />
                <Boton variante="secundario" cargando={l.buscando} onClick={() => void buscar(l)}>
                  Buscar
                </Boton>
              </div>
              <div className="self-end">
                {l.info && (
                  <p>
                    <strong>{l.info.nombre}</strong>
                    {l.info.psicotropo && <span className="ml-2 text-sm font-bold">Psicótropo</span>}
                  </p>
                )}
              </div>
              <Campo
                etiqueta="Lote"
                info={AY.lote}
                list={`lotes-${l.clave}`}
                value={l.lote}
                onChange={(e) =>
                  actualizar(l.clave, (x) => proponer({ ...sinAuto(x), lote: e.target.value }))
                }
                ayuda={
                  l.info
                    ? l.info.stock === null
                      ? 'No se ha podido consultar el stock de Siweb360.'
                      : `Stock en Siweb360 de este lote: ${stockLote?.unidades ?? 0}`
                    : undefined
                }
              />
              <datalist id={`lotes-${l.clave}`}>
                {l.info?.lotes.map((x) => (
                  <option key={x.lote} value={x.lote}>
                    Caduca {fecha(x.caducidad)}
                  </option>
                ))}
              </datalist>
              <Campo
                etiqueta="Caducidad"
                info={AY.caducidad}
                placeholder="AAAA-MM o AAAA-MM-DD"
                value={l.caducidad}
                onChange={(e) => cambiar(l.clave, { caducidad: e.target.value })}
              />
              <Campo
                etiqueta="Unidades"
                info={AY.unidades}
                type="number"
                min={1}
                value={l.unidades}
                onChange={(e) => cambiar(l.clave, { unidades: e.target.value })}
              />
              <label className="flex flex-col gap-1 text-sm">
                <Etiqueta texto="Motivo" info={AY.motivo} />
                <select
                  className={SELECT}
                  value={l.motivo}
                  onChange={(e) => cambiar(l.clave, { motivo: e.target.value as MotivoRetirada })}
                >
                  {MOTIVOS_RETIRADA.map((m) => (
                    <option key={m} value={m}>
                      {TEXTO_MOTIVO_RETIRADA[m]}
                    </option>
                  ))}
                </select>
              </label>
              {l.motivo === 'ALERTA_SANITARIA' && (
                <Campo
                  etiqueta="Referencia de la alerta"
                  info={AY.referenciaAlerta}
                  value={l.referenciaAlerta}
                  onChange={(e) => cambiar(l.clave, { referenciaAlerta: e.target.value })}
                />
              )}
              <Campo
                etiqueta={l.motivo === 'OTRO' ? 'Nota (obligatoria)' : 'Nota'}
                info={AY.nota}
                value={l.nota}
                onChange={(e) => cambiar(l.clave, { nota: e.target.value })}
              />
              <label className="flex flex-col gap-1 text-sm">
                <Etiqueta
                  texto={l.motivo === 'DEVOLUCION_PROVEEDOR' ? 'Proveedor (obligatorio)' : 'Proveedor'}
                  info={AY.proveedor}
                />
                <select
                  className={SELECT}
                  value={l.proveedor}
                  onChange={(e) => cambiar(l.clave, { proveedor: e.target.value })}
                >
                  <option value="">Desconocido</option>
                  {proveedores.length > 0 && (
                    <optgroup label="Del registro de entradas">
                      {proveedores.map(([v, nombre]) => (
                        <option key={v} value={v}>
                          {nombre}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {otros.length > 0 && (
                    <optgroup label="Otros proveedores">
                      {otros.map((d) => (
                        <option key={d.id} value={`d:${d.id}`}>
                          {d.nombre}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <option value="otro">Otro (escribirlo)</option>
                </select>
              </label>
              {l.proveedor === 'otro' && (
                <Campo
                  etiqueta="Nombre del proveedor"
                  value={l.proveedorTexto}
                  onChange={(e) => cambiar(l.clave, { proveedorTexto: e.target.value })}
                />
              )}
              <label className="flex items-center gap-2 sm:col-span-2" title={AY.actualizarStock}>
                <input
                  type="checkbox"
                  checked={l.actualizarStock}
                  onChange={(e) => cambiar(l.clave, { actualizarStock: e.target.checked })}
                />
                Actualizar stock en Siweb360
              </label>
              <label className="flex items-center gap-2 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={l.devueltoPorCliente}
                  onChange={(e) => cambiar(l.clave, { devueltoPorCliente: e.target.checked })}
                />
                <Etiqueta texto="Lo devolvió un cliente" info={AY.devueltoPorCliente} />
              </label>
            </div>
          </Tarjeta>
        );
      })}
      <div>
        <Boton variante="secundario" onClick={() => setLineas((ls) => [...ls, nuevaLinea()])}>
          Añadir otra línea
        </Boton>
      </div>
      <Campo etiqueta="Nota del albarán (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
      {error && <Mensaje tipo="error">{error}</Mensaje>}
      <div className={ACCIONES_FIJAS}>
        <Boton cargando={enviando} onClick={() => void confirmar()}>
          Confirmar retirada
        </Boton>
      </div>
    </Pagina>
  );
}

const SIN_FILTROS = { desde: '', hasta: '', motivo: '', proveedor: '', cn: '', lote: '' };

/** Las celdas tal como se ven, para ordenarlas como en Registros (specs/025). */
const tablaRetiradas = (rs: RetiradaResumen[]): Tabla => ({
  nombre: 'Retiradas',
  columnas: ['Albarán', 'Fecha', 'Motivos', 'Proveedores', 'Líneas', 'Estado'],
  filas: rs.map((r) => [
    r.numero,
    fecha(r.fecha),
    r.motivos.map((m) => TEXTO_MOTIVO_RETIRADA[m]).join(', '),
    r.proveedores.join(', '),
    r.lineas,
    r.estado === 'anulada'
      ? 'Anulada'
      : r.pendienteSiweb
        ? 'Pendiente de dar de baja en Siweb360'
        : r.importada
          ? 'Importada'
          : 'Vigente',
  ]),
});

/** Lista de retiradas con filtros (US3), orden y recuento (specs/025). */
export function Retiradas() {
  const { tiene } = useAuth();
  const [f, setF] = useState(SIN_FILTROS);
  const [orden, setOrden] = useState<Orden | null>(null);
  const textoRecuento = useRef<HTMLParagraphElement>(null);
  const qs = new URLSearchParams(
    Object.entries(f).filter(([, v]) => v.trim()) as [string, string][],
  ).toString();
  const q = useQuery({
    queryKey: ['retiradas', qs],
    queryFn: () => get<RetiradaResumen[]>(`/api/retiradas${qs ? `?${qs}` : ''}`),
    placeholderData: keepPreviousData,
  });
  const tabla = useMemo(() => tablaRetiradas(q.data ?? []), [q.data]);
  const filas = ordenar(tabla, [...tabla.filas.keys()], orden);
  const campo = (k: keyof typeof f, etiqueta: string, tipo = 'text') => (
    <Campo
      etiqueta={etiqueta}
      type={tipo}
      value={f[k]}
      onChange={(e) => setF({ ...f, [k]: e.target.value })}
    />
  );
  return (
    <Pagina
      titulo="Retiradas de medicamentos"
      acciones={
        tiene('empleado', 'veterinaria_responsable', 'admin') && (
          <Link to="/retiradas/nueva">
            <Boton>Nueva retirada</Boton>
          </Link>
        )
      }
    >
      <Tarjeta titulo="Filtros">
        <div className="grid gap-3 sm:grid-cols-3">
          <FiltrosPlegables activos={Object.values(f).filter((v) => v.trim()).length}>
            {campo('desde', 'Desde', 'date')}
            {campo('hasta', 'Hasta', 'date')}
            <label className="flex flex-col gap-1 text-sm">
              <Etiqueta texto="Motivo" />
              <select
                className={SELECT}
                value={f.motivo}
                onChange={(e) => setF({ ...f, motivo: e.target.value })}
              >
                <option value="">Todos</option>
                {MOTIVOS_RETIRADA.map((m) => (
                  <option key={m} value={m}>
                    {TEXTO_MOTIVO_RETIRADA[m]}
                  </option>
                ))}
              </select>
            </label>
            {campo('proveedor', 'Proveedor')}
            {campo('cn', CN)}
            {campo('lote', 'Lote')}
          </FiltrosPlegables>
        </div>
      </Tarjeta>
      <div className="flex flex-wrap items-center gap-3">
        {/* Siempre en la página, también vacío: si apareciera con la tabla, el cambio no se anunciaría. */}
        <p ref={textoRecuento} tabIndex={-1} role="status" className="py-2 text-sm font-medium">
          {q.data && `${q.data.length} ${q.data.length === 1 ? 'retirada' : 'retiradas'}`}
          {q.data && orden && ` · ${textoOrden(tabla.columnas[orden.columna]!, orden.sentido)}`}
          {/* Oculto al lector de pantalla: lo repetiría con cada tecla. */}
          {q.isPlaceholderData && <span aria-hidden> · Actualizando…</span>}
        </p>
        {qs && (
          <Boton
            variante="texto"
            onClick={() => {
              setF(SIN_FILTROS);
              textoRecuento.current?.focus();
            }}
          >
            Quitar filtros
          </Boton>
        )}
      </div>
      {q.data?.length === MAX_RETIRADAS_LISTA && (
        <Mensaje tipo="info">
          Se muestran las {MAX_RETIRADAS_LISTA} más recientes. Usa los filtros para ver las anteriores.
        </Mensaje>
      )}
      {/* Las filas de la consulta anterior siguen a la vista, atenuadas para no tomarlas por el resultado. */}
      <div
        aria-busy={q.isPlaceholderData}
        className={`transition-opacity ${q.isPlaceholderData ? 'opacity-50' : ''}`}
      >
        {q.isLoading ? (
          <Cargando />
        ) : q.error ? (
          <Mensaje tipo="error">{(q.error as Error).message}</Mensaje>
        ) : !q.data?.length ? (
          <Mensaje tipo="info">
            {qs || q.isPlaceholderData ? 'No hay retiradas con estos filtros.' : 'Todavía no hay retiradas.'}
          </Mensaje>
        ) : (
          <div className="overflow-x-auto">
            <table className="tabla">
              <caption className="sr-only">
                Retiradas de medicamentos. Pulsa una cabecera para ordenar.
              </caption>
              <thead>
                <tr>
                  {tabla.columnas.map((c, i) => {
                    const sentido = orden?.columna === i ? orden.sentido : null;
                    return (
                      <CabeceraOrden
                        key={c}
                        nombre={c}
                        sentido={sentido}
                        className="whitespace-nowrap"
                        onOrdenar={() =>
                          setOrden({ columna: i, sentido: sentido === 'asc' ? 'desc' : 'asc' })
                        }
                      />
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {filas.map((i) => {
                  const { id } = q.data![i]!;
                  const [numero, ...resto] = tabla.filas[i]!;
                  return (
                    <tr key={id} className={FILA_TABLA}>
                      <td>
                        <Link
                          to="/retiradas/$id"
                          params={{ id }}
                          search={{}}
                          className="font-medium underline"
                        >
                          {numero}
                        </Link>
                      </td>
                      {resto.map((v, j) => (
                        <td key={j}>{v}</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Pagina>
  );
}
