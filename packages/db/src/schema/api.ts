import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdOnly, pk, timestamps } from './common';

/** Acceso de agentes y servicios a la API y rastro de quién lee datos del titular (specs/028, ADR-22). */

/** Programa dado de alta. No se borra: la baja es `activo = false`. */
export const clienteApi = pgTable(
  'cliente_api',
  {
    /** `azp` del acceso de Entra. Nunca se versiona ni aparece en registros técnicos. */
    appId: uuid().primaryKey(),
    /** Lo que consta en la auditoría; no cambia tras el alta. */
    clave: text().notNull(),
    nombre: text().notNull(),
    tipo: text().$type<'agente' | 'servicio'>().notNull(),
    /** Puesto o equipo, no el nombre de una persona. */
    responsable: text().notNull(),
    finalidad: text().notNull(),
    /** `{área}:{leer|escribir}`; `escribir` no incluye `leer`. */
    permisos: text().array().notNull().default([]),
    limiteMinuto: integer().notNull().default(120),
    activo: boolean().notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex().on(t.clave)],
);

/** Cada petición de un programa y cada lectura de datos del titular por una persona. De solo inserción; 1 año. */
export const accesoApi = pgTable(
  'acceso_api',
  {
    id: pk(),
    at: timestamp({ withTimezone: true }).notNull(),
    origen: text().$type<'persona' | 'agente' | 'servicio'>().notNull(),
    /** `clave` del cliente, o `desconocido` si no está de alta; nulo en personas. */
    cliente: text(),
    persona: text(),
    /** `operationId` del contrato. */
    operacion: text().notNull(),
    /** Registro leído o cambiado; nunca lo que se buscó. */
    entidadId: text(),
    estado: integer().notNull(),
    datosTitular: boolean().notNull(),
  },
  (t) => [index().on(t.cliente, t.at), index().on(t.entidadId), index().on(t.at)],
);

/** Respuesta guardada de una escritura, para repetirla sin actuar dos veces. Se borra a los 30 días. */
export const idempotenciaApi = pgTable(
  'idempotencia_api',
  {
    cliente: text().notNull(),
    /** Vacía en servicios. */
    persona: text().notNull().default(''),
    clave: text().notNull(),
    huella: text().notNull(),
    /** Nulo: en curso. */
    estado: integer(),
    /** Ya sin datos personales. */
    respuesta: jsonb(),
    ...createdOnly,
  },
  (t) => [primaryKey({ columns: [t.cliente, t.persona, t.clave] })],
);
