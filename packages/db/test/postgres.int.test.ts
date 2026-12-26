import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { findUp, loadRules } from '@mmx/shared/node';
import { MIGRATIONS_DIR, createDb, runMigrations, type DbHandle } from '../src/client';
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

  it('API (specs/028): el rastro de acceso es de solo inserción y solo se purga pasado 1 año', async () => {
    const como = <T>(f: (tx: Parameters<Parameters<typeof h.db.transaction>[0]>[0]) => Promise<T>) =>
      h.db.transaction(async (tx) => {
        await tx.execute(sql`set local role mmx_app`);
        return f(tx);
      });
    const anotar = (at: string) =>
      como(async (tx) => {
        const [r] = (await tx.execute(sql`insert into acceso_api
          (id, at, origen, persona, operacion, estado, datos_titular)
          values (gen_random_uuid(), ${at}::timestamptz, 'persona', 'p', 'getX', 200, true)
          returning id`)) as unknown as Array<{ id: string }>;
        return r!.id;
      });
    const viejo = await anotar('2020-01-01T00:00:00Z');
    const reciente = await anotar(new Date().toISOString());

    await expect(como((tx) => tx.execute(sql`update acceso_api set persona = 'otra'`))).rejects.toThrow();
    await expect(como((tx) => tx.execute(sql`truncate acceso_api`))).rejects.toThrow();
    await expect(como((tx) => tx.execute(sql`delete from acceso_api where id = ${viejo}`))).rejects.toThrow();
    await expect(h.db.execute(sql`update acceso_api set persona = 'otra'`)).rejects.toThrow();
    const purgar = (id: string) =>
      como(async (tx) => {
        await tx.execute(sql`set local mmx.purga_retencion = 'on'`);
        await tx.execute(sql`delete from acceso_api where id = ${id}`);
      });
    await expect(purgar(reciente)).rejects.toThrow();
    await purgar(viejo);
    const quedan = (await h.db.execute(sql`select id from acceso_api`)) as unknown as Array<{ id: string }>;
    expect(quedan.map((x) => x.id)).toEqual([reciente]);
  });

  it('API (specs/028): un cliente no se borra, y no se admite uno mal dado de alta', async () => {
    const alta = (clave: string, tipo: string, limite: number) =>
      h.db.execute(sql`insert into cliente_api
        (app_id, clave, nombre, tipo, responsable, finalidad, limite_minuto)
        values (gen_random_uuid(), ${clave}, 'N', ${tipo}, 'Equipo', 'Para probar el alta', ${limite})`);
    await alta('informes', 'servicio', 120);
    await expect(alta('informes', 'servicio', 120)).rejects.toThrow();
    await expect(alta('Con Espacios', 'servicio', 120)).rejects.toThrow();
    await expect(alta('desconocido', 'servicio', 120)).rejects.toThrow();
    await expect(alta('otro', 'persona', 120)).rejects.toThrow();
    await expect(alta('otro', 'agente', 0)).rejects.toThrow();
    const [p] = (await h.db.execute(sql`select
      has_table_privilege('mmx_app', 'cliente_api', 'DELETE') as borrar,
      has_table_privilege('mmx_app', 'cliente_api', 'UPDATE') as cambiar,
      has_table_privilege('mmx_app', 'idempotencia_api', 'DELETE') as liberar`)) as unknown as Array<
      Record<string, boolean>
    >;
    expect(p).toEqual({ borrar: false, cambiar: true, liberar: true });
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

  it('retención de retiradas: mmx_app solo las purga con la función, y nunca con menos de 5 años', async () => {
    const VIEJO = '2019-03-01T10:00:00Z';
    const AHORA = new Date().toISOString();
    const anioActual = Number(
      new Intl.DateTimeFormat('en', { timeZone: 'Europe/Madrid', year: 'numeric' }).format(),
    );
    const retirar = async (secuencia: number, o: { fecha?: string; anio?: number } = {}) => {
      const anio = o.anio ?? 2019;
      const [r] = (await h.db.execute(sql`
        with r as (
          insert into retirada (id, anio, secuencia, numero, fecha, creada_por, confirmada_at)
          values (gen_random_uuid(), ${anio}, ${secuencia}, ${`P-${anio}-${secuencia}`},
            ${o.fecha ?? '2019-03-01'}, 'u', ${VIEJO}::timestamptz) returning id)
        insert into retirada_linea (id, retirada_id, numero, cn, nombre, lote, caducidad, unidades, motivo,
          origen_datos, actualizar_stock)
        select gen_random_uuid(), id, 1, '570016', 'X', 'L', '2019-01-31', 1, 'CADUCADO', 'manual', false from r
        returning id, retirada_id`)) as unknown as Array<{ id: string; retirada_id: string }>;
      return { id: r!.retirada_id, linea: r!.id };
    };
    const mover = (id: number, creado: string) =>
      h.db
        .execute(sql`insert into siweb_movimiento (id, variant_id, cn, quantity, reason, created_at_siweb, leido_at)
        values (${id}, 1, '570016', -1, 'expiry', ${creado}::timestamptz, ${creado}::timestamptz)`);
    const vincular = async (mov: number, linea: string, o: { at?: string; principal?: string } = {}) =>
      (
        (await h.db.execute(sql`insert into movimiento_justificacion
          (id, movimiento_id, tipo, retirada_linea_id, principal_id, actor, at)
          values (gen_random_uuid(), ${mov}, 'AUTO_RETIRADA', ${linea}, ${o.principal ?? null}, 'u',
            ${o.at ?? VIEJO}::timestamptz) returning id`)) as unknown as Array<{ id: string }>
      )[0]!.id;

    // Se purgan: una sola y dos que comparten un movimiento, con su justificación sustituida.
    const sola = await retirar(1);
    const grupoA = await retirar(2);
    const grupoB = await retirar(3);
    await mover(81001, VIEJO);
    const principal = await vincular(81001, grupoA.linea);
    await vincular(81001, grupoB.linea, { principal });
    await h.db
      .execute(sql`insert into movimiento_justificacion (id, movimiento_id, tipo, motivo, nota, sustituye_a, actor, at)
      values (gen_random_uuid(), 81001, 'MOTIVO', 'CADUCADO', 'corregido', ${principal}, 'u', ${VIEJO}::timestamptz)`);
    // Se conservan: reciente, anulada hace poco, con el año de numeración abierto y con algo reciente vinculado.
    const reciente = await retirar(4, { fecha: AHORA.slice(0, 10) });
    const anulada = await retirar(5);
    await h.db.execute(sql`insert into retirada_anulacion (id, retirada_id, motivo, actor, at)
      values (gen_random_uuid(), ${anulada.id}, 'x', 'u', ${AHORA}::timestamptz)`);
    const anioAbierto = await retirar(6, { anio: anioActual });
    const justReciente = await retirar(7);
    await mover(81002, VIEJO);
    await vincular(81002, justReciente.linea, { at: AHORA });
    // Cadena: la antigua comparte un movimiento antiguo con una retirada que se conserva.
    const encadenada = await retirar(8);
    await mover(81003, VIEJO);
    const p3 = await vincular(81003, encadenada.linea);
    await vincular(81003, reciente.linea, { principal: p3 });
    // Con su salida en la cola, dudosa o fallida (se puede reenviar): sin la retirada, nada explicaría ese envío.
    const enCola = await retirar(9);
    const dudosa = await retirar(10);
    const fallida = await retirar(11);
    for (const [linea, estado] of [
      [enCola.linea, 'pending'],
      [dudosa.linea, 'needs_reconciliation'],
      [fallida.linea, 'failed'],
      // Salida terminada: ya no se puede enviar y se purgan.
      [(await retirar(12)).linea, 'sent'],
      [(await retirar(13)).linea, 'resolved_manually'],
      [(await retirar(14)).linea, 'superseded'],
    ])
      await h.db
        .execute(sql`insert into outbox (id, operation, payload, idempotency_key, entidad, entidad_id, status)
        values (gen_random_uuid(), 'stock_adjustment_withdrawal', '{}'::jsonb, ${`P-${linea}`}, 'retirada_linea', ${linea}, ${estado})`);
    // Un movimiento antiguo sin retirada no es cosa de esta purga.
    await mover(81004, VIEJO);

    const comoApp = <T>(q: ReturnType<typeof sql>) =>
      h.db.transaction(async (tx) => {
        await tx.execute(sql`set local role mmx_app`);
        await tx.execute(sql`set local mmx.purga_retencion = 'on'`);
        return (await tx.execute(q)) as unknown as T;
      });
    await expect(comoApp(sql`delete from retirada_linea where id = ${sola.linea}`)).rejects.toThrow();
    // Ni el dueño de las tablas, con la marca de purga, borra algo reciente.
    for (const q of [
      sql`delete from retirada_linea where id = ${reciente.linea}`,
      sql`delete from retirada_anulacion where retirada_id = ${anulada.id}`,
      sql`delete from movimiento_justificacion where movimiento_id = 81002`,
    ])
      await expect(
        h.db.transaction(async (tx) => {
          await tx.execute(sql`set local mmx.purga_retencion = 'on'`);
          await tx.execute(q);
        }),
      ).rejects.toMatchObject({ cause: { code: '23001' } });

    const [res] = await comoApp<Array<{ r: Record<string, unknown> }>>(
      sql`select mmx_purgar_retiradas(now()) as r`,
    );
    expect(res!.r).toMatchObject({ retiradas: 6, movimientos: 1 });
    const quedan = (await h.db.execute(
      sql`select id from retirada where numero like 'P-%' order by secuencia`,
    )) as unknown as Array<{ id: string }>;
    expect(quedan.map((x) => x.id)).toEqual(
      [reciente, anulada, anioAbierto, justReciente, encadenada, enCola, dudosa, fallida].map((x) => x.id),
    );
    const movs = (await h.db.execute(
      sql`select id::int as id from siweb_movimiento where id between 81001 and 81004 order by id`,
    )) as unknown as Array<{ id: number }>;
    expect(movs.map((x) => x.id)).toEqual([81002, 81003, 81004]);
  });

  it('informe anual (specs/030): las versiones son de solo inserción y la preparación se puede editar', async () => {
    const comoApp = (q: SQL) =>
      h.db.transaction(async (tx) => {
        await tx.execute(sql`set local role mmx_app`);
        return tx.execute(q);
      });
    const version = (v: number, motivo: string | null) =>
      sql`insert into informe_anual (id, anio, version, motivo_correccion, criterios, existencias, datos, creado_por, creado_at)
        values (gen_random_uuid(), 2025, ${v}::int, ${motivo}::text, 1, 10, '{}'::jsonb, 'e', now())`;
    await comoApp(version(1, null));
    // Una corrección exige motivo y no puede repetir versión.
    await expect(comoApp(version(2, null))).rejects.toThrow();
    await expect(comoApp(version(1, null))).rejects.toThrow();
    for (const q of [
      sql`update informe_anual set existencias = 11 where anio = 2025`,
      sql`delete from informe_anual where anio = 2025`,
      sql`truncate informe_anual`,
    ]) {
      await expect(comoApp(q)).rejects.toThrow();
      await expect(h.db.execute(q)).rejects.toThrow();
    }
    await comoApp(sql`insert into informe_anual_preparacion (anio) values (2025)`);
    await comoApp(sql`update informe_anual_preparacion set explicacion = 'x' where anio = 2025`);
    await comoApp(sql`insert into informe_anual_linea (id, anio, clave, origen, nombre)
      values (gen_random_uuid(), 2025, 'k', 'manual', 'X')`);
    await comoApp(sql`update informe_anual_linea set nota = 'x' where anio = 2025`);
    await comoApp(sql`delete from informe_anual_linea where anio = 2025`);
    const datos = sql`insert into establecimiento (nombre, nif, direccion, poblacion, actualizado_por)
      values ('Tienda inventada', 'X0000000T', 'Calle Falsa 1', 'Ninguna', 'e')`;
    await comoApp(datos);
    await comoApp(sql`update establecimiento set poblacion = 'Otra'`);
    await expect(comoApp(datos)).rejects.toThrow();
  });

  it('retención del informe anual: 5 años desde el fin de su año, con su preparación y sus líneas', async () => {
    // El último año que acabó hace 5 o más, sea cual sea el día en que se ejecute la prueba.
    const [r] = (await h.db.execute(
      sql`select extract(year from now() at time zone 'Europe/Madrid')::int - 6 as anio`,
    )) as unknown as Array<{ anio: number }>;
    const viejo = r!.anio;
    for (const anio of [viejo, viejo + 1]) {
      await h.db
        .execute(sql`insert into informe_anual (id, anio, version, criterios, existencias, datos, creado_por, creado_at)
        values (gen_random_uuid(), ${anio}::int, 1, 1, 0, '{}'::jsonb, 'e', now())`);
      await h.db.execute(sql`insert into informe_anual_preparacion (anio) values (${anio}::int)`);
      await h.db.execute(sql`insert into informe_anual_linea (id, anio, clave, origen, nombre)
        values (gen_random_uuid(), ${anio}::int, 'k', 'manual', 'X')`);
    }
    const purgar = (limite: SQL) =>
      h.db.transaction(async (tx) => {
        await tx.execute(sql`set local role mmx_app`);
        const [x] = (await tx.execute(
          sql`select mmx_purgar_informes_anuales(${limite}) as r`,
        )) as unknown as Array<{ r: { informes: number; versiones: number } }>;
        return x!.r;
      });
    const finDe = sql`make_date(${viejo + 1}::int, 1, 1)::timestamp at time zone 'Europe/Madrid'`;
    const quedan = async () =>
      (
        (await h.db
          .execute(sql`select i.anio, (select count(*)::int from informe_anual_linea l where l.anio = i.anio) as lineas,
          (select count(*)::int from informe_anual_preparacion p where p.anio = i.anio) as preparaciones
          from informe_anual i where anio in (${viejo}::int, ${viejo + 1}::int) order by anio`)) as unknown as Array<object>
      ).map((x) => ({ ...x }));
    // Hasta el último instante del 31 de diciembre se conserva; desde el 1 de enero se borra.
    expect(await purgar(finDe)).toMatchObject({ informes: 0, versiones: 0 });
    expect(await quedan()).toHaveLength(2);
    expect(await purgar(sql`${finDe} + interval '1 second'`)).toMatchObject({ informes: 1, versiones: 1 });
    // Aunque se pida todo, el año siguiente no ha cumplido 5 años.
    expect(await purgar(sql`now() + interval '50 years'`)).toMatchObject({ informes: 0 });
    expect(await quedan()).toEqual([{ anio: viejo + 1, lineas: 1, preparaciones: 1 }]);
    // Ni el dueño de las tablas, con la marca de purga, borra algo reciente.
    await expect(
      h.db.transaction(async (tx) => {
        await tx.execute(sql`set local mmx.purga_retencion = 'on'`);
        await tx.execute(sql`delete from informe_anual where anio = ${viejo + 1}`);
      }),
    ).rejects.toThrow();
  });

  it('migrar al informe anual conserva las retiradas y justificaciones que ya había', async () => {
    await h.db.execute(sql`create database previa`);
    const uri = new URL(container.getConnectionUri());
    uri.pathname = '/previa';
    const previa = await createDb(uri.toString(), { max: 1 });
    try {
      const { entries } = JSON.parse(readFileSync(resolve(MIGRATIONS_DIR, 'meta/_journal.json'), 'utf8')) as {
        entries: Array<{ tag: string }>;
      };
      const migrar = async (tags: string[]) => {
        for (const tag of tags)
          for (const q of readFileSync(resolve(MIGRATIONS_DIR, `${tag}.sql`), 'utf8').split(
            '--> statement-breakpoint',
          ))
            await previa.db.execute(sql.raw(q));
      };
      const tags = entries.map((e) => e.tag);
      const i = tags.findIndex((t) => t.endsWith('_informe_anual'));
      expect(i).toBeGreaterThan(0);
      await migrar(tags.slice(0, i));
      await previa.db.execute(sql`with r as (
          insert into retirada (id, anio, secuencia, numero, fecha, creada_por, confirmada_at)
          values (gen_random_uuid(), 2026, 1, 'RET-2026-0001', '2026-03-01', 'e', now()) returning id)
        insert into retirada_linea (id, retirada_id, numero, cn, nombre, lote, caducidad, unidades, motivo, origen_datos,
          actualizar_stock) select gen_random_uuid(), r.id, 1, '570016', 'X', 'L1', '2027-01-31', 2, 'CADUCADO', 'manual',
          false from r`);
      await previa.db
        .execute(sql`insert into siweb_movimiento (id, variant_id, cn, quantity, reason, created_at_siweb, leido_at)
        values (1, 1, '570016', 1, 'return', now(), now())`);
      await previa.db
        .execute(sql`insert into movimiento_justificacion (id, movimiento_id, tipo, motivo, nota, actor, at)
        values (gen_random_uuid(), 1, 'MOTIVO', 'DEVOLUCION_CLIENTE', 'nota inventada', 'e', now())`);
      await migrar(tags.slice(i));
      const [l] = (await previa.db.execute(
        sql`select unidades, motivo, devuelto_por_cliente from retirada_linea`,
      )) as unknown as Array<Record<string, unknown>>;
      expect({ ...l }).toEqual({ unidades: 2, motivo: 'CADUCADO', devuelto_por_cliente: false });
      const [j] = (await previa.db.execute(
        sql`select motivo, nota, dispensacion_id, dispensada_el from movimiento_justificacion`,
      )) as unknown as Array<Record<string, unknown>>;
      expect({ ...j }).toEqual({
        motivo: 'DEVOLUCION_CLIENTE',
        nota: 'nota inventada',
        dispensacion_id: null,
        dispensada_el: null,
      });
    } finally {
      await previa.close();
    }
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

  it('0028: se aplica sobre fichas antiguas y sus índices no dejan duplicar', async () => {
    const filas = (r: unknown) => r as Array<{ id: string }>;
    // Mismo número y colegio escritos de otra forma: la clave queda nula y la migración no falla.
    const vet = filas(
      await h.db.execute(sql`insert into veterinario (id, nombre, num_colegiado, colegio)
        values (gen_random_uuid(), 'Ana Prueba', '28/9001', 'Madrid'),
          (gen_random_uuid(), 'Ana Prueba', '28/9001', 'MADRID ') returning id`),
    )[0]!.id;
    const migracion = readFileSync(resolve(MIGRATIONS_DIR, '0028_contactos_veterinarios.sql'), 'utf8').split(
      '--> statement-breakpoint',
    );
    for (const s of migracion) await h.db.execute(sql.raw(s));
    const [ficha] = (await h.db.execute(
      sql`select clave, siweb_estado from veterinario where id = ${vet}`,
    )) as unknown as unknown[];
    expect(ficha).toEqual({ clave: null, siweb_estado: 'sin_registrar' });

    const cli = filas(
      await h.db.execute(
        sql`insert into clinica (id, nombre, nombre_clave) values (gen_random_uuid(), 'A', 'a') returning id`,
      ),
    )[0]!.id;
    const relacion = (hasta: string | null) =>
      h.db
        .execute(sql`insert into veterinario_clinica (id, veterinario_id, clinica_id, desde, hasta, origen, creada_por)
        values (gen_random_uuid(), ${vet}, ${cli}, '2026-01-01', ${hasta}, 'receta', 'u')`);
    await relacion('2026-02-01');
    await relacion(null);
    await expect(relacion(null)).rejects.toThrow();

    const diferencia = (estado: string, clave = 'b') =>
      h.db.execute(sql`insert into contacto_diferencia
        (id, entidad, entidad_id, campo, valor_nuevo, valor_clave, origen, estado)
        values (gen_random_uuid(), 'veterinario', ${vet}, 'clinica', 'B', ${clave}, 'receta', ${estado})`);
    await diferencia('resuelta');
    await diferencia('abierta');
    await diferencia('abierta', 'c');
    await expect(diferencia('abierta')).rejects.toThrow();

    const conciliacion = (estado: string) =>
      h.db.execute(sql`insert into contacto_conciliacion (id, origen, iniciada_por, inicio, estado)
        values (gen_random_uuid(), 'manual', 'u', now(), ${estado})`);
    await conciliacion('completa');
    await conciliacion('en_curso');
    await expect(conciliacion('en_curso')).rejects.toThrow();

    // La aplicación puede leerlas y escribirlas por los permisos predeterminados de la 0010.
    const priv = await h.db.execute(sql`select bool_and(has_table_privilege('mmx_app', t, p)) as ok
      from unnest(array['clinica', 'veterinario_clinica', 'contacto_diferencia', 'contacto_conciliacion']) t,
        unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p`);
    expect((priv as unknown as { ok: boolean }[])[0]!.ok).toBe(true);
  });

  it('0033: conserva las salidas y `dispensacion` sigue sin admitir cambios, tampoco en `fraccion`', async () => {
    const [d] = (await h.db
      .execute(sql`insert into dispensacion (id, canal, con_receta, cn, nombre_farmaco, lote,
        unidades, metodo_captura, empleado, fecha_venta)
      values (gen_random_uuid(), 'presencial', false, '570016', 'X', 'L-0031', 1, 'manual', 'e', now())
      returning id`)) as unknown as { id: string }[];
    const migracion = readFileSync(resolve(MIGRATIONS_DIR, '0033_fracciones.sql'), 'utf8').split(
      '--> statement-breakpoint',
    );
    for (const s of migracion) await h.db.execute(sql.raw(s));
    const filas = await h.db.execute(
      sql`select lote, unidades, fraccion from dispensacion where id = ${d!.id}`,
    );
    expect([...(filas as unknown as unknown[])]).toEqual([{ lote: 'L-0031', unidades: 1, fraccion: null }]);

    const comoApp = (orden: ReturnType<typeof sql>) =>
      h.db.transaction(async (tx) => {
        await tx.execute(sql`set local role mmx_app`);
        await tx.execute(orden);
      });
    await expect(comoApp(sql`update dispensacion set fraccion = '{}' where id = ${d!.id}`)).rejects.toThrow();
    await expect(comoApp(sql`delete from dispensacion where id = ${d!.id}`)).rejects.toThrow();

    const priv = await h.db.execute(sql`select
      has_column_privilege('mmx_app', 'dispensacion', 'fraccion', 'UPDATE') as upd,
      (select bool_and(has_table_privilege('mmx_app', 'siweb_variante_formato', p))
        from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p) as formato`);
    expect((priv as unknown as unknown[])[0]).toEqual({ upd: false, formato: true });
  });
});
