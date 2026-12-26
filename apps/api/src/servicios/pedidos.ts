import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  appendAudit,
  dispensacion,
  dispensacionVigente,
  pedidoPendiente,
  recetaLinea,
  type DbOrTx,
} from '@mmx/db';
import { DomainError, type EstadoLinea } from '@mmx/shared';
import { ahoraDe, type AppDeps } from '../deps';
import type { ContextoPeticion } from './recetas';

/** Pedidos vinculados a una línea de receta (specs/024). Siempre dentro de la transacción de quien los llama. */

export interface Entregado {
  envases: number;
  forma: number;
  /** false: de alguna fracción no se sabe cuántas unidades tiene (specs/031). */
  comparable: boolean;
}
const NADA: Entregado = { envases: 0, forma: 0, comparable: true };

/** Lo ya entregado por línea (sin anuladas): envases y unidades de dosificación en fracciones. */
export async function entregadoPorLinea(tx: DbOrTx, lineas: string[]): Promise<Map<string, Entregado>> {
  if (!lineas.length) return new Map();
  const filas = await tx
    .select({
      id: dispensacion.recetaLineaId,
      envases: sql<number>`coalesce(sum(${dispensacion.unidades}), 0)::int`,
      forma: sql<number>`coalesce(sum(${dispensacion.unidadesForma}), 0)::int`,
      comparable: sql<boolean>`bool_and(${dispensacion.fraccion} is null or jsonb_typeof(${dispensacion.fraccion}->'contenido') = 'number')`,
    })
    .from(dispensacion)
    .where(and(inArray(dispensacion.recetaLineaId, lineas), dispensacionVigente))
    .groupBy(dispensacion.recetaLineaId);
  return new Map(filas.map(({ id, ...f }) => [id!, f]));
}

export const entregadoEnLinea = async (tx: DbOrTx, lineaId: string): Promise<Entregado> =>
  (await entregadoPorLinea(tx, [lineaId])).get(lineaId) ?? NADA;

/** ¿Queda alguna entrega sin anular de esta receta? */
export async function hayEntregas(tx: DbOrTx, recetaId: string): Promise<boolean> {
  const [x] = await tx
    .select({ id: dispensacion.id })
    .from(dispensacion)
    .where(and(eq(dispensacion.recetaId, recetaId), dispensacionVigente))
    .limit(1);
  return !!x;
}

/** Leída por error, o recetada pero el propietario no la quiere: ni se entrega, ni se pide, ni se sustituye (specs/032). */
export const NO_DISPENSABLES: EstadoLinea[] = ['NO_EN_RECETA', 'NO_QUERIDA'];
export function exigirDispensable(l: { estado: EstadoLinea }) {
  if (NO_DISPENSABLES.includes(l.estado)) throw new DomainError('MEDICAMENTO_NO_DISPENSABLE');
}

/**
 * Lo que falta de una línea sin completar. Al menos 1: con otro formato, los envases entregados pueden igualar a los
 * prescritos sin haber completado la línea.
 */
export function loQueFalta(
  l: { cantidadEnvases: number | null; unidadesFormaPrescritas: number | null },
  ya: Entregado = NADA,
) {
  return {
    faltanEnvases: Math.max((l.cantidadEnvases ?? 1) - ya.envases, 1),
    faltanUnidadesForma:
      ya.forma > 0 && l.unidadesFormaPrescritas !== null
        ? Math.max(l.unidadesFormaPrescritas - ya.forma, 1)
        : null,
  };
}

const abiertosDe = (lineaId: string) =>
  and(eq(pedidoPendiente.recetaLineaId, lineaId), inArray(pedidoPendiente.estado, ['pendiente', 'recibido']));

const auditar = (tx: DbOrTx, c: ContextoPeticion, accion: string, id: string, despues?: unknown) =>
  appendAudit(tx, {
    actor: c.usuario.id,
    accion,
    entidad: 'pedido_pendiente',
    entidadId: id,
    despues,
    ip: c.ip,
    userAgent: c.userAgent,
  });

