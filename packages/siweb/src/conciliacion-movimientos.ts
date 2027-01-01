import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm';
import {
  OPERACION_RETIRADA,
  appendAudit,
  cimavetPresentacion,
  cn6,
  conciliacion,
  diaRegistro,
  dispensacion,
  dispensacionVigente,
  envasesImportados,
  importacion,
  movimientoJustificacion,
  outbox,
  recepcion,
  recepcionLinea,
  lineaVigente,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  salidaImportada,
  siwebMovimiento,
  siwebVariantMap,
  unidadesVinculadas,
  type Db,
  type DbOrTx,
} from '@mmx/db';
import {
  ENTRADAS_AJENAS,
  conciliarMovimientos,
  exigirMotivoCompatible,
  type MovimientoSiweb,
  taparDnis,
} from '@mmx/domain';
import {
  DomainError,
  claveLote,
  diaMadrid,
  horaMadridAUtc,
  type DispensacionDevolucion,
  type JustificarMovimientoBody,
} from '@mmx/shared';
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
  const { ultimas, vigentes } = await justificaciones(
    db,
    guardados.map((g) => g.id),
  );
  const pendientes = guardados.filter((g) => !vigentes.has(g.id));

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
    await db
      .insert(movimientoJustificacion)
      .values(
        r.vinculados.map((v) => ({
          movimientoId: v.movimientoId,
          tipo: v.tipo,
          recepcionLineaId: v.tipo === 'AUTO_RECEPCION' ? v.recepcionLineaId : null,
          dispensacionId: v.tipo === 'AUTO_VENTA' ? v.dispensacionId : null,
          retiradaLineaId: v.tipo === 'AUTO_RETIRADA' ? v.retiradaLineaId : null,
          // El vínculo a una importación anulada, si lo hay.
          sustituyeA: ultimas.get(v.movimientoId)?.id ?? null,
          actor: 'sales-reconciliation',
          at: o.ahora,
        })),
      )
      // Una persona ya sustituyó ese vínculo mientras tanto: vale el suyo.
      .onConflictDoNothing();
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
  // Con una vuelta parcial ya vinculada, el resto también se vincula a mano.
  const conEntrada = await unidadesVinculadas(db, ids, 'entrada');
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

/** Justificaciones vigentes de unos movimientos: las no sustituidas por otra ni vinculadas a una importación anulada. */
export async function justificacionesVigentes(db: Db, ids: number[]): Promise<Map<number, Justificacion>> {
  return (await justificaciones(db, ids)).vigentes;
}

/** `ultimas` incluye los vínculos a importaciones anuladas: no cuentan, pero la justificación siguiente los sustituye. */
async function justificaciones(db: Db, ids: number[]) {
  const filas = ids.length
    ? await db
        .select({ j: movimientoJustificacion, anuladaAt: importacion.anuladaAt })
        .from(movimientoJustificacion)
        // Por la izquierda: si la retención ya borró la salida, el vínculo sigue contando.
        .leftJoin(salidaImportada, eq(salidaImportada.id, movimientoJustificacion.salidaImportadaId))
        .leftJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
        .where(inArray(movimientoJustificacion.movimientoId, ids))
    : [];
  const ultimas = ultimasDe(filas.map((f) => f.j));
  const anuladas = new Set(filas.filter((f) => f.anuladaAt).map((f) => f.j.id));
  return { ultimas, vigentes: new Map([...ultimas].filter(([, j]) => !anuladas.has(j.id))) };
}

function ultimasDe(todas: Justificacion[]): Map<number, Justificacion> {
  const sustituidas = new Set(todas.map((j) => j.sustituyeA).filter(Boolean));
  // De un grupo (un movimiento que cubre varias retiradas) cuenta su fila principal.
  return new Map(
    todas.filter((j) => !j.principalId && !sustituidas.has(j.id)).map((j) => [j.movimientoId, j]),
  );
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
  // La nota la escribe el personal: sale sin los DNI que lleve (specs/023).
  const sinDni = (j: Justificacion | undefined) => (j ? { ...j, nota: j.nota && taparDnis(j.nota) } : null);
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
      justificacion: sinDni(vigentes.get(m.id)),
    }));
}

export const movimientosSinJustificar = (db: Db, o: { corte: string }) =>
  listarMovimientos(db, { corte: o.corte, estado: 'sin_justificar' });

