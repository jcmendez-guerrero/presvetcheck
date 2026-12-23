import { useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  TEXTO_GRUPO_TRAZA,
  textoAvisoTraza,
  textoMovimientoTraza,
  textoOrigenTraza,
  type BuscarTrazabilidadBody,
  type BuscarTrazabilidadResponse,
  type MovimientoTraza,
  type Recorrido,
  type ResultadoBusqueda,
} from '@mmx/shared';
import { CampoEscaneo } from '../componentes/escaner';
import { Boton, Campo, Cargando, Mensaje } from '../componentes/ui';
import { ApiError, descargar, get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CN, fecha } from '../lib/textos';

const ENLACE = 'font-semibold text-marca underline print:text-black print:no-underline';

/** Los resultados de cada medicamento juntos, en el orden en que llegan. Sin código nacional no se puede saber si lo son. */
function porMedicamento(rs: ResultadoBusqueda[]): ResultadoBusqueda[][] {
  const grupos = new Map<string | ResultadoBusqueda, ResultadoBusqueda[]>();
  for (const r of rs) grupos.set(r.cn ?? r, [...(grupos.get(r.cn ?? r) ?? []), r]);
  return [...grupos.values()];
}

const envases = (n: number) => `${n} ${n === 1 ? 'envase' : 'envases'}`;

/** Trazabilidad (specs/022): buscador y, con `?cn=`, el recorrido de un medicamento o, con `&lote=`, de un lote. */
export function Trazabilidad() {
  const { cn, lote } = useSearch({ from: '/trazabilidad' });
  return cn ? <VerRecorrido key={`${cn}/${lote}`} cn={cn} lote={lote} /> : <Buscador />;
}

