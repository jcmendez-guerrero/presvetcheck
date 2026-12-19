import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { findUp, loadRules } from '@mmx/shared/node';
import { createDb, runMigrations, type DbHandle } from '../src/client';
import { movimientoJustificacion, siwebMovimiento } from '../src/schema';
import { seed } from '../src/seed';
import { estadosLineasRetirada, lineasRetiradaPendientes } from '../src/retiradas';

/** Integración contra PostgreSQL 16 real (Testcontainers). `pnpm test:int`. */
let container: StartedPostgreSqlContainer;
let h: DbHandle;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  h = await createDb(container.getConnectionUri(), { max: 2 });
  await runMigrations(h);
});
afterAll(async () => {
  await h?.close();
  await container?.stop();
});

describe('PostgreSQL 16', () => {
  it('aplica migraciones con pg_trgm, unaccent y pgcrypto', async () => {
    const res = await h.db.execute(sql`select extname from pg_extension order by extname`);
    const names = (res as unknown as Array<{ extname: string }>).map((r) => r.extname);
    expect(names).toEqual(expect.arrayContaining(['pg_trgm', 'unaccent', 'pgcrypto']));
  });

  it('el rol mmx_app no tiene UPDATE ni DELETE en las tablas de registro', async () => {
    const res = await h.db.execute(sql`
      select
        has_table_privilege('mmx_app', 'dispensacion', 'UPDATE') as upd,
        has_table_privilege('mmx_app', 'dispensacion', 'DELETE') as del,
        has_table_privilege('mmx_app', 'dispensacion', 'INSERT') as ins,
        has_table_privilege('mmx_app', 'audit_event', 'UPDATE') as aupd
    `);
    expect((res as unknown as Array<Record<string, boolean>>)[0]).toEqual({
      upd: false,
      del: false,
      ins: true,
      aupd: false,
    });
  });

  it('siembra todos los diccionarios del Nomenclátor', async () => {
    const fixtures = findUp('fixtures/nomenclator', process.cwd())!;
    const { maestras } = await seed(h.db, { fixturesDir: resolve(fixtures), rules: loadRules(), demo: true });
    // Los recuentos dependen de la versión del Nomenclátor descargada de CIMAVet.
    expect(maestras['DICCIONARIO_ESPECIES_DESTINO.xml']?.leidos).toBeGreaterThan(100);
    expect(maestras['DICCIONARIO_PRINCIPIOS_ACTIVOS.xml']?.leidos).toBeGreaterThan(1000);
  });

  it('retención: mmx_app no puede borrar salidas; la función de purga solo elimina las de más de 5 años', async () => {
    const ins = (
      creado: string,
    ) => sql`insert into dispensacion (id, canal, con_receta, cn, nombre_farmaco, lote, unidades, metodo_captura, empleado, fecha_venta, created_at)
      values (gen_random_uuid(), 'presencial', false, '570016', 'X', 'L', 1, 'manual', 'e', ${creado}::timestamptz, ${creado}::timestamptz) returning id`;
    const filas = (r: unknown) => r as Array<{ id: string }>;
    const viejo = filas(await h.db.execute(ins('2019-01-01T00:00:00Z')))[0]!.id;
    const nuevo = filas(await h.db.execute(ins(new Date().toISOString())))[0]!.id;
    await expect(
      h.db.transaction(async (tx) => {
        await tx.execute(sql`set local role mmx_app`);
        await tx.execute(sql`set local mmx.purga_retencion = 'on'`);
        await tx.execute(sql`delete from dispensacion where id = ${viejo}`);
      }),
    ).rejects.toThrow();
    const r = await h.db.transaction(async (tx) => {
      await tx.execute(sql`set local role mmx_app`);
      // Aunque pida "ahora" como límite, la función nunca baja de 5 años.
      return tx.execute(sql`select mmx_purgar_registros(now()) as r`);
    });
    expect((r as unknown as Array<{ r: { dispensaciones: number } }>)[0]!.r.dispensaciones).toBe(1);
    const quedan = filas(
      await h.db.execute(sql`select id from dispensacion where id in (${viejo}, ${nuevo})`),
    ).map((x) => x.id);
    expect(quedan).toEqual([nuevo]);
  });

  it('0026: en una línea finalizada no cambian el IVA ni su origen; el enlace con Siweb360, sí', async () => {
    const filas = (r: unknown) => r as Array<{ id: string }>;
    const rec = filas(
      await h.db.execute(sql`insert into recepcion (id, distribuidor_id, fecha_compra, empleado)
        select gen_random_uuid(), id, '2026-10-14', 'e' from distribuidor limit 1 returning id`),
    )[0]!.id;
    const l = filas(
      await h.db
        .execute(sql`insert into recepcion_linea (id, recepcion_id, numero, tipo, nombre_farmaco, unidades, origen_datos, iva_pct, iva_origen, empleado)
        values (gen_random_uuid(), ${rec}, 1, 'producto', 'X', 1, 'manual', 21, 'defecto', 'e') returning id`),
    )[0]!.id;
    await h.db.execute(sql`update recepcion set estado = 'FINALIZADA' where id = ${rec}`);
    await expect(
      h.db.execute(sql`update recepcion_linea set iva_origen = 'manual' where id = ${l}`),
    ).rejects.toThrow();
    await expect(
      h.db.execute(sql`update recepcion_linea set iva_revisar = true where id = ${l}`),
    ).rejects.toThrow();
    await h.db.execute(
      sql`update recepcion_linea set siweb_variant_id = 1, siweb_sku = 'S', estado = 'ENCOLADA' where id = ${l}`,
    );
  });

  it('retiradas (specs/018): solo inserción y una sola anulación por retirada', async () => {
    const filas = (r: unknown) => r as Array<{ id: string }>;
    const ret = filas(
      await h.db
        .execute(sql`insert into retirada (id, anio, secuencia, numero, fecha, creada_por, confirmada_at)
        values (gen_random_uuid(), 2026, 9001, 'RET-2026-9001', '2026-12-17', 'u', now()) returning id`),
    )[0]!.id;
    const lin = filas(
      await h.db
        .execute(sql`insert into retirada_linea (id, retirada_id, numero, cn, nombre, lote, caducidad, unidades,
          motivo, origen_datos, actualizar_stock)
        values (gen_random_uuid(), ${ret}, 1, '570016', 'X', 'L1', '2026-11-30', 2, 'CADUCADO', 'manual', false)
        returning id`),
    )[0]!.id;
    await expect(h.db.execute(sql`update retirada set nota = 'x' where id = ${ret}`)).rejects.toThrow();
    await expect(h.db.execute(sql`delete from retirada where id = ${ret}`)).rejects.toThrow();
    await expect(
      h.db.execute(sql`update retirada_linea set unidades = 3 where id = ${lin}`),
    ).rejects.toThrow();
    await expect(h.db.execute(sql`delete from retirada_linea where id = ${lin}`)).rejects.toThrow();
    const anular = () =>
      h.db.execute(sql`insert into retirada_anulacion (id, retirada_id, motivo, actor, at)
        values (gen_random_uuid(), ${ret}, 'Error de registro', 'u', now())`);
    await anular();
    await expect(anular()).rejects.toThrow();
    await expect(
      h.db.execute(sql`delete from retirada_anulacion where retirada_id = ${ret}`),
    ).rejects.toThrow();
    // Mismo año y secuencia: rechazado.
    await expect(
      h.db.execute(sql`insert into retirada (id, anio, secuencia, numero, fecha, creada_por, confirmada_at)
        values (gen_random_uuid(), 2026, 9001, 'RET-2026-9001b', '2026-12-17', 'u', now())`),
    ).rejects.toThrow();
    const priv = await h.db.execute(sql`
      select has_table_privilege('mmx_app', 'retirada_linea', 'UPDATE') as upd,
      has_table_privilege('mmx_app', 'retirada_linea', 'INSERT') as ins`);
    expect((priv as unknown as Array<Record<string, boolean>>)[0]).toEqual({ upd: false, ins: true });
  });

  it('retiradas: consultas de pendientes con fechas como parámetro (postgres-js)', async () => {
    const filas = (r: unknown) => r as Array<{ id: string }>;
    const ret = filas(
      await h.db
        .execute(sql`insert into retirada (id, anio, secuencia, numero, fecha, creada_por, confirmada_at)
        values (gen_random_uuid(), 2026, 9100, 'RET-2026-9100', '2026-12-01', 'u', '2026-12-01T10:00:00Z') returning id`),
    )[0]!.id;
    const lin = filas(
      await h.db
        .execute(sql`insert into retirada_linea (id, retirada_id, numero, cn, nombre, lote, caducidad, unidades,
          motivo, origen_datos, actualizar_stock)
        values (gen_random_uuid(), ${ret}, 1, '570016', 'X', 'PG-1', '2026-11-30', 1, 'CADUCADO', 'manual', false)
        returning id`),
    )[0]!.id;
    const lotes = async (ahora: string) =>
      (await lineasRetiradaPendientes(h.db, new Date(ahora), 7))
        .filter((l) => l.lineaId === lin)
        .map((l) => l.lote);
    expect(await lotes('2026-12-03T10:00:00Z')).toEqual([]);
    expect(await lotes('2026-12-17T10:00:00Z')).toEqual(['PG-1']);
    const est = await estadosLineasRetirada(
      h.db,
      [{ id: lin, confirmadaAt: new Date('2026-12-01T10:00:00Z'), importada: false }],
      new Date('2026-12-17T10:00:00Z'),
      7,
    );
    expect(est.get(lin)).toBe('pendiente');
    // Una salida que sigue en cola pasado el plazo (p. ej. prueba de salida caducada) también es pendiente.
    await h.db
      .execute(sql`insert into outbox (id, operation, payload, idempotency_key, entidad, entidad_id, status)
      values (gen_random_uuid(), 'stock_adjustment_withdrawal', '{}'::jsonb, ${'MMX-RET-' + ret + '-L1'}, 'retirada_linea', ${lin}, 'pending')`);
    const enCola = (await lineasRetiradaPendientes(h.db, new Date('2026-12-17T10:00:00Z'), 7)).filter(
      (l) => l.lineaId === lin,
    );
    expect(enCola.map((l) => [l.lote, l.envioEnCola])).toEqual([['PG-1', expect.any(String)]]);
    await h.db.execute(sql`update outbox set status = 'sent' where entidad_id = ${lin}`);
    expect(await lotes('2026-12-17T10:00:00Z')).toEqual([]);
    // Cerrada a mano: se sigue recordando hasta que su salida conste en Siweb360.
    await h.db.execute(sql`update outbox set status = 'resolved_manually' where entidad_id = ${lin}`);
    const estado = async (ahora: string) =>
      (
        await estadosLineasRetirada(
          h.db,
          [{ id: lin, confirmadaAt: new Date('2026-12-01T10:00:00Z'), importada: false }],
          new Date(ahora),
          7,
        )
      ).get(lin);
    const [cerrada] = (await lineasRetiradaPendientes(h.db, new Date('2026-12-17T10:00:00Z'), 7)).filter(
      (l) => l.lineaId === lin,
    );
    expect(cerrada).toMatchObject({ envioEnCola: null, cerradaAMano: true });
    expect(await estado('2026-12-03T10:00:00Z')).toBe('en_plazo');
    expect(await estado('2026-12-17T10:00:00Z')).toBe('pendiente');
    await h.db.insert(siwebMovimiento).values({
      id: 95001,
      variantId: 1,
      cn: '570016',
      warehouseId: 21,
      quantity: -1,
      reason: 'expiry',
      createdAtSiweb: new Date('2026-12-16T10:00:00Z'),
      leidoAt: new Date('2026-12-16T20:00:00Z'),
    });
    await h.db.insert(movimientoJustificacion).values({
      movimientoId: 95001,
      tipo: 'AUTO_RETIRADA',
      retiradaLineaId: lin,
      actor: 'sales-reconciliation',
      at: new Date('2026-12-16T20:00:00Z'),
    });
    expect(await lotes('2026-12-17T10:00:00Z')).toEqual([]);
    expect(await estado('2026-12-17T10:00:00Z')).toBe('vinculada');
  });
});
