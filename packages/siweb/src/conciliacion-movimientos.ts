import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import {
  OPERACION_RETIRADA,
  appendAudit,
  cimavetPresentacion,
  conciliacion,
  dispensacion,
  dispensacionVigente,
  lineasVinculadas,
  movimientoJustificacion,
  outbox,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  siwebMovimiento,
  siwebVariantMap,
  unidadesVinculadas,
  type Db,
  type DbOrTx,
} from '@mmx/db';
import { conciliarMovimientos, exigirMotivoCompatible, type MovimientoSiweb } from '@mmx/domain';
import { DomainError, diaMadrid, horaMadridAUtc, type JustificarMovimientoBody } from '@mmx/shared';
import type { SiwebClient } from './client';
import { claveRetirada } from './outbox';

/**
 * Conciliación de los movimientos de medicamentos de Siweb360 (specs/011, FR-009). Cada noche, tras la
 * conciliación de ventas, se lee el historial desde la fecha de corte, se guarda (solo inserción) y se vinculan
 * solos los movimientos que tienen pareja en la app; el resto queda en la bandeja «Movimientos sin justificar».
 */

const CLAVE_RECEPCION = /^MMX-REC-([0-9a-f-]{36})-L(\d+)$/;
const DIA_MS = 24 * 3600_000;

type Justificacion = typeof movimientoJustificacion.$inferSelect;

export interface ResultadoConciliacionMovimientosDia {
  leidos: number;
  nuevos: number;
  vinculados: number;
  sinJustificar: number;
}

