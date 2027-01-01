import { bigint, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { pk } from './common';

/**
 * Especie asignada por la veterinaria responsable a un texto que CIMAVet no reconoce (specs/037). Solo inserción: vale
 * la última fila de cada texto; `especieId` nulo retira la asignación.
 */
export const especieConciliacion = pgTable(
  'especie_conciliacion',
  {
    id: pk(),
    seq: bigint({ mode: 'number' }).generatedAlwaysAsIdentity().notNull(),
    textoNorm: text().notNull(),
    especieId: integer(),
    creadoPor: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.textoNorm, t.seq)],
);
