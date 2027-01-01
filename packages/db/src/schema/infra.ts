import {
  bigint,
  bigserial,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { pk, timestamps } from './common';

/** Outbox de escrituras en Siweb360 (SPEC §5.2.5). */
export const outbox = pgTable(
  'outbox',
  {
    id: pk(),
    operation: text().notNull(), // stock_adjustment_entry
    payload: jsonb().notNull(),
    /** `MMX-{entidad}-{id}-{n}`; viaja en `notes` del ajuste. */
    idempotencyKey: text().notNull(),
    status: text().notNull().default('pending'), // pending | sent | failed | needs_reconciliation | needs_supplier | resolved_manually | superseded (specs/016)
    attempts: integer().notNull().default(0),
    /** Comprobaciones contra el historial de Siweb360 de un envío dudoso (specs/011). */
    verificaciones: integer().notNull().default(0),
    lastError: text(),
    response: jsonb(),
    entidad: text(),
    entidadId: uuid(),
    nextAttemptAt: timestamp({ withTimezone: true }),
    lockedAt: timestamp({ withTimezone: true }),
    sentAt: timestamp({ withTimezone: true }),
    resolvedBy: text(),
    resolvedAt: timestamp({ withTimezone: true }),
    resolution: text(),
    ...timestamps,
  },
  (t) => [uniqueIndex().on(t.idempotencyKey), index().on(t.status)],
);

/**
 * Copia de lectura del historial de movimientos de Siweb360 (specs/011). Solo inserción: un movimiento leído
 * dos veces no se duplica (`id` es el de Siweb360).
 */
export const siwebMovimiento = pgTable(
  'siweb_movimiento',
  {
    id: bigint({ mode: 'number' }).primaryKey(),
    variantId: bigint({ mode: 'number' }).notNull(),
    /** CN del mapeo al leerlo; null → no es un medicamento mapeado y no se concilia. */
    cn: text(),
    warehouseId: bigint({ mode: 'number' }),
    quantity: integer().notNull(),
    reason: text().notNull(),
    referenceType: text(),
    referenceId: text(),
    referenceNumber: text(),
    batchNumber: text(),
    expiryDate: date(),
    notes: text(),
    createdAtSiweb: timestamp({ withTimezone: true }).notNull(),
    leidoAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.createdAtSiweb), index().on(t.cn)],
);

/**
 * Vínculo o justificación de un movimiento de Siweb360 (specs/011). Solo inserción: una corrección es una fila
 * nueva con `sustituyeA`. La vigente es la que nadie sustituye.
 */
export const movimientoJustificacion = pgTable(
  'movimiento_justificacion',
  {
    id: pk(),
    movimientoId: bigint({ mode: 'number' })
      .notNull()
      .references(() => siwebMovimiento.id),
    /** AUTO_RECEPCION | AUTO_VENTA | AUTO_RETIRADA | VINCULO_RECEPCION | VINCULO_DISPENSACION | VINCULO_SALIDA_IMPORTADA | MOTIVO */
    tipo: text().notNull(),
    recepcionLineaId: uuid(),
    dispensacionId: uuid(),
    /** Línea de retirada vinculada (AUTO_RETIRADA, specs/018). FK en la migración 0024. */
    retiradaLineaId: uuid(),
    /** Unidades del movimiento que corresponden a esa línea; null = todas. */
    retiradaUnidades: integer(),
    /** Un movimiento que cubre varias líneas de retirada: fila principal del grupo; sustituirla sustituye a todas. */
    principalId: uuid(),
    /** Salida importada vinculada (specs/035). Si su importación se anula, el vínculo deja de contar. */
    salidaImportadaId: uuid(),
    motivo: text(),
    nota: text(),
    /** Devolución de cliente de una entrega anterior a la app: su fecha (specs/030). Si no, `dispensacionId`. */
    dispensadaEl: date(),
    sustituyeA: uuid(),
    actor: text().notNull(),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.movimientoId)],
);

/** Auditoría append-only con cadena de hashes (SPEC §9.4). */
export const auditEvent = pgTable(
  'audit_event',
  {
    id: pk(),
    seq: bigserial({ mode: 'number' }).notNull().unique(),
    at: timestamp({ withTimezone: true }).notNull(),
    actor: text().notNull(),
    accion: text().notNull(),
    entidad: text().notNull(),
    entidadId: text(),
    antes: jsonb(),
    despues: jsonb(),
    ip: text(),
    userAgent: text(),
    hashPrev: text().notNull(),
    hash: text().notNull(),
  },
  (t) => [index().on(t.entidad, t.entidadId)],
);

export const reportRun = pgTable('report_run', {
  id: pk(),
  tipo: text().notNull(),
  periodo: text().notNull(),
  blobPath: text(),
  formato: text(),
  generadoAt: timestamp({ withTimezone: true }).notNull(),
  enviadoA: text().array(),
  error: text(),
});

