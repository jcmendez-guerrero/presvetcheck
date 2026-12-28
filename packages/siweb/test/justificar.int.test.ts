import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import {
  createDb,
  importacion,
  movimientoJustificacion,
  runMigrations,
  salidaImportada,
  siwebMovimiento,
  type DbHandle,
} from '@mmx/db';
import { justificarMovimiento } from '../src/conciliacion-movimientos';

/**
 * Integración contra PostgreSQL 16 real, con el rol de la app y varias conexiones: PGlite solo tiene una y no puede
 * cruzar dos transacciones (specs/029, FR-004). `pnpm test:int`.
 */
const IDS = Array.from({ length: 20 }, (_, i) => i + 1);
const AHORA = new Date('2026-11-04T20:00:00Z');
let container: StartedPostgreSqlContainer;
let app: DbHandle;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  const duenyo = await createDb(container.getConnectionUri(), { max: 1 });
  await runMigrations(duenyo);
  await duenyo.db.insert(siwebMovimiento).values(
    IDS.map((id) => ({
      id,
      variantId: 9001,
      cn: '570016',
      quantity: -1,
      reason: 'damage',
      createdAtSiweb: AHORA,
      leidoAt: AHORA,
    })),
  );
  // Las conexiones nuevas entran ya con el rol de la app.
  await duenyo.db.execute(sql.raw(`alter role "${container.getUsername()}" set role = 'mmx_app'`));
  await duenyo.close();
  app = await createDb(container.getConnectionUri(), { max: 8 });
});
afterAll(async () => {
  await app?.close();
  await container?.stop();
});

describe('justificar con los permisos de producción (specs/029)', () => {
  it('la app no puede modificar ni borrar movimientos ni justificaciones', async () => {
    const r = await app.db.execute(sql`
      select current_user::text as rol, bool_or(has_table_privilege(t, p)) as puede
      from unnest(array['siweb_movimiento', 'movimiento_justificacion']) t, unnest(array['UPDATE', 'DELETE']) p`);
    expect((r as unknown as unknown[])[0]).toEqual({ rol: 'mmx_app', puede: false });
  });

  it('dos personas a la vez sobre el mismo movimiento: una sola justificación vigente y se conservan las dos', async () => {
    await Promise.all(
      IDS.flatMap((id) =>
        ['ana', 'luis'].map((actor) =>
          justificarMovimiento(
            app.db,
            id,
            { tipo: 'MOTIVO', motivo: 'ROTURA', nota: 'Caja rota' },
            actor,
            AHORA,
          ),
        ),
      ),
    );
    const todas = await app.db.select().from(movimientoJustificacion);
    expect(todas).toHaveLength(IDS.length * 2);
    // La primera no sustituye a ninguna; la segunda, a la primera.
    expect(
      todas
        .filter((j) => !j.sustituyeA)
        .map((j) => j.movimientoId)
        .sort((a, b) => a - b),
    ).toEqual(IDS);
  });

  it('dos movimientos a la vez sobre una salida importada de 1 unidad: solo uno se vincula (specs/035)', async () => {
    const [imp] = await app.db
      .insert(importacion)
      .values({ tipo: 'salidas', fichero: 'x.csv', sha256: 'x', filas: 10, creadaPor: 'x' })
      .returning();
    const pares = Array.from({ length: 10 }, (_, i) => ({ cn: String(990000 + i), a: 100 + i, b: 200 + i }));
    const salidas = await app.db
      .insert(salidaImportada)
      .values(
        pares.map(({ cn }, i) => ({
          importacionId: imp!.id,
          fila: i,
          fecha: '2026-11-04',
          plantilla: 'A',
          nombreFarmaco: 'X',
          cn,
          unidades: 1,
        })),
      )
      .returning();
    await app.db.insert(siwebMovimiento).values(
      pares.flatMap(({ cn, a, b }) =>
        [a, b].map((id) => ({
          id,
          variantId: 1,
          cn,
          quantity: -1,
          reason: 'sale_shipment',
          createdAtSiweb: AHORA,
          leidoAt: AHORA,
        })),
      ),
    );
    const r = await Promise.allSettled(
      pares.flatMap(({ cn, a, b }) =>
        [a, b].map((id) =>
          justificarMovimiento(
            app.db,
            id,
            {
              tipo: 'VINCULO_SALIDA_IMPORTADA',
              salidaImportadaId: salidas.find((x) => x.cn === cn)!.id,
              nota: 'Venta importada',
            },
            'ana',
            AHORA,
          ),
        ),
      ),
    );
    pares.forEach((_, i) => {
      const par = [r[2 * i]!, r[2 * i + 1]!];
      expect(par.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
      expect(par.find((x) => x.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICTO' } });
    });
  });
});
