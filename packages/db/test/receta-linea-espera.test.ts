import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createTestDb } from '../src/testing';
import type { DbHandle } from '../src/client';
import { receta, recetaLinea } from '../src/schema';

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
}, 60_000);
afterAll(async () => {
  await h.close();
});

const migrar = async () => {
  const texto = readFileSync(resolve(__dirname, '../migrations/0029_receta_linea_espera.sql'), 'utf8');
  for (const s of texto.split('--> statement-breakpoint')) await h.db.execute(sql.raw(s));
};
const linea = async (
  origen: 'escaneo' | 'manual',
  estado: typeof recetaLinea.$inferSelect.estado,
  decision: typeof recetaLinea.$inferSelect.decision,
) => {
  const [r] = await h.db
    .insert(receta)
    .values({ tipo: 'papel', origen, motivoAlta: 'Prueba', custodiaPapel: 'Archivo', creadaPor: 'x' })
    .returning();
  const [l] = await h.db
    .insert(recetaLinea)
    .values({ recetaId: r!.id, orden: 1, estado, decision, updatedAt: new Date('2026-01-02T03:04:05Z') })
    .returning();
  return l!.id;
};
const espera = async (id: string) =>
  (await h.db.select().from(recetaLinea).where(eq(recetaLinea.id, id)))[0]!.esperaDesde?.toISOString() ??
  null;

it('la migración 0029 recupera solo las líneas que esperaban y se puede repetir', async () => {
  const pedir = await linea('escaneo', 'PENDIENTE', 'PEDIR');
  const otras = [
    await linea('manual', 'PENDIENTE', 'PEDIR'),
    await linea('escaneo', 'DISPENSADA', 'PEDIR'),
    await linea('escaneo', 'PENDIENTE', 'DISPENSAR'),
  ];
  await migrar();
  expect(await espera(pedir)).toBe('2026-01-02T03:04:05.000Z');
  for (const id of otras) expect(await espera(id)).toBeNull();
  await h.db.update(recetaLinea).set({ textoMedicamento: 'x' }).where(eq(recetaLinea.id, pedir));
  await migrar();
  expect(await espera(pedir)).toBe('2026-01-02T03:04:05.000Z');
});