export async function conciliarMovimientosDia(
  db: Db,
  client: SiwebClient,
  o: { corte: string | undefined; almacenId: number; ahora: Date; ventanaDias?: number },
): Promise<ResultadoConciliacionMovimientosDia | { inactivo: string }> {
  if (!o.corte) return { inactivo: 'sin fecha de corte (ENTRY_CUTOVER_DATE)' };
  const corte = horaMadridAUtc(o.corte);
  // Se relee desde el día anterior al último movimiento guardado (por si llegó tarde); nunca antes del corte.
  const [ultimo] = await db
    .select({ at: siwebMovimiento.createdAtSiweb })
    .from(siwebMovimiento)
    .orderBy(desc(siwebMovimiento.createdAtSiweb))
    .limit(1);
  const desde = ultimo
    ? diaMadrid(new Date(Math.max(corte.getTime(), ultimo.at.getTime() - DIA_MS)))
    : o.corte;
  const leidos = await client.movements({
    warehouse_id: o.almacenId,
    date_from: desde,
    date_to: diaMadrid(o.ahora),
  });
  const cnDe = new Map((await db.select().from(siwebVariantMap)).map((m) => [m.variantId, m.cn]));
  let nuevos = 0;
  for (const m of leidos) {
    // Solo el almacén configurado, aunque la API ignorase el filtro.
    if (m.warehouse_id !== o.almacenId || !m.created_at) continue;
    const ins = await db
      .insert(siwebMovimiento)
      .values({
        id: m.id,
        variantId: m.variant_id,
        cn: cnDe.get(m.variant_id) ?? null,
        warehouseId: m.warehouse_id,
        quantity: m.quantity,
        reason: m.reason,
        referenceType: m.reference_type ?? null,
        referenceId: m.reference_id,
        referenceNumber: m.reference_number ?? null,
        batchNumber: m.batch_number ?? null,
        expiryDate: m.expiry_date?.slice(0, 10) ?? null,
        notes: m.notes ?? null,
        createdAtSiweb: horaMadridAUtc(m.created_at),
        leidoAt: o.ahora,
      })
      .onConflictDoNothing()
      .returning({ id: siwebMovimiento.id });
    nuevos += ins.length;
  }

  // Candidatos: medicamentos guardados desde el corte que aún no tienen vínculo ni justificación.
  // shortcut: relee todos los pendientes desde el corte cada noche; basta para cientos por semana, paginar si crece.
  const guardados = await db
    .select()
    .from(siwebMovimiento)
    .where(and(isNotNull(siwebMovimiento.cn), gte(siwebMovimiento.createdAtSiweb, corte)));
  const conJustificacion = await justificacionesVigentes(
    db,
    guardados.map((g) => g.id),
  );
  const pendientes = guardados.filter((g) => !conJustificacion.has(g.id));

  const recepciones = [
    ...new Set(
      pendientes.map((p) => CLAVE_RECEPCION.exec(p.notes ?? '')?.[1]).filter((x): x is string => !!x),
    ),
  ];
  const lineasRecepcion = new Map<string, string>();
  if (recepciones.length) {
    for (const l of await db
      .select({
        id: recepcionLinea.id,
        recepcionId: recepcionLinea.recepcionId,
        numero: recepcionLinea.numero,
      })
      .from(recepcionLinea)
      .where(inArray(recepcionLinea.recepcionId, recepciones)))
      lineasRecepcion.set(`MMX-REC-${l.recepcionId}-L${l.numero}`, l.id);
  }
  const tickets = [...new Set(pendientes.map((p) => p.referenceId).filter((x): x is string => !!x))];
  const ventas = tickets.length
    ? (
        await db
          .select({
            movimientoId: conciliacion.movimientoId,
            cn: dispensacion.cn,
            dispensacionId: dispensacion.id,
          })
          .from(conciliacion)
          .innerJoin(dispensacion, eq(dispensacion.id, conciliacion.dispensacionId))
          .where(inArray(sql<string>`split_part(${conciliacion.movimientoId}, ':', 1)`, tickets))
      ).map((v) => ({
        ticketId: v.movimientoId.split(':')[0] ?? '',
        cn: v.cn,
        dispensacionId: v.dispensacionId,
      }))
    : [];

  const movs: MovimientoSiweb[] = pendientes.map((p) => ({
    id: p.id,
    variantId: p.variantId,
    cn: p.cn,
    warehouseId: p.warehouseId,
    quantity: p.quantity,
    reason: p.reason,
    referenceId: p.referenceId,
    notes: p.notes,
    lote: p.batchNumber,
    fecha: p.createdAtSiweb,
  }));
  const retiradas = await lineasRetiradaConciliables(db);
  const r = conciliarMovimientos(movs, {
    corte,
    almacenId: o.almacenId,
    lineasRecepcion,
    ventas,
    yaJustificados: new Set(),
    ...retiradas,
    ventanaDias: o.ventanaDias ?? 7,
  });
  if (r.vinculados.length)
    await db.insert(movimientoJustificacion).values(
      r.vinculados.map((v) => ({
        movimientoId: v.movimientoId,
        tipo: v.tipo,
        recepcionLineaId: v.tipo === 'AUTO_RECEPCION' ? v.recepcionLineaId : null,
        dispensacionId: v.tipo === 'AUTO_VENTA' ? v.dispensacionId : null,
        retiradaLineaId: v.tipo === 'AUTO_RETIRADA' ? v.retiradaLineaId : null,
        actor: 'sales-reconciliation',
        at: o.ahora,
      })),
    );
  return {
    leidos: leidos.length,
    nuevos,
    vinculados: r.vinculados.length,
    sinJustificar: r.sinJustificar.length,
  };
}

/** ¿La salida de la línea no la dio la app? Sin envío, fallido o resuelto a mano (FR-011). */
const salidaSinApp = (envio: string | null | undefined) =>
  !envio || envio === 'failed' || envio === 'resolved_manually';

/**
 * Líneas de retirada que la conciliación puede vincular (specs/018): de retiradas no importadas, sin una salida ya
 * vinculada. Las que la app envió se casan por su clave, también si la retirada se anuló; el resto, solo las vigentes,
 * por CN, lote y unidades. Un envío fallido o resuelto a mano admite las dos: la salida la pudo dar la app o una
 * persona. Las anuladas sin una entrada vinculada esperan la que se da a mano para devolver el stock.
 */
