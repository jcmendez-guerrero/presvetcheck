import { and, asc, eq, inArray, isNull, lt, notExists, sql } from 'drizzle-orm';
import type { DbOrTx } from './client';
import { movimientoJustificacion, outbox, retirada, retiradaAnulacion, retiradaLinea } from './schema';

/**
 * Estado de las líneas de retirada frente a Siweb360 (specs/018). Lo comparten la API (detalle y lista), la bandeja
 * de pendientes y el informe semanal, así que vive junto a las tablas.
 */

/** Operación del outbox que da la salida de una línea de retirada (constitución 1.2.0). */
export const OPERACION_RETIRADA = 'stock_adjustment_withdrawal';

export type EstadoLineaRetiradaSiweb = 'vinculada' | 'enviada' | 'pendiente' | 'en_plazo' | 'importada';

const DIA_MS = 24 * 3_600_000;

/** Justificación AUTO_RETIRADA vigente (no sustituida) de cada línea. */
async function lineasVinculadas(db: DbOrTx, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const sust = sql`select 1 from movimiento_justificacion s where s.sustituye_a = ${movimientoJustificacion.id}`;
  const filas = await db
    .select({ id: movimientoJustificacion.retiradaLineaId })
    .from(movimientoJustificacion)
    .where(
      and(
        eq(movimientoJustificacion.tipo, 'AUTO_RETIRADA'),
        inArray(movimientoJustificacion.retiradaLineaId, ids),
        sql`not exists (${sust})`,
      ),
    );
  return new Set(filas.map((f) => f.id).filter((x): x is string => x !== null));
}

/** Estado de cada línea indicada. `ventanaDias` = WITHDRAWAL_LINK_WINDOW_DAYS. */
export async function estadosLineasRetirada(
  db: DbOrTx,
  lineas: { id: string; confirmadaAt: Date; importada: boolean }[],
  ahora: Date,
  ventanaDias: number,
): Promise<Map<string, EstadoLineaRetiradaSiweb>> {
  const ids = lineas.map((l) => l.id);
  const vinculadas = await lineasVinculadas(db, ids);
  const envios = ids.length
    ? await db
        .select({ id: outbox.entidadId, status: outbox.status })
        .from(outbox)
        .where(and(eq(outbox.operation, OPERACION_RETIRADA), inArray(outbox.entidadId, ids)))
    : [];
  const envio = new Map(envios.map((e) => [e.id, e.status]));
  const r = new Map<string, EstadoLineaRetiradaSiweb>();
  for (const l of lineas) {
    const st = envio.get(l.id);
    let e: EstadoLineaRetiradaSiweb;
    if (l.importada) e = 'importada';
    else if (vinculadas.has(l.id)) e = 'vinculada';
    else if (st === 'sent' || st === 'resolved_manually') e = 'enviada';
    else if (st === 'failed' || st === 'needs_reconciliation') e = 'pendiente';
    // Sin envío, o en cola sin salir (p. ej. prueba de salida caducada): pasado el plazo, pendiente.
    else e = l.confirmadaAt.getTime() + ventanaDias * DIA_MS < ahora.getTime() ? 'pendiente' : 'en_plazo';
    r.set(l.id, e);
  }
  return r;
}

export interface LineaRetiradaPendiente {
  lineaId: string;
  retiradaId: string;
  numero: string;
  fecha: string;
  cn: string;
  nombre: string;
  lote: string;
  unidades: number;
  confirmadaAt: Date;
}

/**
 * Líneas «pendiente de dar de baja en Siweb360» para la bandeja y el informe semanal: retiradas vigentes y no
 * importadas, sin salida dada por la app (las que siguen en cola cuentan; las enviadas con error ya salen en la
 * bandeja del outbox), sin vínculo y con el
 * plazo de vinculación pasado.
 */
export async function lineasRetiradaPendientes(
  db: DbOrTx,
  ahora: Date,
  ventanaDias: number,
): Promise<LineaRetiradaPendiente[]> {
  const limite = new Date(ahora.getTime() - ventanaDias * DIA_MS);
  const filas = await db
    .select({ l: retiradaLinea, r: retirada })
    .from(retiradaLinea)
    .innerJoin(retirada, eq(retirada.id, retiradaLinea.retiradaId))
    .where(
      and(
        isNull(retirada.importacionId),
        lt(retirada.confirmadaAt, limite),
        notExists(
          db
            .select({ x: sql`1` })
            .from(retiradaAnulacion)
            .where(eq(retiradaAnulacion.retiradaId, retirada.id)),
        ),
        notExists(
          db
            .select({ x: sql`1` })
            .from(outbox)
            .where(
              and(
                eq(outbox.operation, OPERACION_RETIRADA),
                eq(outbox.entidadId, retiradaLinea.id),
                inArray(outbox.status, ['sent', 'resolved_manually', 'failed', 'needs_reconciliation']),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(retirada.confirmadaAt), asc(retiradaLinea.numero));
  const vinculadas = await lineasVinculadas(
    db,
    filas.map((f) => f.l.id),
  );
  return filas
    .filter((f) => !vinculadas.has(f.l.id))
    .map(({ l, r }) => ({
      lineaId: l.id,
      retiradaId: r.id,
      numero: r.numero,
      fecha: r.fecha,
      cn: l.cn,
      nombre: l.nombre,
      lote: l.lote,
      unidades: l.unidades,
      confirmadaAt: r.confirmadaAt,
    }));
}
