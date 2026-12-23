import { boolean, date, index, integer, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { pk } from './common';
import { distribuidor } from './config';
import { importacion } from './importacion';

/**
 * Retiradas de medicamentos con albarán (specs/018). Las tres tablas son de solo inserción (trigger, migración 0024):
 * una retirada no se edita; se anula con una fila en `retirada_anulacion`.
 */
export const retirada = pgTable(
  'retirada',
  {
    id: pk(),
    /** Año (Europe/Madrid) de `confirmada_at`; con `secuencia` da el número sin huecos. */
    anio: integer().notNull(),
    secuencia: integer().notNull(),
    /** RET-AAAA-NNNN */
    numero: text().notNull().unique(),
    /** Fecha de la retirada: hoy al confirmar, la del fichero si es importada. */
    fecha: date().notNull(),
    nota: text(),
    importacionId: uuid().references(() => importacion.id),
    creadaPor: text().notNull(),
    confirmadaAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [unique().on(t.anio, t.secuencia), index().on(t.fecha), index().on(t.importacionId)],
);

export const retiradaLinea = pgTable(
  'retirada_linea',
  {
    id: pk(),
    retiradaId: uuid()
      .notNull()
      .references(() => retirada.id),
    numero: integer().notNull(),
    cn: text().notNull(),
    nregistro: text(),
    /** Nombre de la presentación en CIMAVet, copiado al confirmar. */
    nombre: text().notNull(),
    lote: text().notNull(),
    caducidad: date().notNull(),
    unidades: integer().notNull(),
    /** MOTIVOS_RETIRADA */
    motivo: text().notNull(),
    referenciaAlerta: text(),
    nota: text(),
    distribuidorId: uuid().references(() => distribuidor.id),
    /** Proveedor de una entrada importada sin distribuidor; null con distribuidor null = «Desconocido». */
    proveedorTexto: text(),
    /** entradas | manual */
    origenDatos: text().notNull(),
    actualizarStock: boolean().notNull(),
    /** Lo devolvió un cliente y su devolución ya consta: no cuenta otra vez en el informe anual (specs/030). */
    devueltoPorCliente: boolean().notNull().default(false),
    /** STOCK_INSUFICIENTE | STOCK_NO_CONSULTADO */
    avisoStock: text(),
    stockLeido: integer(),
  },
  (t) => [unique().on(t.retiradaId, t.numero), index().on(t.cn, t.lote)],
);

export const retiradaAnulacion = pgTable('retirada_anulacion', {
  id: pk(),
  retiradaId: uuid()
    .notNull()
    .unique()
    .references(() => retirada.id),
  motivo: text().notNull(),
  actor: text().notNull(),
  at: timestamp({ withTimezone: true }).notNull(),
  importacionId: uuid(),
});
