import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { CodigoEstadoRecepcion } from '@mmx/shared';
import { createdOnly, pk, timestamps } from './common';
import { distribuidor } from './config';

/** Entradas / recepción de mercancía (SPEC §4.9, §6). */

export const recepcion = pgTable(
  'recepcion',
  {
    id: pk(),
    distribuidorId: uuid()
      .notNull()
      .references(() => distribuidor.id),
    albaran: text(),
    fechaCompra: date().notNull(),
    /** Fecha en que llega la mercancía (puede ser posterior a la de compra del albarán o factura). */
    fechaRecepcion: date(),
    /** Propuesta leída del albarán o la factura (Document Intelligence) y ruta del documento en Blob. */
    lecturaDocumento: jsonb(),
    documentoPath: text(),
    /** recargo_equivalencia (farmacia, por defecto) | nacional (solo IVA). */
    regimen: text().$type<'recargo_equivalencia' | 'nacional'>().notNull().default('recargo_equivalencia'),
    estado: text().$type<CodigoEstadoRecepcion>().notNull().default('ABIERTA'),
    /** Recepción abierta descartada (no se borra: queda con quién, cuándo y por qué). */
    descartadaAt: timestamp({ withTimezone: true }),
    descartadaPor: text(),
    motivoDescarte: text(),
    empleado: text().notNull(),
    finalizadaAt: timestamp({ withTimezone: true }),
    syncEstado: text(),
    /** Finalizada enviando el coste del proveedor (specs/016); las anteriores o «sin precios», no. */
    costeProveedor: boolean().notNull().default(false),
    /** Finalizada enviando también los «otros productos» (specs/019); los de recepciones anteriores no se envían nunca. */
    productosSiweb: boolean().notNull().default(false),
    /** La incrementa cada cambio (specs/028, R11). */
    version: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index().on(t.estado)],
);

/** Línea de entrada — append-only tras finalizar la recepción (trigger). */
export const recepcionLinea = pgTable(
  'recepcion_linea',
  {
    id: pk(),
    recepcionId: uuid()
      .notNull()
      .references(() => recepcion.id),
    numero: integer().notNull(),
    tipo: text().$type<'medicamento' | 'producto'>().notNull().default('medicamento'),
    cn: text(),
    nregistro: text(),
    nombreFarmaco: text().notNull(),
    principioActivoTxt: text(),
    formaTxt: text(),
    lote: text(),
    caducidad: date(),
    unidades: integer().notNull(),
    seriales: text().array(),
    gtin: text(),
    /** Precio unitario antes del descuento y descuento en % (el neto es el resultado; sin IVA ni RE). */
    precioBruto: numeric({ precision: 14, scale: 4 }),
    descuentoPct: numeric({ precision: 6, scale: 3 }),
    precioNetoCompra: numeric({ precision: 14, scale: 4 }),
    ivaPct: numeric({ precision: 5, scale: 2 }),
    /** De dónde sale el IVA de un «otro producto»: documento | siweb | defecto | manual (specs/019). */
    ivaOrigen: text(),
    /** IVA del documento que no es un tipo configurado: hay que elegir uno válido. */
    ivaRevisar: boolean().notNull().default(false),
    rePct: numeric({ precision: 5, scale: 2 }),
    precioCoste: numeric({ precision: 14, scale: 4 }),
    origenDatos: text().notNull(), // cimavet | manual
    siwebVariantId: integer(),
    /** SKU de un «otro producto» al enlazarlo (los medicamentos lo leen de `siweb_variant_map`). */
    siwebSku: text(),
    /** Al finalizar, dar entrada de stock en Siweb360 (si la escritura está activada). */
    actualizarStock: boolean().notNull().default(true),
    /** Este precio pasa a ser el coste de la variante en Siweb360 y el de referencia en la app (el coste del proveedor se envía siempre; specs/016). */
    actualizarPrecio: boolean().notNull().default(true),
    /** OK | ENCOLADA | SINCRONIZADA | ERROR | PENDIENTE_ALTA_SIWEB | SIN_ACTUALIZAR_STOCK | ANULADA (con su `recepcion_ajuste`). */
    estado: text().notNull().default('OK'),
    empleado: text().notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex().on(t.recepcionId, t.numero), index().on(t.cn)],
);

/** Contramovimiento de entrada (correcciones tras finalizar). Append-only. */
export const recepcionAjuste = pgTable('recepcion_ajuste', {
  id: pk(),
  recepcionLineaId: uuid()
    .notNull()
    .references(() => recepcionLinea.id),
  unidades: integer().notNull(),
  motivo: text().notNull(),
  empleado: text().notNull(),
  ...createdOnly,
});

/**
 * Albarán o factura de proveedor leído con Document Intelligence antes de crear la recepción (o dentro de ella):
 * el fichero (contenedor `albaranes`), lo leído y la recepción a la que pertenece. Sirve para conservar la foto y
 * los datos leídos, y para avisar si el mismo fichero ya se registró.
 */
export const albaranDocumento = pgTable(
  'albaran_documento',
  {
    id: pk(),
    sha256: text().notNull(),
    /** Ruta dentro del contenedor `albaranes`. */
    documentoPath: text().notNull(),
    mime: text().notNull(),
    /** Todas las páginas del albarán, en orden. Nulo en las filas antiguas: una sola página (`documentoPath`). */
    paginas: jsonb().$type<{ path: string; mime: string }[] | null>(),
    lectura: jsonb().notNull(),
    recepcionId: uuid().references(() => recepcion.id),
    creadoPor: text().notNull(),
    ...createdOnly,
  },
  (t) => [index().on(t.sha256), index().on(t.recepcionId)],
);