function Buscador() {
  const navigate = useNavigate();
  const { config } = useAuth();
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  // Mutación y no consulta: el texto buscado no se guarda en caché ni en la dirección (FR-023).
  const b = useMutation({
    mutationFn: (body: BuscarTrazabilidadBody) =>
      post<BuscarTrazabilidadResponse>('/api/trazabilidad/buscar', body),
  });

  const leer = async (raw: string, metodo: 'scanner' | 'camara' | 'manual') => {
    const s = await post<{ ok: boolean; cn: string | null; lote: string | null }>('/api/scan/parse', {
      raw,
    }).catch(() => null);
    const lote = s?.lote?.trim();
    // Un envase sin lote abre el recorrido de todo el medicamento.
    if (s?.ok && s.cn && (lote || metodo !== 'manual'))
      return navigate({ to: '/trazabilidad', search: { cn: s.cn, ...(lote ? { lote } : {}) } });
    // Lo tecleado se busca tal cual: un lote solo de cifras no debe tomarse por un código de barras.
    b.mutate({ q: raw.trim(), ...(desde ? { desde } : {}), ...(hasta ? { hasta } : {}) });
  };

  const r = b.data;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold text-marca">Trazabilidad</h1>
      <p className="text-texto-atenuado">
        De dónde vino un medicamento o un lote y a dónde ha ido, en todos los registros conservados.
      </p>
      <CampoEscaneo
        etiqueta="Escanea el envase o escribe lote, código nacional, medicamento, proveedor, albarán, receta o retirada"
        gsSubstitute={config?.scannerGsSubstitute}
        onLectura={(raw, metodo) => void leer(raw, metodo)}
      />
      <p className="text-sm text-texto-atenuado">Pulsa Intro para buscar.</p>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-1 text-sm font-medium">Limitar a unas fechas (opcional)</legend>
        <Campo etiqueta="Desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        <Campo etiqueta="Hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
      </fieldset>

      {b.isPending && <Cargando texto="Buscando…" />}
      {b.isError && (
        <Mensaje tipo="error">
          {b.error instanceof ApiError && b.error.status === 400
            ? 'Revisa la búsqueda: escribe al menos 2 letras o números y comprueba las fechas.'
            : 'No se ha podido buscar.'}{' '}
          <Boton variante="texto" onClick={() => b.mutate(b.variables!)}>
            Reintentar
          </Boton>
        </Mensaje>
      )}
      {r && r.resultados.length === 0 && (
        <Mensaje tipo="info">
          No consta en los registros conservados
          {r.registrosDesde && ` (desde el ${fecha(r.registrosDesde)})`}. Prueba con el lote, el código
          nacional o el número de albarán.
        </Mensaje>
      )}
      {r && r.resultados.length > 0 && (
        <section aria-label="Resultados" className="flex flex-col gap-3">
          <p role="status" className="font-medium">
            {r.resultados.length} {r.resultados.length === 1 ? 'resultado' : 'resultados'}
            {r.hayMas && '. Hay más resultados. Escribe algo más concreto.'}
          </p>
          {porMedicamento(r.resultados).map((lotes, i) => {
            const { cn, nombre } = lotes[0]!;
            return (
              <section
                key={i}
                className="flex flex-col gap-2 rounded-xl border border-borde bg-superficie p-4"
              >
                <h2 className="font-bold">{nombre || 'Medicamento sin nombre'}</h2>
                <p className="text-sm">
                  {CN} {cn ?? '—'}
                  {cn && (
                    <>
                      {' · '}
                      <Link to="/trazabilidad" search={{ cn }} className={ENLACE}>
                        Ver el medicamento completo
                      </Link>
                    </>
                  )}
                </p>
                <ul className="flex flex-col gap-2">
                  {lotes.map((x, k) => (
                    <li key={k} className="text-sm">
                      {cn && x.lote ? (
                        <Link to="/trazabilidad" search={{ cn, lote: x.lote }} className={ENLACE}>
                          Lote {x.lote}
                        </Link>
                      ) : (
                        <span className="font-medium">
                          {cn
                            ? 'Sin lote: está en el recorrido del medicamento'
                            : `Lote ${x.lote ?? '—'}. Sin código nacional: no se puede seguir su recorrido`}
                        </span>
                      )}
                      <span className="block text-texto-atenuado">
                        Caducidad {x.caducidades.map(fecha).join(', ') || '—'} · Movimientos del{' '}
                        {fecha(x.primerMovimiento)} al {fecha(x.ultimoMovimiento)}
                        {x.saldo !== null && ` · Saldo según los registros: ${x.saldo}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </section>
      )}
    </div>
  );
}

function VerRecorrido({ cn, lote }: { cn: string; lote: string | undefined }) {
  const url = `/api/trazabilidad/recorrido?${new URLSearchParams({ cn, ...(lote ? { lote } : {}) }).toString()}`;
  const q = useQuery({
    queryKey: ['trazabilidad', cn, lote ?? null],
    queryFn: ({ signal }) => get<Recorrido>(url, signal),
  });
  const excel = useMutation({
    mutationFn: () => descargar(`${url}&formato=xlsx`, `trazabilidad-${cn}${lote ? `-${lote}` : ''}.xlsx`),
  });
  const volver = (
    <Link to="/trazabilidad" search={{}}>
      <Boton variante="secundario">Otra búsqueda</Boton>
    </Link>
  );

  if (q.isPending) return <Cargando />;
  if (q.isError)
    return (
      <div className="flex flex-col gap-4">
        <Mensaje tipo="error">
          {q.error instanceof ApiError && q.error.status === 404 ? (
            `No constan movimientos de ese medicamento${lote ? ' y lote' : ''} en los registros conservados.`
          ) : (
            <>
              No se ha podido cargar el recorrido.{' '}
              <Boton variante="texto" onClick={() => void q.refetch()}>
                Reintentar
              </Boton>
            </>
          )}
        </Mensaje>
        <div>{volver}</div>
      </div>
    );

  const t = q.data;
  const otras = t.escrituras.filter((e) => e !== t.lote);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 print:hidden">
        {volver}
        <Boton onClick={() => window.print()}>Imprimir</Boton>
        <Boton variante="secundario" cargando={excel.isPending} onClick={() => excel.mutate()}>
          Descargar Excel
        </Boton>
      </div>
      {excel.isError && (
        <div className="print:hidden">
          <Mensaje tipo="error">No se ha podido descargar el Excel. Vuelve a intentarlo.</Mensaje>
        </div>
      )}
      <article className="flex flex-col gap-4 print:bg-white print:text-black">
        <header>
          <h1 className="text-2xl font-extrabold text-marca print:text-black">
            {t.lote ? `Trazabilidad del lote ${t.lote}` : 'Trazabilidad del medicamento'}
          </h1>
          <p className="text-lg font-bold">{t.nombre}</p>
          <p>
            {CN} {t.cn} ·{' '}
            {t.lote ? `Caducidad ${t.caducidades.map(fecha).join(', ') || '—'}` : 'Todos los lotes'}
          </p>
          {t.lote && (
            <p className="print:hidden">
              <Link to="/trazabilidad" search={{ cn: t.cn }} className={ENLACE}>
                Ver el medicamento completo
              </Link>
            </p>
          )}
          {otras.length > 0 && <p className="text-sm">También escrito como: {otras.join(', ')}</p>}
          <p className="text-sm text-texto-atenuado print:text-black">
            {t.registrosDesde && `Registros conservados desde el ${fecha(t.registrosDesde)}. `}
            Generado por {t.generado.por} el {fecha(t.generado.at)}.
          </p>
        </header>

        {t.avisos.map((a) => (
          <Mensaje key={a.codigo} tipo="aviso">
            {/* En pantalla ya hay un icono; este es solo para el impreso. */}
            <span aria-hidden className="hidden print:inline">
              ⚠{' '}
            </span>
            {textoAvisoTraza(a)}
          </Mensaje>
        ))}

        <section aria-label="Resumen" className="grid gap-4 sm:grid-cols-2">
          <div>
            <h2 className="text-lg font-bold">De dónde vino</h2>
            {t.origenes.length === 0 && <p>No consta la entrada</p>}
            <ul className="list-disc pl-5">
              {t.origenes.map((o) => (
                <li key={o.id}>
                  {o.proveedor}: {envases(o.unidades)} el {fecha(o.fecha)}
                  {o.albaran && `, albarán ${o.albaran}`}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="text-lg font-bold">A dónde fue</h2>
            {t.destinos.length === 0 && <p>No consta ninguna salida</p>}
            <ul className="list-disc pl-5">
              {t.destinos.map((x) => (
                <li key={x.grupo}>
                  {TEXTO_GRUPO_TRAZA[x.grupo]}: {envases(x.unidades)}
                  {x.conFracciones && ' y envases fraccionados'}
                </li>
              ))}
            </ul>
          </div>
        </section>
        <p>
          Entradas: {t.totales.entradas}
          {t.totales.altas !== 0 && ` · Altas justificadas: ${t.totales.altas}`} · Salidas:{' '}
          {t.totales.salidas} · Bajas: {t.totales.bajas} ·{' '}
          <strong>Saldo según los registros: {t.saldo}</strong> (no es el stock actual)
        </p>

        {!t.lote && <Lotes t={t} />}

        <section aria-label="Movimientos" className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">Movimientos</h2>
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-borde text-left">
                  {[
                    'Fecha',
                    'Movimiento',
                    'Unidades',
                    ...(t.lote ? [] : ['Lote']),
                    'Proveedor o motivo',
                    'Referencia',
                    'Registrado por',
                  ].map((c) => (
                    <th
                      key={c}
                      scope="col"
                      className="p-2 not-print:text-xs not-print:tracking-wide not-print:text-texto-atenuado not-print:uppercase"
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.movimientos.map((m) => (
                  <Fila key={m.id} m={m} origenes={t.origenes} conLote={!t.lote} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </article>
    </div>
  );
}

/** Resumen por lote del recorrido de un medicamento. */
function Lotes({ t }: { t: Recorrido }) {
  return (
    <section aria-label="Lotes" className="flex flex-col gap-2">
      <h2 className="text-lg font-bold">Lotes</h2>
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b-2 border-borde text-left">
              {['Lote', 'Caducidad', 'Entradas', 'Altas', 'Salidas', 'Bajas', 'Saldo'].map((c) => (
                <th
                  key={c}
                  scope="col"
                  className="p-2 not-print:text-xs not-print:tracking-wide not-print:text-texto-atenuado not-print:uppercase"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.lotes.map((l) => (
              <tr key={l.lote ?? ''} className="border-b border-borde align-top">
                <td className="p-2">
                  {l.lote ? (
                    <Link to="/trazabilidad" search={{ cn: t.cn, lote: l.lote }} className={ENLACE}>
                      {l.lote}
                    </Link>
                  ) : (
                    'Sin lote'
                  )}
                  {l.lote && l.totales.entradas === 0 && (
                    <span className="block">⚠ No consta la entrada</span>
                  )}
                </td>
                <td className="p-2">{l.caducidades.map(fecha).join(', ') || '—'}</td>
                <td className="p-2">{l.totales.entradas}</td>
                <td className="p-2">{l.totales.altas}</td>
                <td className="p-2">
                  {l.totales.salidas}
                  {l.totales.conFracciones && ' y envases fraccionados'}
                </td>
                <td className="p-2">{l.totales.bajas}</td>
                <td className="p-2 font-bold">{l.saldo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Fila({
  m,
  origenes,
  conLote,
}: {
  m: MovimientoTraza;
  origenes: Recorrido['origenes'];
  conLote: boolean;
}) {
  const origen = origenes.find((o) => o.id === m.entradaId);
  return (
    <tr className="border-b border-borde align-top">
      <td className="whitespace-nowrap p-2">{fecha(m.fecha)}</td>
      <td className="p-2">
        {textoMovimientoTraza(m)}
        {m.importado && ' · importado'}
        {m.anulado && (
          <strong className="block">
            Anulada{m.fechaAnulacion && ` el ${fecha(m.fechaAnulacion)}`}: no cuenta
          </strong>
        )}
        {m.prescrito && <span className="block">Se recetó {m.prescrito}</span>}
        {origen && <span className="block">Entró con {textoOrigenTraza(origen)}</span>}
      </td>
      <td className="p-2">{m.unidadesTexto ?? m.unidades}</td>
      {conLote && <td className="whitespace-nowrap p-2">{m.lote ?? 'Sin lote'}</td>}
      <td className="p-2">{[m.proveedor, m.motivo].filter(Boolean).join(' · ') || '—'}</td>
      <td className="p-2">
        <Documento m={m} />
      </td>
      <td className="p-2">{m.empleado ?? '—'}</td>
    </tr>
  );
}

/** Enlace al documento, solo para quien puede abrirlo (research R12). */
function Documento({ m }: { m: MovimientoTraza }) {
  const { tiene } = useAuth();
  const doc = m.documento;
  const operativa = tiene('empleado', 'veterinaria_responsable');
  if (doc?.tipo === 'retirada')
    return (
      <Link to="/retiradas/$id" params={{ id: doc.id }} className={ENLACE}>
        {m.referencia}
      </Link>
    );
  if (doc?.tipo === 'receta' && operativa)
    return (
      <Link to="/recetas/$id/resultado" params={{ id: doc.id }} className={ENLACE}>
        {m.referencia ?? 'Ver la receta'}
      </Link>
    );
  if (doc?.tipo === 'recepcion' && operativa)
    return (
      <Link to="/recepciones/$id" params={{ id: doc.id }} className={ENLACE}>
        {m.referencia ?? 'Ver la recepción'}
      </Link>
    );
  return <>{m.referencia ?? '—'}</>;
}