/** Discrepancias (conciliación ticket↔dispensación, outbox): las resuelve el empleado con una nota. */
export const discrepancia = pgTable(
  'discrepancia',
  {
    id: pk(),
    tipo: text().notNull(),
    origen: text().notNull(), // sales-reconciliation | outbox
    fecha: timestamp({ withTimezone: true }).notNull(),
    datos: jsonb().notNull(),
    estado: text().$type<'abierta' | 'resuelta'>().notNull().default('abierta'),
    resueltaPor: text(),
    resueltaAt: timestamp({ withTimezone: true }),
    notaResolucion: text(),
    ...timestamps,
  },
  (t) => [index().on(t.estado)],
);

/**
 * Emparejamiento de un móvil con el puesto del PC (foto de la receta y lectura de códigos desde el móvil).
 * El móvil se identifica con un token de un solo uso por sesión (solo se guarda su hash) que el PC muestra en
 * un código QR; actúa siempre en nombre de la persona que abrió la sesión en el PC.
 */
export const sesionMovil = pgTable('sesion_movil', {
  id: pk(),
  tokenHash: text().notNull().unique(),
  usuarioId: text().notNull(),
  usuarioNombre: text().notNull(),
  roles: text().array().notNull(),
  expiraAt: timestamp({ withTimezone: true }).notNull(),
  cerradaAt: timestamp({ withTimezone: true }),
  movilVistoAt: timestamp({ withTimezone: true }),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Lo que el móvil envía al PC: `receta` (id de la receta creada) o `codigo` (lectura del envase). */
export const sesionMovilEvento = pgTable(
  'sesion_movil_evento',
  {
    seq: bigserial({ mode: 'number' }).primaryKey(),
    sesionId: uuid()
      .notNull()
      .references(() => sesionMovil.id),
    tipo: text().notNull(),
    datos: jsonb().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.sesionId, t.seq)],
);

/**
 * Conciliación de cada salida con su ticket del TPV (SPEC §5.2.4). La dispensación es de solo inserción, así
 * que el resultado va aparte: una fila por salida conciliada (una sola vez: `dispensacion_id` único).
 */
export const conciliacion = pgTable(
  'conciliacion',
  {
    id: pk(),
    dispensacionId: uuid().notNull().unique(),
    /** Movimiento de venta (línea de ticket) con el que se ha emparejado. */
    movimientoId: text().notNull(),
    ticket: text(),
    /** false si el ticket no trae lote (Siweb360): conciliada por código nacional y unidades. */
    loteVerificado: boolean().notNull(),
    /** registro (al completar el registro) | bajo-demanda | sales-reconciliation (job diario) | manual. */
    origen: text().notNull(),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.movimientoId)],
);

/** Tickets SIMULADOS del TPV para la demo («Simular cobro en TPV»). Imposibles en producción. */
export const ticketDemo = pgTable('ticket_demo', {
  id: pk(),
  numero: text().notNull(),
  cn: text().notNull(),
  unidades: integer().notNull(),
  fecha: timestamp({ withTimezone: true }).notNull(),
  creadoPor: text().notNull(),
});

/**
 * Asociación entre ticket del TPV y receta (specs/004-multi-rx-ticket-training-mode, D-11).
 * Un ticket puede asociarse a múltiples recetas; cada receta se asocia a lo sumo a un ticket.
 */
export const ticketReceta = pgTable(
  'ticket_receta',
  {
    id: pk(),
    ticketId: text().notNull(),
    ticketNumero: text().notNull(),
    recetaId: uuid().notNull().unique(),
    fechaVinculacion: timestamp({ withTimezone: true }).notNull(),
    usuarioId: text().notNull(),
    estado: text().notNull().default('vinculado'), // vinculado | confirmado
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.ticketId), index().on(t.ticketNumero), uniqueIndex().on(t.recetaId)],
);

/**
 * Evidencia de consulta de movimientos de stock para dispensaciones retrospectivas (D-14).
 */
export const evidenciaStockRetrospectiva = pgTable(
  'evidencia_stock_retrospectiva',
  {
    id: pk(),
    dispensacionId: uuid().notNull().unique(),
    cn: text().notNull(),
    variantId: integer(),
    fechaOriginal: date().notNull(),
    movimientosConsultados: jsonb().notNull(),
    unidadesRequeridas: integer().notNull(),
    unidadesEncontradas: integer().notNull(),
    resultado: text().notNull(), // OK | MOVIMIENTO_PARCIAL | SIN_MOVIMIENTO
    forzado: boolean().notNull().default(false),
    motivoForzado: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.dispensacionId), index().on(t.cn, t.fechaOriginal)],
);