async function lineasRetiradaConciliables(db: Db) {
  const todas = await db
    .select({ l: retiradaLinea, confirmadaAt: retirada.confirmadaAt, anuladaAt: retiradaAnulacion.at })
    .from(retiradaLinea)
    .innerJoin(retirada, eq(retirada.id, retiradaLinea.retiradaId))
    .leftJoin(retiradaAnulacion, eq(retiradaAnulacion.retiradaId, retirada.id))
    .where(isNull(retirada.importacionId));
  const ids = todas.map((f) => f.l.id);
  const salidas = await unidadesVinculadas(db, ids, 'salida');
  const conSalida = new Set(ids.filter((id) => salidas.get(id)?.faltan === 0));
  const conEntrada = await lineasVinculadas(db, ids, 'entrada');
  const filas = todas.filter((f) => !conSalida.has(f.l.id));
  const envios = new Map(
    filas.length
      ? (
          await db
            .select({ id: outbox.entidadId, status: outbox.status })
            .from(outbox)
            .where(
              and(
                eq(outbox.operation, OPERACION_RETIRADA),
                inArray(
                  outbox.entidadId,
                  filas.map((f) => f.l.id),
                ),
              ),
            )
        ).map((x) => [x.id, x.status])
      : [],
  );
  const datos = (l: typeof retiradaLinea.$inferSelect) => ({
    id: l.id,
    cn: l.cn,
    lote: l.lote,
    unidades: l.unidades,
  });
  return {
    lineasRetiradaClave: new Map(
      filas.filter((f) => envios.has(f.l.id)).map((f) => [claveRetirada(f.l.retiradaId, f.l.numero), f.l.id]),
    ),
    lineasRetiradaLibres: filas
      // Con una salida parcial ya vinculada, el resto se vincula a mano: casar por el total contaría unidades de más.
      .filter((f) => !f.anuladaAt && !salidas.has(f.l.id) && salidaSinApp(envios.get(f.l.id)))
      .map((f) => ({ ...datos(f.l), confirmadaAt: f.confirmadaAt })),
    lineasRetiradaAnuladas: todas.flatMap((f) =>
      f.anuladaAt && !conEntrada.has(f.l.id)
        ? [{ ...datos(f.l), anuladaAt: f.anuladaAt, salidaVinculada: conSalida.has(f.l.id) }]
        : [],
    ),
  };
}

/** Justificaciones vigentes (no sustituidas por otra) de unos movimientos. */
export async function justificacionesVigentes(db: Db, ids: number[]): Promise<Map<number, Justificacion>> {
  if (!ids.length) return new Map();
  const todas = await db
    .select()
    .from(movimientoJustificacion)
    .where(inArray(movimientoJustificacion.movimientoId, ids));
  return vigentesDe(todas);
}

function vigentesDe(todas: Justificacion[]): Map<number, Justificacion> {
  const sustituidas = new Set(todas.map((j) => j.sustituyeA).filter(Boolean));
  return new Map(todas.filter((j) => !sustituidas.has(j.id)).map((j) => [j.movimientoId, j]));
}

/** Fila de la bandeja de movimientos, con la justificación vigente si la hay. */
export interface MovimientoBandeja {
  id: number;
  fecha: Date;
  cn: string | null;
  nombre: string | null;
  lote: string | null;
  caducidad: string | null;
  unidades: number;
  motivoSiweb: string;
  referencia: string | null;
  justificacion: Justificacion | null;
}

/** Movimientos de medicamentos desde el corte (y opcionalmente entre `desde` y `hasta`), con o sin justificar. */
export async function listarMovimientos(
  db: Db,
  o: {
    corte: string;
    estado: 'sin_justificar' | 'justificados';
    desde?: string | undefined;
    hasta?: string | undefined;
  },
): Promise<MovimientoBandeja[]> {
  const corte = horaMadridAUtc(o.corte);
  const inicio = o.desde && horaMadridAUtc(o.desde) > corte ? horaMadridAUtc(o.desde) : corte;
  const filas = await db
    .select({ m: siwebMovimiento, nombre: cimavetPresentacion.nombre })
    .from(siwebMovimiento)
    .leftJoin(cimavetPresentacion, eq(cimavetPresentacion.cn, siwebMovimiento.cn))
    .where(
      and(
        isNotNull(siwebMovimiento.cn),
        gte(siwebMovimiento.createdAtSiweb, inicio),
        o.hasta
          ? lt(siwebMovimiento.createdAtSiweb, new Date(horaMadridAUtc(o.hasta).getTime() + DIA_MS))
          : undefined,
      ),
    )
    .orderBy(siwebMovimiento.createdAtSiweb);
  const vigentes = await justificacionesVigentes(
    db,
    filas.map((f) => f.m.id),
  );
  return filas
    .filter((f) => (o.estado === 'sin_justificar') === !vigentes.has(f.m.id))
    .map(({ m, nombre }) => ({
      id: m.id,
      fecha: m.createdAtSiweb,
      cn: m.cn,
      nombre,
      lote: m.batchNumber,
      caducidad: m.expiryDate,
      unidades: m.quantity,
      motivoSiweb: m.reason,
      referencia: m.referenceNumber ?? m.referenceId,
      justificacion: vigentes.get(m.id) ?? null,
    }));
}