/**
 * Cierra un movimiento sin pareja: lo vincula a una línea de recepción, a una dispensación o a una línea de
 * retirada o a una salida importada (specs/035), o lo justifica con un motivo (FR-009b). Nunca edita: si ya tenía una justificación vigente, la nueva la sustituye.
 */
export async function justificarMovimiento(
  db: Db,
  movimientoId: number,
  body: JustificarMovimientoBody,
  actor: string,
  ahora: Date,
): Promise<Justificacion> {
  return db.transaction(async (tx) => {
    // Dos personas a la vez: la segunda espera y sustituye a la primera. No vale FOR UPDATE: exige permiso de UPDATE,
    // que la app no tiene en este registro (specs/029).
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`siweb_movimiento:${movimientoId}`}, 0))`,
    );
    const [m] = await tx.select().from(siwebMovimiento).where(eq(siwebMovimiento.id, movimientoId));
    if (!m) throw new DomainError('NO_ENCONTRADO', 'Movimiento de Siweb360 no encontrado');
    if (body.tipo === 'MOTIVO') exigirMotivoCompatible(body.motivo, m.quantity);
    const devolucion =
      body.tipo === 'MOTIVO' && body.motivo === 'DEVOLUCION_CLIENTE'
        ? await exigirDevolucionCliente(tx, m, body)
        : null;
    let reparto: { id: string; unidades: number }[] = [];
    if (body.tipo === 'VINCULO_RETIRADA') {
      reparto = await repartoRetiradas(tx, m, body.retiradaLineaIds);
    } else if (body.tipo !== 'MOTIVO') {
      // FR-009b: solo se vincula a un registro del mismo código nacional, día y sentido (lo mismo que se ofrece).
      const id =
        body.tipo === 'VINCULO_RECEPCION'
          ? body.recepcionLineaId
          : body.tipo === 'VINCULO_SALIDA_IMPORTADA'
            ? body.salidaImportadaId
            : body.dispensacionId;
      // Dos movimientos a la vez sobre una misma salida importada: el segundo espera y ve las unidades que quedan.
      if (body.tipo === 'VINCULO_SALIDA_IMPORTADA')
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
      const candidatos = await candidatosVinculo(tx, movimientoId);
      if (!candidatos.some((c) => c.tipo === body.tipo && c.id === id)) {
        throw new DomainError(
          'CONFLICTO',
          body.tipo === 'VINCULO_SALIDA_IMPORTADA'
            ? 'Solo se puede vincular a una salida importada del mismo medicamento y día a la que le queden unidades'
            : 'Solo se puede vincular a una recepción o venta del mismo medicamento y del mismo día',
        );
      }
    }
    const todas = await tx
      .select()
      .from(movimientoJustificacion)
      .where(eq(movimientoJustificacion.movimientoId, movimientoId));
    const anterior = ultimasDe(todas).get(movimientoId) ?? null;
    const [nueva] = await tx
      .insert(movimientoJustificacion)
      .values({
        movimientoId,
        tipo: body.tipo === 'VINCULO_RETIRADA' ? 'AUTO_RETIRADA' : body.tipo,
        recepcionLineaId: body.tipo === 'VINCULO_RECEPCION' ? body.recepcionLineaId : null,
        dispensacionId:
          body.tipo === 'VINCULO_DISPENSACION' ? body.dispensacionId : (devolucion?.dispensacionId ?? null),
        dispensadaEl: devolucion?.dispensadaEl ?? null,
        retiradaLineaId: reparto[0]?.id ?? null,
        retiradaUnidades: reparto[0]?.unidades ?? null,
        salidaImportadaId: body.tipo === 'VINCULO_SALIDA_IMPORTADA' ? body.salidaImportadaId : null,
        motivo: body.tipo === 'MOTIVO' ? body.motivo : null,
        nota: body.nota,
        sustituyeA: anterior?.id ?? null,
        actor,
        at: ahora,
      })
      .returning();
    if (!nueva) throw new Error('No se pudo guardar la justificación');
    if (reparto.length > 1)
      await tx.insert(movimientoJustificacion).values(
        reparto.slice(1).map((x) => ({
          movimientoId,
          tipo: 'AUTO_RETIRADA',
          retiradaLineaId: x.id,
          retiradaUnidades: x.unidades,
          principalId: nueva.id,
          nota: body.nota,
          actor,
          at: ahora,
        })),
      );
    await appendAudit(tx, {
      actor,
      accion: 'movimiento_justificar',
      entidad: 'siweb_movimiento',
      entidadId: String(movimientoId),
      antes: anterior ? { justificacionId: anterior.id, tipo: anterior.tipo, motivo: anterior.motivo } : null,
      despues: {
        justificacionId: nueva.id,
        tipo: nueva.tipo,
        motivo: nueva.motivo,
        nota: nueva.nota,
        ...(devolucion ?? {}),
        ...(nueva.salidaImportadaId ? { salidaImportadaId: nueva.salidaImportadaId } : {}),
        ...(reparto.length ? { retiradas: reparto } : {}),
      },
    });
    return nueva;
  });
}

/**
 * Una devolución de cliente solo se admite por error de dispensación (specs/030, FR-014): la persona lo confirma y dice
 * qué dispensación era, o su fecha si es anterior a la app. No se devuelve más de lo que se entregó.
 */
async function exigirDevolucionCliente(
  tx: DbOrTx,
  m: typeof siwebMovimiento.$inferSelect,
  b: Extract<JustificarMovimientoBody, { tipo: 'MOTIVO' }>,
): Promise<{ dispensacionId: string | null; dispensadaEl: string | null }> {
  if (!b.errorDispensacion || Boolean(b.dispensacionId) === Boolean(b.dispensadaEl))
    throw new DomainError('DEVOLUCION_CLIENTE_SIN_DISPENSACION');
  if (b.dispensadaEl) {
    if (b.dispensadaEl > diaMadrid(m.createdAtSiweb))
      throw new DomainError('VALIDACION', 'La dispensación no puede ser posterior a la devolución');
    return { dispensacionId: null, dispensadaEl: b.dispensadaEl };
  }
  const id = b.dispensacionId!;
  // Dos devoluciones a la vez de una misma dispensación: la segunda espera y ve lo que queda.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
  const [d] = await dispensacionesDevolucion(tx, m.id, id);
  if (!d || d.unidades < m.quantity)
    throw new DomainError(
      'CONFLICTO',
      'Esa dispensación no es de este medicamento y lote, es posterior o ya no le quedan unidades por devolver',
    );
  return { dispensacionId: id, dispensadaEl: null };
}

/**
 * Dispensaciones que puede haber devuelto un cliente (specs/030, R5): del mismo medicamento, y del lote si consta,
 * hasta el día de la devolución; también las anuladas. Solo con unidades por devolver, sin contar este movimiento. Sin
 * datos del titular ni de la receta.
 */
export async function dispensacionesDevolucion(
  db: DbOrTx,
  movimientoId: number,
  soloId?: string,
): Promise<DispensacionDevolucion[]> {
  const [m] = await db.select().from(siwebMovimiento).where(eq(siwebMovimiento.id, movimientoId));
  if (!m) throw new DomainError('NO_ENCONTRADO', 'Movimiento de Siweb360 no encontrado');
  if (!m.cn || m.quantity <= 0) return [];
  // Una fracción es parte de una caja: se devuelve como mucho 1.
  const entregadas = sql`case when ${dispensacion.unidadesForma} is null then ${dispensacion.unidades} else 1 end`;
  const devueltas = sql`coalesce((select sum(sm.quantity) from movimiento_justificacion j
    join siweb_movimiento sm on sm.id = j.movimiento_id
    where j.dispensacion_id = ${dispensacion.id} and j.tipo = 'MOTIVO' and j.movimiento_id <> ${m.id}
      and not exists (select 1 from movimiento_justificacion s where s.sustituye_a = j.id)), 0)`;
  const quedan = sql<number>`(${entregadas} - ${devueltas})::int`;
  return db
    .select({
      id: dispensacion.id,
      fecha: diaRegistro,
      lote: dispensacion.lote,
      unidades: quedan,
      anulada: sql<boolean>`not ${dispensacionVigente}`,
    })
    .from(dispensacion)
    .where(
      and(
        soloId ? eq(dispensacion.id, soloId) : undefined,
        isNull(dispensacion.anulaDispensacionId),
        eq(cn6(dispensacion.cn), m.cn.trim().slice(0, 6)),
        m.batchNumber?.trim()
          ? sql`lower(trim(${dispensacion.lote})) = ${claveLote(m.batchNumber)}`
          : undefined,
        sql`${diaRegistro} <= ${diaMadrid(m.createdAtSiweb)}`,
        sql`${quedan} > 0`,
      ),
    )
    .orderBy(desc(diaRegistro));
}

/**
 * Reparte las unidades de un movimiento entre las líneas de retirada elegidas: una sola línea admite una parte de lo
 * que le falta; varias tienen que sumar justo el movimiento.
 */
async function repartoRetiradas(
  tx: DbOrTx,
  m: typeof siwebMovimiento.$inferSelect,
  ids: string[],
): Promise<{ id: string; unidades: number }[]> {
  // Dos movimientos a la vez sobre una misma línea: el segundo espera y ve lo que queda. En orden, sin interbloqueos.
  for (const id of [...ids].sort())
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
  const ofrecidas = new Map(
    (await candidatosVinculo(tx, m.id))
      .filter((c) => c.tipo === 'VINCULO_RETIRADA')
      .map((c) => [c.id, c.unidades]),
  );
  const unidades = Math.abs(m.quantity);
  const lineas = ids.map((id) => ({ id, unidades: ofrecidas.get(id) ?? 0 }));
  if (lineas.some((l) => l.unidades === 0))
    throw new DomainError(
      'CONFLICTO',
      'Solo se puede vincular a retiradas del mismo medicamento con unidades pendientes',
    );
  if (lineas.length === 1 && lineas[0]!.unidades >= unidades) return [{ id: lineas[0]!.id, unidades }];
  if (lineas.reduce((s, l) => s + l.unidades, 0) !== unidades)
    throw new DomainError(
      'CONFLICTO',
      'Las unidades de las retiradas elegidas no coinciden con las del movimiento',
    );
  return lineas;
}

/** Registro de la app al que se puede vincular a mano un movimiento (T052). Sin datos personales. */
export interface CandidatoVinculo {
  tipo: 'VINCULO_RECEPCION' | 'VINCULO_DISPENSACION' | 'VINCULO_RETIRADA' | 'VINCULO_SALIDA_IMPORTADA';
  id: string;
  fecha: string | Date;
  nombre: string;
  lote: string | null;
  /** En una retirada o una salida importada, las que faltan por vincular. Nulo si lo importado no son envases. */
  unidades: number | null;
  /** Con `unidades` nulo, la cantidad tal como venía en el fichero; nulo si venía vacía. */
  unidadesTexto?: string | null;
}

/**
 * Candidatas para vincular a mano un movimiento (specs/011, FR-009b): mismo código nacional y mismo día (Madrid)
 * que el movimiento. Entradas → líneas de recepciones finalizadas; salidas → dispensaciones vigentes, por
 * su día de entrega, y salidas importadas con unidades por vincular (specs/035). De cualquier
 * día (specs/018): salidas → líneas de retirada con unidades por dar de baja; entradas → líneas de retiradas anuladas
 * antes, con unidades que salieron y no han vuelto.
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
          lineaVigente,
          sql`coalesce(${recepcion.fechaRecepcion}, ${recepcion.fechaCompra}) = ${dia}`,
          sql`${recepcion.estado} not in ('ABIERTA', 'DESCARTADA')`,
        ),
      )
      .orderBy(recepcionLinea.numero);
    return [
      ...filas.map(({ l, r }) => ({
        tipo: 'VINCULO_RECEPCION' as const,
        id: l.id,
        fecha: r.fechaRecepcion ?? r.fechaCompra,
        nombre: l.nombreFarmaco,
        lote: l.lote,
        unidades: l.unidades,
      })),
      ...(ENTRADAS_AJENAS.has(m.reason) ? [] : await retiradasConUnidades(db, m.cn, m.createdAtSiweb)),
    ];
  }
  const filas = await db
    .select()
    .from(dispensacion)
    .where(
      and(
        eq(cn6(dispensacion.cn), m.cn.trim().slice(0, 6)),
        sql`${diaRegistro} = ${dia}`,
        dispensacionVigente,
      ),
    )
    .orderBy(dispensacion.fechaVenta);
  return [
    ...filas.map((x) => ({
      tipo: 'VINCULO_DISPENSACION' as const,
      id: x.id,
      fecha: x.fechaOriginal ?? x.fechaVenta,
      nombre: x.nombreFarmaco,
      lote: x.lote,
      unidades: x.unidades,
    })),
    ...(await salidasImportadasConUnidades(db, m, m.cn, dia)),
    // Una venta del TPV nunca es la salida de una retirada.
    ...(m.reason === 'sale_shipment' ? [] : await retiradasConUnidades(db, m.cn, null)),
  ];
}

/**
 * Salidas importadas del mismo medicamento y día a las que les quedan unidades para el movimiento, sin contar las suyas
 * (specs/035). Si la cantidad no son envases, admiten un solo movimiento. Sin datos del propietario ni de la receta.
 */
async function salidasImportadasConUnidades(
  db: DbOrTx,
  m: typeof siwebMovimiento.$inferSelect,
  cn: string,
  dia: string,
): Promise<CandidatoVinculo[]> {
  const vinculadas = sql`coalesce((select sum(abs(sm.quantity)) from movimiento_justificacion j
    join siweb_movimiento sm on sm.id = j.movimiento_id
    where j.salida_importada_id = ${salidaImportada.id} and j.movimiento_id <> ${m.id}
      and not exists (select 1 from movimiento_justificacion s where s.sustituye_a = j.id)), 0)`;
  const quedan = sql<number | null>`(${envasesImportados} - ${vinculadas})::int`;
  const filas = await db
    .select({
      id: salidaImportada.id,
      fecha: salidaImportada.fecha,
      nombre: salidaImportada.nombreFarmaco,
      lote: salidaImportada.lote,
      unidades: quedan,
      unidadesTexto: salidaImportada.unidadesTexto,
    })
    .from(salidaImportada)
    .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
    .where(
      and(
        isNull(importacion.anuladaAt),
        eq(cn6(salidaImportada.cn), cn.trim().slice(0, 6)),
        eq(salidaImportada.fecha, dia),
        sql`case when ${envasesImportados} is null then ${vinculadas} = 0 else ${quedan} >= ${-m.quantity} end`,
      ),
    )
    .orderBy(salidaImportada.fila);
  return filas.map(({ unidadesTexto, ...f }) => ({
    tipo: 'VINCULO_SALIDA_IMPORTADA' as const,
    ...f,
    ...(f.unidades === null ? { unidadesTexto } : {}),
  }));
}

/**
 * Líneas de retirada con unidades por vincular. Para una salida (`entrada` null): las vigentes cuya salida no dio la
 * app. Para una entrada de ese instante: las anuladas antes, por las unidades que salieron y aún no han vuelto.
 */
async function retiradasConUnidades(
  db: DbOrTx,
  cn: string,
  entrada: Date | null,
): Promise<CandidatoVinculo[]> {
  const filas = await db
    .select({ l: retiradaLinea, r: retirada, envio: outbox.status })
    .from(retiradaLinea)
    .innerJoin(retirada, eq(retirada.id, retiradaLinea.retiradaId))
    .leftJoin(retiradaAnulacion, eq(retiradaAnulacion.retiradaId, retirada.id))
    .leftJoin(outbox, and(eq(outbox.operation, OPERACION_RETIRADA), eq(outbox.entidadId, retiradaLinea.id)))
    .where(
      and(
        eq(retiradaLinea.cn, cn),
        isNull(retirada.importacionId),
        entrada ? lte(retiradaAnulacion.at, entrada) : isNull(retiradaAnulacion.id),
      ),
    )
    .orderBy(retirada.confirmadaAt, retiradaLinea.numero);
  const ids = filas.map((f) => f.l.id);
  const salidas = await unidadesVinculadas(db, ids);
  const entradas = entrada ? await unidadesVinculadas(db, ids, 'entrada') : null;
  return filas.flatMap(({ l, r, envio }) => {
    const faltan = entradas
      ? (salidas.get(l.id)?.vinculadas ?? 0) - (entradas.get(l.id)?.vinculadas ?? 0)
      : salidaSinApp(envio)
        ? (salidas.get(l.id)?.faltan ?? l.unidades)
        : 0;
    return faltan > 0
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
