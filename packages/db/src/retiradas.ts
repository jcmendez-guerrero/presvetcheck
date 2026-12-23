import { and, asc, eq, gt, inArray, isNull, lt, ne, notExists, sql } from 'drizzle-orm';
import type { DbOrTx } from './client';
import {
  movimientoJustificacion,
  outbox,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  siwebMovimiento,
} from './schema';

/**
 * Estado de las líneas de retirada frente a Siweb360 (specs/018). Lo comparten la API (detalle y lista), la bandeja
 * de pendientes y el informe semanal, así que vive junto a las tablas.
 */

/** Operación del outbox que da la salida de una línea de retirada (constitución 1.2.0). */
export const OPERACION_RETIRADA = 'stock_adjustment_withdrawal';

/**
 * Alta o actualización de un veterinario o una clínica como proveedor (specs/027). Comparte la tabla `outbox`, pero
 * tiene su propio despachador (`ContactosService`) y su propia pantalla: el resto de consultas usa `sinContactos`.
 */
export const OPERACION_CONTACTO = 'siweb_sincronizar_contacto';
export const sinContactos = ne(outbox.operation, OPERACION_CONTACTO);

export type EstadoLineaRetiradaSiweb = 'vinculada' | 'enviada' | 'pendiente' | 'en_plazo' | 'importada';

const DIA_MS = 24 * 3_600_000;

/**
 * Unidades de cada línea con un vínculo AUTO_RETIRADA vigente (no sustituido): el de sus salidas o, en una retirada
 * anulada, el de la entrada dada a mano después. Una línea se puede dar de baja en varias salidas (2 + 1). Solo
 * aparecen las líneas con algún vínculo.
 */
export async function unidadesVinculadas(
  db: DbOrTx,
  ids: string[],
  sentido: 'salida' | 'entrada' = 'salida',
): Promise<Map<string, { vinculadas: number; faltan: number }>> {
  if (!ids.length) return new Map();
  const sust = sql`select 1 from movimiento_justificacion s
    where s.sustituye_a = coalesce(${movimientoJustificacion.principalId}, ${movimientoJustificacion.id})`;
  const filas = await db
    .select({
      id: retiradaLinea.id,
      unidades: retiradaLinea.unidades,
      vinculadas: sql<number>`sum(coalesce(${movimientoJustificacion.retiradaUnidades}, abs(${siwebMovimiento.quantity})))::int`,
    })
    .from(movimientoJustificacion)
    .innerJoin(retiradaLinea, eq(retiradaLinea.id, movimientoJustificacion.retiradaLineaId))
    .innerJoin(siwebMovimiento, eq(siwebMovimiento.id, movimientoJustificacion.movimientoId))
    .where(
      and(
        sentido === 'salida' ? lt(siwebMovimiento.quantity, 0) : gt(siwebMovimiento.quantity, 0),
        eq(movimientoJustificacion.tipo, 'AUTO_RETIRADA'),
        inArray(movimientoJustificacion.retiradaLineaId, ids),
        sql`not exists (${sust})`,
      ),
    )
    .groupBy(retiradaLinea.id, retiradaLinea.unidades);
  return new Map(
    filas.map((f) => [f.id, { vinculadas: f.vinculadas, faltan: Math.max(0, f.unidades - f.vinculadas) }]),
  );
}

/** Líneas con todas sus unidades vinculadas a salidas. */
export async function lineasVinculadas(db: DbOrTx, ids: string[]): Promise<Set<string>> {
  const u = await unidadesVinculadas(db, ids);
  return new Set([...u].filter(([, x]) => x.faltan === 0).map(([id]) => id));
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
    else if (st === 'sent') e = 'enviada';
    else if (st === 'failed' || st === 'needs_reconciliation') e = 'pendiente';
    // Sin envío, en cola sin salir (p. ej. prueba de salida caducada) o cerrada a mano: pasado el plazo, pendiente.
    else e = l.confirmadaAt.getTime() + ventanaDias * DIA_MS < ahora.getTime() ? 'pendiente' : 'en_plazo';
    r.set(l.id, e);
  }
  return r;
}