export const movimientosSinJustificar = (db: Db, o: { corte: string }) =>
  listarMovimientos(db, { corte: o.corte, estado: 'sin_justificar' });

/**
 * Cierra un movimiento sin pareja: lo vincula a una línea de recepción, a una dispensación o a una línea de
 * retirada, o lo justifica con un motivo (FR-009b). Nunca edita: si ya tenía una justificación vigente, la nueva la sustituye.
 */
export async function justificarMovimiento(
  db: Db,
  movimientoId: number,
  body: JustificarMovimientoBody,
  actor: string,
  ahora: Date,
): Promise<Justificacion> {
  return db.transaction(async (tx) => {
    const [m] = await tx
      .select()
      .from(siwebMovimiento)
      .where(eq(siwebMovimiento.id, movimientoId))
      .for('update');
    if (!m) throw new DomainError('NO_ENCONTRADO', 'Movimiento de Siweb360 no encontrado');
    if (body.tipo === 'MOTIVO') exigirMotivoCompatible(body.motivo, m.quantity);
    if (body.tipo !== 'MOTIVO') {
      // Solo se vincula a algo de lo que se ofrece (FR-009b; retiradas, specs/018).
      const id =
        body.tipo === 'VINCULO_RECEPCION'
          ? body.recepcionLineaId
          : body.tipo === 'VINCULO_DISPENSACION'
            ? body.dispensacionId
            : body.retiradaLineaId;
      // Dos movimientos a la vez sobre la misma línea: el segundo espera y ve las unidades que quedan.
      if (body.tipo === 'VINCULO_RETIRADA')
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
      const candidatos = await candidatosVinculo(tx, movimientoId);
      if (!candidatos.some((c) => c.tipo === body.tipo && c.id === id)) {
        throw new DomainError(
          'CONFLICTO',
          body.tipo === 'VINCULO_RETIRADA'
            ? 'Solo se puede vincular a una retirada vigente del mismo medicamento a la que le falten esas unidades por dar de baja'
            : 'Solo se puede vincular a una recepción o venta del mismo medicamento y del mismo día',
        );
      }
    }
    const todas = await tx
      .select()
      .from(movimientoJustificacion)
      .where(eq(movimientoJustificacion.movimientoId, movimientoId));
    const vigente = vigentesDe(todas).get(movimientoId) ?? null;
    const [nueva] = await tx
      .insert(movimientoJustificacion)
      .values({
        movimientoId,
        tipo: body.tipo === 'VINCULO_RETIRADA' ? 'AUTO_RETIRADA' : body.tipo,
        recepcionLineaId: body.tipo === 'VINCULO_RECEPCION' ? body.recepcionLineaId : null,
        dispensacionId: body.tipo === 'VINCULO_DISPENSACION' ? body.dispensacionId : null,
        retiradaLineaId: body.tipo === 'VINCULO_RETIRADA' ? body.retiradaLineaId : null,
        motivo: body.tipo === 'MOTIVO' ? body.motivo : null,
        nota: body.nota,
        sustituyeA: vigente?.id ?? null,
        actor,
        at: ahora,
      })
      .returning();
    if (!nueva) throw new Error('No se pudo guardar la justificación');
    await appendAudit(tx, {
      actor,
      accion: 'movimiento_justificar',
      entidad: 'siweb_movimiento',
      entidadId: String(movimientoId),
      antes: vigente ? { justificacionId: vigente.id, tipo: vigente.tipo, motivo: vigente.motivo } : null,
      despues: { justificacionId: nueva.id, tipo: nueva.tipo, motivo: nueva.motivo, nota: nueva.nota },
    });
    return nueva;
  });
}

/** Registro de la app al que se puede vincular a mano un movimiento (T052). Sin datos personales. */
export interface CandidatoVinculo {
  tipo: 'VINCULO_RECEPCION' | 'VINCULO_DISPENSACION' | 'VINCULO_RETIRADA';
  id: string;
  fecha: string | Date;
  nombre: string;
  lote: string | null;
  /** En una retirada, las que faltan por vincular. */
  unidades: number;
}

