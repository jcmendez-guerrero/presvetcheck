import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  MOTIVOS_JUSTIFICACION,
  TEXTO_MOTIVO,
  motivoEncaja,
  type DispensacionDevolucion,
  type MotivoJustificacion,
} from '@mmx/shared';
import { ApiError, get, post } from '../lib/api';
import { CN, fecha } from '../lib/textos';
import { Boton, Campo, Cargando, Mensaje, Tarjeta } from './ui';

interface MovimientoSiweb {
  id: number;
  fecha: string;
  cn: string | null;
  nombre: string | null;
  lote: string | null;
  caducidad: string | null;
  unidades: number;
  motivoSiweb: string;
  referencia: string | null;
}

/**
 * Movimientos de medicamentos en Siweb360 sin pareja en la app desde la fecha de corte (specs/011, US3).
 * La API valida el motivo; aquí solo se ofrecen los que encajan con el sentido del movimiento. Con `anio`, solo los de
 * ese año (informe anual, specs/030).
 */
export function MovimientosSinJustificar({ anio }: { anio?: number }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['movimientos-siweb', { anio }],
    queryFn: () =>
      get<{ corte: string | null; movimientos: MovimientoSiweb[] }>(
        `/api/movimientos-siweb${anio ? `?desde=${anio}-01-01&hasta=${anio}-12-31` : ''}`,
      ),
  });
  const [motivos, setMotivos] = useState<Record<number, MotivoJustificacion | 'VINCULO' | ''>>({});
  const [vinculos, setVinculos] = useState<Record<number, CandidatoVinculo[]>>({});
  const [notas, setNotas] = useState<Record<number, string>>({});
  const [devoluciones, setDevoluciones] = useState<Record<number, Devolucion>>({});
  const [error, setError] = useState<string | null>(null);
  if (!q.data?.corte) return null;
  const movs = q.data.movimientos;
  const justificar = async (m: MovimientoSiweb) => {
    setError(null);
    try {
      const nota = notas[m.id] ?? '';
      const elegidos = vinculos[m.id] ?? [];
      const v = elegidos[0];
      await post(
        `/api/movimientos-siweb/${m.id}/justificar`,
        motivos[m.id] !== 'VINCULO'
          ? {
              tipo: 'MOTIVO',
              motivo: motivos[m.id],
              nota,
              ...(motivos[m.id] === 'DEVOLUCION_CLIENTE' ? cuerpoDevolucion(devoluciones[m.id]) : {}),
            }
          : v?.tipo === 'VINCULO_RECEPCION'
            ? { tipo: v.tipo, recepcionLineaId: v.id, nota }
            : v?.tipo === 'VINCULO_RETIRADA'
              ? { tipo: v.tipo, retiradaLineaIds: elegidos.map((x) => x.id), nota }
              : v?.tipo === 'VINCULO_SALIDA_IMPORTADA'
                ? { tipo: v.tipo, salidaImportadaId: v.id, nota }
                : { tipo: 'VINCULO_DISPENSACION', dispensacionId: v?.id, nota },
      );
      await qc.invalidateQueries({ queryKey: ['movimientos-siweb'] });
      await qc.invalidateQueries({ queryKey: ['pendientes'] });
      await qc.invalidateQueries({ queryKey: ['informe-anual'] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se ha podido guardar');
    }
  };
  return (
    <Tarjeta titulo={`Movimientos de Siweb360 sin justificar (${movs.length})`}>
      <p className="text-sm text-texto-atenuado">
        Desde el {fecha(q.data.corte)}, cada entrada o salida de un medicamento en Siweb360 tiene que estar en
        la app o explicada. Estos movimientos no se han podido emparejar solos.
      </p>
      {movs.length === 0 && <Mensaje tipo="info">No hay movimientos por justificar.</Mensaje>}
      <ul className="divide-y">
        {movs.map((m) => {
          const opciones = MOTIVOS_JUSTIFICACION.filter((x) => motivoEncaja(x, m.unidades));
          const idMotivo = `motivo-mov-${m.id}`;
          return (
            <li key={m.id} className="grid gap-2 py-3 wrap-anywhere">
              <span>
                <strong>{m.unidades > 0 ? `Entrada de ${m.unidades}` : `Salida de ${-m.unidades}`}</strong>
                {' · '}
                {m.nombre ?? 'Medicamento'}
                {m.cn && ` · ${CN} ${m.cn}`}
                {m.lote && ` · lote ${m.lote}`}
                {m.caducidad && ` · caduca ${fecha(m.caducidad)}`}
              </span>
              <span className="text-sm text-texto-atenuado">
                {fecha(m.fecha)} · en Siweb360: {m.motivoSiweb}
                {m.referencia && ` · ${m.referencia}`}
              </span>
              <label htmlFor={idMotivo} className="text-sm font-medium">
                Motivo
              </label>
              <select
                id={idMotivo}
                className="rounded border px-2 py-1"
                value={motivos[m.id] ?? ''}
                onChange={(ev) => setMotivos({ ...motivos, [m.id]: ev.target.value as MotivoJustificacion })}
              >
                <option value="">Elige un motivo</option>
                <option value="VINCULO">
                  {m.unidades > 0
                    ? 'Vincular a una recepción del mismo día o a una retirada anulada'
                    : 'Vincular a una venta del mismo día o a una retirada'}
                </option>
                {opciones.map((x) => (
                  <option key={x} value={x}>
                    {TEXTO_MOTIVO[x]}
                  </option>
                ))}
              </select>
              {motivos[m.id] === 'VINCULO' && (
                <Candidatos
                  movimientoId={m.id}
                  unidades={Math.abs(m.unidades)}
                  elegidos={vinculos[m.id] ?? []}
                  onElegir={(c) => setVinculos({ ...vinculos, [m.id]: c })}
                />
              )}
              {motivos[m.id] === 'DEVOLUCION_CLIENTE' && (
                <DevolucionCliente
                  movimientoId={m.id}
                  unidades={m.unidades}
                  valor={devoluciones[m.id] ?? SIN_DEVOLUCION}
                  onCambio={(d) => setDevoluciones({ ...devoluciones, [m.id]: d })}
                />
              )}
              <Campo
                etiqueta="Nota"
                value={notas[m.id] ?? ''}
                onChange={(ev) => setNotas({ ...notas, [m.id]: ev.target.value })}
              />
              <Boton
                variante="texto"
                disabled={
                  !motivos[m.id] ||
                  (motivos[m.id] === 'VINCULO' && !vinculos[m.id]?.length) ||
                  (motivos[m.id] === 'DEVOLUCION_CLIENTE' && !cuerpoDevolucion(devoluciones[m.id])) ||
                  (notas[m.id] ?? '').trim().length < 5
                }
                onClick={() => void justificar(m)}
              >
                Guardar justificación
              </Boton>
            </li>
          );
        })}
      </ul>
      {error && <Mensaje tipo="error">{error}</Mensaje>}
    </Tarjeta>
  );
}

interface Devolucion {
  error: boolean;
  /** Dispensación elegida, `ANTERIOR` si es de antes de usar la app o vacío. */
  dispensacion: string;
  fecha: string;
}
const SIN_DEVOLUCION: Devolucion = { error: false, dispensacion: '', fecha: '' };
const ANTERIOR = 'anterior';

/** Lo que se envía a la API, o nulo si falta algo por rellenar. */
const cuerpoDevolucion = (d: Devolucion = SIN_DEVOLUCION) =>
  !d.error || !d.dispensacion || (d.dispensacion === ANTERIOR && !d.fecha)
    ? null
    : {
        errorDispensacion: true,
        ...(d.dispensacion === ANTERIOR ? { dispensadaEl: d.fecha } : { dispensacionId: d.dispensacion }),
      };

/** Un cliente solo devuelve por error de dispensación: se confirma y se dice qué dispensación era (specs/030). */
function DevolucionCliente({
  movimientoId,
  unidades,
  valor,
  onCambio,
}: {
  movimientoId: number;
  unidades: number;
  valor: Devolucion;
  onCambio: (d: Devolucion) => void;
}) {
  const q = useQuery({
    queryKey: ['movimientos-siweb', movimientoId, 'dispensaciones'],
    queryFn: () =>
      get<{ dispensaciones: DispensacionDevolucion[] }>(
        `/api/movimientos-siweb/${movimientoId}/dispensaciones`,
      ),
  });
  const id = `dispensacion-mov-${movimientoId}`;
  if (q.isLoading) return <Cargando />;
  return (
    <>
      {q.error && <Mensaje tipo="error">No se han podido cargar las dispensaciones.</Mensaje>}
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          checked={valor.error}
          onChange={(ev) => onCambio({ ...valor, error: ev.target.checked })}
        />
        Confirmo que fue un error de dispensación
      </label>
      <label htmlFor={id} className="text-sm font-medium">
        Dispensación devuelta
      </label>
      <select
        id={id}
        className="rounded border px-2 py-1"
        value={valor.dispensacion}
        onChange={(ev) => onCambio({ ...valor, dispensacion: ev.target.value })}
      >
        <option value="">Elige una</option>
        {q.data?.dispensaciones.map((d) => (
          <option key={d.id} value={d.id} disabled={d.unidades < unidades}>
            {fecha(d.fecha)} · lote {d.lote} · {d.unidades} por devolver{d.anulada && ' · anulada'}
          </option>
        ))}
        <option value={ANTERIOR}>Se dispensó antes de usar la app</option>
      </select>
      {valor.dispensacion === ANTERIOR && (
        <Campo
          etiqueta="Fecha en que se dispensó"
          type="date"
          value={valor.fecha}
          onChange={(ev) => onCambio({ ...valor, fecha: ev.target.value })}
        />
      )}
    </>
  );
}

interface CandidatoVinculo {
  tipo: 'VINCULO_RECEPCION' | 'VINCULO_DISPENSACION' | 'VINCULO_RETIRADA' | 'VINCULO_SALIDA_IMPORTADA';
  id: string;
  fecha: string;
  nombre: string;
  lote: string | null;
  /** Nulo en una salida importada cuya cantidad no son envases: se enseña `unidadesTexto`. */
  unidades: number | null;
  unidadesTexto?: string | null;
}

/** Recepciones o ventas, también importadas (specs/035), del mismo código nacional y día, y retiradas con unidades pendientes, que pueden ser varias (specs/011, T052; specs/018). */
function Candidatos({
  movimientoId,
  unidades,
  elegidos,
  onElegir,
}: {
  movimientoId: number;
  unidades: number;
  elegidos: CandidatoVinculo[];
  onElegir: (c: CandidatoVinculo[]) => void;
}) {
  const q = useQuery({
    queryKey: ['movimientos-siweb', movimientoId, 'candidatos'],
    queryFn: () =>
      get<{ candidatos: CandidatoVinculo[] }>(`/api/movimientos-siweb/${movimientoId}/candidatos`),
  });
  if (q.isLoading) return <Cargando />;
  const candidatos = q.data?.candidatos ?? [];
  if (!candidatos.length)
    return <Mensaje tipo="info">No hay nada del mismo medicamento que vincular. Elige un motivo.</Mensaje>;
  const retiradas = candidatos.filter((c) => c.tipo === 'VINCULO_RETIRADA');
  const otros = candidatos.filter((c) => c.tipo !== 'VINCULO_RETIRADA');
  const marcadas = elegidos.filter((c) => c.tipo === 'VINCULO_RETIRADA');
  const id = `candidato-mov-${movimientoId}`;
  const texto = (c: CandidatoVinculo) =>
    `${fecha(c.fecha)} · ${c.nombre} · ${c.unidades === null ? (c.unidadesTexto ?? 'cantidad sin indicar') : `${c.unidades} ud.`}${
      c.lote ? ` · lote ${c.lote}` : ''
    }${c.tipo === 'VINCULO_SALIDA_IMPORTADA' ? ' · importado' : ''}`;
  return (
    <>
      {otros.length > 0 && (
        <>
          <label htmlFor={id} className="text-sm font-medium">
            {otros[0]?.tipo === 'VINCULO_RECEPCION' ? 'Recepción' : 'Venta'}
          </label>
          <select
            id={id}
            className="rounded border px-2 py-1"
            value={marcadas.length ? '' : (elegidos[0]?.id ?? '')}
            onChange={(ev) => onElegir(otros.filter((c) => c.id === ev.target.value))}
          >
            <option value="">Elige una</option>
            {otros.map((c) => (
              <option key={c.id} value={c.id}>
                {texto(c)}
              </option>
            ))}
          </select>
          {/* El desplegable corta los textos largos y el lote va al final */}
          {elegidos[0] && !marcadas.length && <p className="text-sm">Elegida: {texto(elegidos[0])}</p>}
        </>
      )}
      {retiradas.length > 0 && (
        <fieldset className="grid gap-1">
          <legend className="text-sm font-medium">Retiradas con unidades pendientes</legend>
          <p className="text-sm text-texto-atenuado">
            Marca una. Si el movimiento de {unidades} ud. es de varias retiradas, márcalas todas: tienen que
            sumar {unidades}.
          </p>
          {retiradas.map((c) => (
            <label key={c.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={marcadas.some((x) => x.id === c.id)}
                onChange={(ev) =>
                  onElegir(ev.target.checked ? [...marcadas, c] : marcadas.filter((x) => x.id !== c.id))
                }
              />
              {texto(c)}
            </label>
          ))}
        </fieldset>
      )}
    </>
  );
}
