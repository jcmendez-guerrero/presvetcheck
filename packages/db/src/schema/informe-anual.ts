import { bigint, boolean, date, integer, jsonb, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { pk, timestamps } from './common';

/** Datos que imprime el informe anual (specs/030). Una sola fila; el NIF puede ser un DNI: nunca a logs ni auditoría. */
export const establecimiento = pgTable('establecimiento', {
  id: integer().primaryKey().default(1),
  nombre: text().notNull(),
  nif: text().notNull(),
  direccion: text().notNull(),
  poblacion: text().notNull(),
  actualizadoPor: text().notNull(),
  ...timestamps,
});

/** Preparación del informe de un año: admite cambios hasta que se da por definitivo. */
export const informeAnualPreparacion = pgTable('informe_anual_preparacion', {
  anio: integer().primaryKey(),
  /** sin_lista | leyendo | completa | error */
  listaEstado: text().notNull().default('sin_lista'),
  listaIniciadaAt: timestamp({ withTimezone: true }),
  listaAt: timestamp({ withTimezone: true }),
  /** Productos ilimitados sin relacionar que se dejaron fuera de la lista. */
  listaOmitidos: integer().notNull().default(0),
  /** Nulo = el valor propuesto; con valor, el motivo es obligatorio. */
  iniciales: integer(),
  inicialesMotivo: text(),
  explicacion: text(),
  /** Diferencia que explica: si cambia, hay que revisar la explicación. */
  explicacionDiferencia: integer(),
  terminadaAt: timestamp({ withTimezone: true }),
  terminadaPor: text(),
  ...timestamps,
});

/** Confirmación de las existencias de un lote. Reglas en specs/030-annual-stock-report/data-model.md. */
export const informeAnualLinea = pgTable(
  'informe_anual_linea',
  {
    id: pk(),
    anio: integer()
      .notNull()
      .references(() => informeAnualPreparacion.anio),
    clave: text().notNull(),
    /** siweb | registro | manual */
    origen: text().notNull(),
    variantId: bigint({ mode: 'number' }),
    cn: text(),
    nombre: text().notNull(),
    loteSiweb: text(),
    caducidadSiweb: date(),
    unidadesSiweb: integer(),
    /** SIN_RELACIONAR | SIN_LOTE | SIN_CADUCIDAD | ILIMITADO | NEGATIVO */
    aviso: text(),
    saldoRegistro: integer(),
    saldoIncompleto: boolean().notNull().default(false),
    ajusteLista: integer().notNull().default(0),
    lote: text(),
    caducidad: date(),
    unidades: integer(),
    noEsMedicamento: boolean().notNull().default(false),
    ajuste: integer(),
    unidadesCierre: integer(),
    referenciaConfirmada: integer(),
    motivo: text(),
    nota: text(),
    confirmadaPor: text(),
    confirmadaAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [unique().on(t.anio, t.clave)],
);

/** Versiones definitivas: copia completa, de solo inserción (trigger, migración 0032, ADR-23). */
export const informeAnual = pgTable(
  'informe_anual',
  {
    id: pk(),
    anio: integer().notNull(),
    version: integer().notNull(),
    motivoCorreccion: text(),
    criterios: integer().notNull(),
    existencias: integer().notNull(),
    datos: jsonb().notNull(),
    creadoPor: text().notNull(),
    creadoAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [unique().on(t.anio, t.version)],
);