/** Deja la línea con un pedido abierto: el que ya tenía o uno nuevo con lo que falta. Bloquea la línea. */
export async function asegurarPedido(
  tx: DbOrTx,
  d: Pick<AppDeps, 'cipher' | 'clock'>,
  lineaId: string,
  p: { cn: string; motivo: string; contactoTutor: string | null },
  c: ContextoPeticion,
): Promise<{ id: string; creado: boolean }> {
  const [l] = await tx.select().from(recetaLinea).where(eq(recetaLinea.id, lineaId)).for('update');
  if (!l) throw new DomainError('NO_ENCONTRADO');
  if (l.estado === 'DISPENSADA') throw new DomainError('CONFLICTO', 'Este medicamento ya está entregado');
  exigirDispensable(l);
  if (l.cnPrescrito && l.cnPrescrito !== p.cn)
    throw new DomainError('VALIDACION', 'El pedido debe ser del medicamento prescrito en la línea');
  await tx
    .update(recetaLinea)
    .set({ esperaDesde: l.esperaDesde ?? ahoraDe(d), esperaDescartadaAt: null })
    .where(eq(recetaLinea.id, lineaId));
  const [abierto] = await tx
    .select({ id: pedidoPendiente.id, contacto: pedidoPendiente.contactoTutorEnc })
    .from(pedidoPendiente)
    .where(abiertosDe(lineaId))
    .orderBy(pedidoPendiente.createdAt)
    .limit(1);
  const contactoTutorEnc = d.cipher.encrypt(p.contactoTutor);
  if (abierto) {
    if (contactoTutorEnc && !abierto.contacto)
      await tx.update(pedidoPendiente).set({ contactoTutorEnc }).where(eq(pedidoPendiente.id, abierto.id));
    return { id: abierto.id, creado: false };
  }
  const unidades = loQueFalta(l, await entregadoEnLinea(tx, lineaId)).faltanEnvases;
  const [nuevo] = await tx
    .insert(pedidoPendiente)
    .values({
      cn: p.cn,
      nregistro: l.nregistro,
      unidades,
      motivo: p.motivo,
      recetaLineaId: lineaId,
      contactoTutorEnc,
      creadoPor: c.usuario.id,
    })
    .returning({ id: pedidoPendiente.id });
  await auditar(tx, c, 'pedido_crear', nuevo!.id, { cn: p.cn, unidades, recetaLineaId: lineaId });
  return { id: nuevo!.id, creado: true };
}

/** Tras entregar: línea completa → sus pedidos se cierran; si falta algo, vuelven a esperar por el resto. */
export async function ajustarPedidosTrasEntrega(
  tx: DbOrTx,
  l: typeof recetaLinea.$inferSelect,
  completa: boolean,
  c: ContextoPeticion,
) {
  const unidades = loQueFalta(l, await entregadoEnLinea(tx, l.id)).faltanEnvases;
  const cambiados = await tx
    .update(pedidoPendiente)
    .set(completa ? { estado: 'entregado' } : { estado: 'pendiente', unidades })
    .where(abiertosDe(l.id))
    .returning({ id: pedidoPendiente.id });
  for (const p of cambiados)
    await auditar(
      tx,
      c,
      completa ? 'pedido_entregado' : 'pedido_pendiente',
      p.id,
      completa ? undefined : { unidades },
    );
}

/** Cancela los pedidos abiertos y devuelve cuántos eran. */
export async function cancelarPedidos(tx: DbOrTx, lineaId: string, c: ContextoPeticion): Promise<number> {
  const cancelados = await tx
    .update(pedidoPendiente)
    .set({ estado: 'cancelado' })
    .where(abiertosDe(lineaId))
    .returning({ id: pedidoPendiente.id });
  for (const p of cancelados) await auditar(tx, c, 'pedido_cancelado', p.id);
  return cancelados.length;
}