/**
 * Envíos a Siweb360 fallidos o dudosos que una persona tiene que mirar. Fuera quedan las salidas de retirada que ya
 * constan en Siweb360 y las fallidas de retiradas anuladas (no salió nada); las dudosas de una anulada sí se miran.
 */
export async function enviosPorRevisar(db: DbOrTx): Promise<string[]> {
  const filas = await db
    .select({
      id: outbox.id,
      status: outbox.status,
      lineaId: retiradaLinea.id,
      anulada: retiradaAnulacion.id,
    })
    .from(outbox)
    .leftJoin(
      retiradaLinea,
      and(eq(outbox.operation, OPERACION_RETIRADA), eq(retiradaLinea.id, outbox.entidadId)),
    )
    .leftJoin(retiradaAnulacion, eq(retiradaAnulacion.retiradaId, retiradaLinea.retiradaId))
    .where(and(inArray(outbox.status, ['failed', 'needs_reconciliation']), sinContactos));
  const conSalida = await lineasVinculadas(
    db,
    filas.flatMap((f) => f.lineaId ?? []),
  );
  return filas
    .filter((f) => !f.lineaId || (!conSalida.has(f.lineaId) && !(f.anulada && f.status === 'failed')))
    .map((f) => f.id);
}

export interface LineaRetiradaPendiente {
  lineaId: string;
  retiradaId: string;
  numero: string;
  fecha: string;
  cn: string;
  nombre: string;
  lote: string;
  /** Las que faltan por dar de baja: si ya hay una salida parcial vinculada, solo el resto. */
  unidades: number;
  confirmadaAt: Date;
  /** Envío de su salida que sigue en la cola de la app: hay que cerrarlo antes de darla a mano o saldría dos veces. */
  envioEnCola: string | null;
  /** Alguien cerró su envío a mano y la salida aún no consta: hay que comprobarlo antes de darla otra vez. */
  cerradaAMano: boolean;
}

/**
 * Líneas «pendiente de dar de baja en Siweb360» para la bandeja y el informe semanal: retiradas vigentes y no
 * importadas, sin salida dada por la app (las que siguen en cola van con `envioEnCola`; las enviadas con error ya salen
 * en la bandeja del outbox), sin vínculo y con el plazo de vinculación pasado.
 */
export async function lineasRetiradaPendientes(
  db: DbOrTx,
  ahora: Date,
  ventanaDias: number,
): Promise<LineaRetiradaPendiente[]> {
  const limite = new Date(ahora.getTime() - ventanaDias * DIA_MS);
  const filas = await db
    .select({ l: retiradaLinea, r: retirada, envio: outbox.id, estadoEnvio: outbox.status })
    .from(retiradaLinea)
    .innerJoin(retirada, eq(retirada.id, retiradaLinea.retiradaId))
    .leftJoin(
      outbox,
      and(
        eq(outbox.operation, OPERACION_RETIRADA),
        eq(outbox.entidadId, retiradaLinea.id),
        inArray(outbox.status, ['pending', 'resolved_manually']),
      ),
    )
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
                inArray(outbox.status, ['sent', 'failed', 'needs_reconciliation']),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(retirada.confirmadaAt), asc(retiradaLinea.numero));
  const vinculadas = await unidadesVinculadas(
    db,
    filas.map((f) => f.l.id),
  );
  return filas
    .filter((f) => vinculadas.get(f.l.id)?.faltan !== 0)
    .map(({ l, r, envio, estadoEnvio }) => ({
      lineaId: l.id,
      retiradaId: r.id,
      numero: r.numero,
      fecha: r.fecha,
      cn: l.cn,
      nombre: l.nombre,
      lote: l.lote,
      unidades: vinculadas.get(l.id)?.faltan ?? l.unidades,
      confirmadaAt: r.confirmadaAt,
      envioEnCola: estadoEnvio === 'pending' ? envio : null,
      cerradaAMano: estadoEnvio === 'resolved_manually',
    }));
}