/**
 * Candidatas para vincular a mano un movimiento (specs/011, FR-009b): mismo código nacional y mismo día (Madrid)
 * que el movimiento. Entradas → líneas de recepciones finalizadas; salidas → dispensaciones vigentes y, de cualquier
 * día, líneas de retirada a las que les falten al menos esas unidades (specs/018).
 */
export async function candidatosVinculo(db: DbOrTx, movimientoId: number): Promise<CandidatoVinculo[]> {
  const [m] = await db.select().from(siwebMovimiento).where(eq(siwebMovimiento.id, movimientoId));
  if (!m) throw new DomainError('NO_ENCONTRADO', 'Movimiento de Siweb360 no encontrado');
  if (!m.cn) return [];
  const dia = diaMadrid(m.createdAtSiweb);
  if (m.quantity > 0) {
    const filas = await db
      .select({ l: recepcionLinea, r: recepcion })
      .from(recepcionLinea)
      .innerJoin(recepcion, eq(recepcion.id, recepcionLinea.recepcionId))
      .where(
        and(
          eq(recepcionLinea.cn, m.cn),
          sql`coalesce(${recepcion.fechaRecepcion}, ${recepcion.fechaCompra}) = ${dia}`,
          sql`${recepcion.estado} not in ('ABIERTA', 'DESCARTADA')`,
        ),
      )
      .orderBy(recepcionLinea.numero);
    return filas.map(({ l, r }) => ({
      tipo: 'VINCULO_RECEPCION',
      id: l.id,
      fecha: r.fechaRecepcion ?? r.fechaCompra,
      nombre: l.nombreFarmaco,
      lote: l.lote,
      unidades: l.unidades,
    }));
  }
  const siguiente = new Date(Date.parse(`${dia}T00:00:00Z`) + DIA_MS).toISOString().slice(0, 10);
  const filas = await db
    .select()
    .from(dispensacion)
    .where(
      and(
        eq(dispensacion.cn, m.cn),
        gte(dispensacion.fechaVenta, horaMadridAUtc(dia)),
        lt(dispensacion.fechaVenta, horaMadridAUtc(siguiente)),
        dispensacionVigente,
      ),
    )
    .orderBy(dispensacion.fechaVenta);
  return [
    ...filas.map((x) => ({
      tipo: 'VINCULO_DISPENSACION' as const,
      id: x.id,
      fecha: x.fechaVenta,
      nombre: x.nombreFarmaco,
      lote: x.lote,
      unidades: x.unidades,
    })),
    // Una venta del TPV nunca es la salida de una retirada.
    ...(m.reason === 'sale_shipment' ? [] : await retiradasConUnidades(db, m.cn, -m.quantity)),
  ];
}

/** Líneas de retirada vigentes cuya salida no dio la app y a las que les faltan al menos `unidades` por vincular. */
async function retiradasConUnidades(db: DbOrTx, cn: string, unidades: number): Promise<CandidatoVinculo[]> {
  const filas = await db
    .select({ l: retiradaLinea, r: retirada, envio: outbox.status })
    .from(retiradaLinea)
    .innerJoin(retirada, eq(retirada.id, retiradaLinea.retiradaId))
    .leftJoin(retiradaAnulacion, eq(retiradaAnulacion.retiradaId, retirada.id))
    .leftJoin(outbox, and(eq(outbox.operation, OPERACION_RETIRADA), eq(outbox.entidadId, retiradaLinea.id)))
    .where(and(eq(retiradaLinea.cn, cn), isNull(retirada.importacionId), isNull(retiradaAnulacion.id)))
    .orderBy(retirada.confirmadaAt, retiradaLinea.numero);
  const vinculadas = await unidadesVinculadas(
    db,
    filas.map((f) => f.l.id),
  );
  return filas.flatMap(({ l, r, envio }) => {
    const faltan = vinculadas.get(l.id)?.faltan ?? l.unidades;
    return salidaSinApp(envio) && faltan >= unidades
      ? [
          {
            tipo: 'VINCULO_RETIRADA' as const,
            id: l.id,
            fecha: r.fecha,
            nombre: `${r.numero} · ${l.nombre}`,
            lote: l.lote,
            unidades: faltan,
          },
        ]
      : [];
  });
}
