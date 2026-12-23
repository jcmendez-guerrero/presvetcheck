import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import {
  ColumnCipher,
  createDb,
  distribuidor,
  entradaImportada,
  enviosPorRevisar,
  importacion,
  movimientoJustificacion,
  OPERACION_CONTACTO,
  outbox,
  receta,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  runMigrations,
  salidaImportada,
  siwebMovimiento,
  veterinario,
  type DbHandle,
} from '@mmx/db';
import { RegistrosService } from '../src';

/**
 * Integración contra PostgreSQL 16 real (Testcontainers): `pnpm test:int`.
 * PGlite (el resto de tests) acepta `Date` donde postgres-js, el driver de Azure, no: este fichero es el que
 * detecta ese tipo de fallo en los filtros por fecha de los registros (specs/012).
 */
let container: StartedPostgreSqlContainer;
let h: DbHandle;
let reg: RegistrosService;

const OPCS = { incluirPropietario: false, dniCompleto: false };

/** Inserta una salida; `lote` identifica la fila en las aserciones. Devuelve su id. */
async function salida(o: {
  lote: string;
  venta: string;
  original?: string;
  anula?: string;
  nregistro?: string;
}): Promise<string> {
  const res = await h.db.execute(sql`
    insert into dispensacion (id, canal, con_receta, cn, nregistro, nombre_farmaco, lote, unidades,
      metodo_captura, empleado, fecha_venta, fecha_original, anula_dispensacion_id)
    values (gen_random_uuid(), 'presencial', false, '570016', ${o.nregistro ?? null}, 'X', ${o.lote}, 1,
      'manual', 'e', ${o.venta}::timestamptz, ${o.original ?? null}::date, ${o.anula ?? null}::uuid)
    returning id`);
  return (res as unknown as Array<{ id: string }>)[0]!.id;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  h = await createDb(container.getConnectionUri(), { max: 2 });
  await runMigrations(h);
  reg = new RegistrosService({ db: h.db, cipher: new ColumnCipher(randomBytes(32).toString('base64')) });

  // Salidas normales y de alta manual (fecha_original en el pasado).
  await salida({ lote: 'NORMAL', venta: '2026-11-05T10:00:00Z' });
  await salida({ lote: 'MANUAL', venta: '2026-11-06T10:00:00Z', original: '2026-10-20' });
  await salida({ lote: 'MANUAL-DESDE', venta: '2026-11-08T10:00:00Z', original: '2026-11-01' });
  await salida({ lote: 'MANUAL-HASTA', venta: '2026-11-08T10:00:00Z', original: '2026-11-10' });
  // Borde del periodo en hora de Madrid (CET, UTC+1 en noviembre).
  await salida({ lote: 'ULTIMA-HORA', venta: '2026-11-10T22:30:00Z' });
  await salida({ lote: 'DIA-SIGUIENTE', venta: '2026-11-10T23:30:00Z' });
  // Cambio a hora de invierno (domingo 25/10/2026): el día tiene 25 horas.
  await salida({ lote: 'CAMBIO-ANTES', venta: '2026-10-24T21:30:00Z' }); // 23:30 CEST del 24
  await salida({ lote: 'CAMBIO-DENTRO', venta: '2026-10-24T22:30:00Z' }); // 00:30 CEST del 25
  await salida({ lote: 'CAMBIO-DESPUES', venta: '2026-10-25T23:30:00Z' }); // 00:30 CET del 26

  // Psicótropo: salida, anulación otro día y salida de alta manual.
  await h.db
    .execute(sql`insert into cimavet_medicamento (nregistro, nombre, nombre_norm, psicotropo, source, fetched_at)
    values ('PSI1', 'PSICO', 'psico', true, 'test', now())`);
  const psi = await salida({ lote: 'PSI', venta: '2026-11-03T10:00:00Z', nregistro: 'PSI1' });
  await salida({ lote: 'PSI-ANULA', venta: '2026-11-12T10:00:00Z', nregistro: 'PSI1', anula: psi });
  await salida({
    lote: 'PSI-MANUAL',
    venta: '2026-11-04T10:00:00Z',
    original: '2026-10-20',
    nregistro: 'PSI1',
  });
  // Alta manual de psicótropo anulada otro día: la anulación cuenta el día en que se anula, no la fecha original.
  const psiManual = await salida({
    lote: 'PSI-MANUAL2',
    venta: '2026-11-07T10:00:00Z',
    original: '2026-10-21',
    nregistro: 'PSI1',
  });
  await salida({
    lote: 'PSI-MANUAL2-ANULA',
    venta: '2026-11-13T10:00:00Z',
    nregistro: 'PSI1',
    anula: psiManual,
  });

  // Mismo día (20/11): una salida normal antes y otra después de las 12:00 UTC con la de alta manual entre ambas.
  await salida({ lote: 'ORDEN-1-NORMAL', venta: '2026-11-20T08:00:00Z' });
  await salida({ lote: 'ORDEN-2-MANUAL', venta: '2026-11-25T10:00:00Z', original: '2026-11-20' });
  await salida({ lote: 'ORDEN-3-NORMAL', venta: '2026-11-20T15:00:00Z' });
});
afterAll(async () => {
  await h?.close();
  await container?.stop();
});

const lotes = (xs: Array<{ lote: string }>) => xs.map((x) => x.lote).sort();
// Las filas de psicótropo también son salidas: se descartan por prefijo para comparar solo las normales.
const sinPsi = (xs: string[]) => xs.filter((l) => !l.startsWith('PSI'));

describe('RegistrosService.salidas en PostgreSQL 16', () => {
  it.each([
    [
      'periodo de noviembre',
      '2026-11-01',
      '2026-11-10',
      ['MANUAL-DESDE', 'MANUAL-HASTA', 'NORMAL', 'ULTIMA-HORA'],
    ],
    ['la fecha original manda en el alta manual', '2026-10-20', '2026-10-20', ['MANUAL']],
    ['cambio de hora de invierno', '2026-10-25', '2026-10-25', ['CAMBIO-DENTRO']],
    ['periodo sin salidas', '2026-01-01', '2026-01-31', []],
  ])('%s', async (_n, desde, hasta, esperado) => {
    const res = await reg.salidas(desde, hasta, OPCS);
    expect(sinPsi(lotes(res))).toEqual([...esperado].sort());
  });

  it('el mismo día aparecen todas, ordenadas por fecha de registro (la de alta manual solo tiene día: va primero)', async () => {
    const res = await reg.salidas('2026-11-20', '2026-11-20', OPCS);
    expect(res.map((s) => s.lote)).toEqual(['ORDEN-2-MANUAL', 'ORDEN-1-NORMAL', 'ORDEN-3-NORMAL']);
  });
});

describe('datos del veterinario en las salidas (specs/027)', () => {
  const D = ['2019-05-01', '2019-05-31'] as const;
  beforeAll(async () => {
    const vet = {
      nombre: 'Vet Ficha',
      telefono: null,
      email: null,
      numColegiado: '28/0009',
      colegio: 'Madrid',
      clinica: 'Clínica Ficha',
      direccion: 'Calle Ficha 9',
    };
    const [v] = await h.db.insert(veterinario).values(vet).returning();
    const conReceta = async (lote: string, confirmacion: object | null) => {
      const [r] = await h.db
        .insert(receta)
        .values({ tipo: 'papel', veterinarioId: v!.id, creadaPor: 'e', confirmacion })
        .returning();
      await h.db.execute(sql`
        insert into dispensacion (id, receta_id, canal, con_receta, cn, nombre_farmaco, lote, unidades,
          metodo_captura, empleado, fecha_venta)
        values (gen_random_uuid(), ${r!.id}::uuid, 'presencial', true, '570016', 'X', ${lote}, 1, 'manual', 'e',
          '2019-05-10T10:00:00Z'::timestamptz)`);
    };
    await conReceta('VET-A', { veterinario: { ...vet, clinica: 'Clínica A', direccion: 'Calle A' } });
    await conReceta('VET-B', {
      veterinario: { ...vet, nombre: 'Vet B', clinica: 'Clínica B', direccion: null },
    });
    await conReceta('VET-SIN', null);
    await conReceta('VET-DEFICHA', { veterinario: { ...vet, deFicha: ['clinica', 'direccion'] } });
  });

  it.each([
    [
      'VET-A',
      {
        veterinario: 'Vet Ficha',
        numColegiado: '28/0009',
        clinica: 'Clínica A',
        direccionVeterinario: 'Calle A',
      },
    ],
    // Lo que no traía la receta sale vacío aunque la ficha lo tenga.
    ['VET-B', { veterinario: 'Vet B', clinica: 'Clínica B', direccionVeterinario: null }],
    // Sin confirmación guardada, la ficha es lo único que hay.
    [
      'VET-SIN',
      { veterinario: 'Vet Ficha', clinica: 'Clínica Ficha', direccionVeterinario: 'Calle Ficha 9' },
    ],
    // Lo rellenado desde la ficha no constaba en el documento.
    ['VET-DEFICHA', { numColegiado: '28/0009', clinica: null, direccionVeterinario: null }],
  ])('%s: cada salida muestra lo confirmado en su receta', async (lote, esperado) => {
    const s = (await reg.salidas(...D, OPCS)).find((x) => x.lote === lote);
    expect(s).toMatchObject(esperado);
  });
});

describe('RegistrosService.psicotropos en PostgreSQL 16', () => {
  const tipos = async (desde: string, hasta: string) =>
    (await reg.psicotropos(desde, hasta)).map((m) => `${m.tipo}:${m.lote}`).sort();

  it('la salida y la de alta manual cuentan en su fecha', async () => {
    expect(await tipos('2026-11-01', '2026-11-10')).toEqual(['SALIDA:PSI']);
    expect(await tipos('2026-10-20', '2026-10-20')).toEqual(['SALIDA:PSI-MANUAL']);
  });

  it('la anulación cuenta el día en que se anula', async () => {
    expect(await tipos('2026-11-12', '2026-11-12')).toEqual(['ANULACIÓN SALIDA:PSI-ANULA']);
  });

  it('la anulación de una alta manual cuenta el día en que se anula, no la fecha original', async () => {
    expect(await tipos('2026-11-13', '2026-11-13')).toEqual(['ANULACIÓN SALIDA:PSI-MANUAL2-ANULA']);
    expect(await tipos('2026-10-21', '2026-10-21')).toEqual(['SALIDA:PSI-MANUAL2']);
  });

  it('solo cuentan las entradas de recepciones finalizadas: ni las abiertas ni las descartadas', async () => {
    for (const estado of ['ABIERTA', 'DESCARTADA', 'FINALIZADA', 'SINCRONIZADA', 'ERROR_SINCRONIZACION']) {
      // La línea se inserta con la recepción abierta (trigger) y después se cambia el estado.
      await h.db.execute(sql`
        with d as (insert into distribuidor (id, nombre) values (gen_random_uuid(), ${`Dist ${estado}`}) returning id)
        insert into recepcion (id, distribuidor_id, albaran, fecha_compra, empleado)
        select gen_random_uuid(), id, ${estado}, '2026-12-01', 'e' from d`);
      await h.db.execute(sql`
        insert into recepcion_linea (id, recepcion_id, numero, cn, nregistro, nombre_farmaco, lote, unidades,
          origen_datos, empleado)
        select gen_random_uuid(), id, 1, '570016', 'PSI1', 'PSICO', ${estado}, 1, 'cimavet', 'e'
        from recepcion where albaran = ${estado}`);
      await h.db.execute(sql`update recepcion set estado = ${estado} where albaran = ${estado}`);
    }
    const esperado = ['ERROR_SINCRONIZACION', 'FINALIZADA', 'SINCRONIZADA'];
    expect(await tipos('2026-12-01', '2026-12-01')).toEqual(esperado.map((e) => `ENTRADA:${e}`));
    // El registro general de entradas aplica el mismo criterio.
    expect((await reg.entradas('2026-12-01', '2026-12-01')).map((e) => e.lote).sort()).toEqual(esperado);
  });
});

describe('filtro por código nacional (specs/022) en PostgreSQL 16', () => {
  const A = ['2020-01-01', '2020-12-31'] as const;
  beforeAll(async () => {
    const at = new Date('2020-03-10T10:00:00Z');
    const venta = async (cn: string, lote: string) => {
      const r = await h.db.execute(sql`
        insert into dispensacion (id, canal, con_receta, cn, nombre_farmaco, lote, unidades, serial,
          metodo_captura, empleado, fecha_venta)
        values (gen_random_uuid(), 'presencial', false, ${cn}, 'X', ${lote}, 1, 'SERIE-1', 'manual', 'e',
          ${at.toISOString()}::timestamptz) returning id`);
      return (r as unknown as Array<{ id: string }>)[0]!.id;
    };
    const v = await venta('700001', 'V-6');
    await venta('7000019', 'V-7');
    await venta('700002', 'V-OTRO');
    await h.db.execute(sql`
      insert into dispensacion (id, canal, con_receta, cn, nombre_farmaco, lote, unidades, metodo_captura,
        empleado, fecha_venta, anula_dispensacion_id)
      values (gen_random_uuid(), 'presencial', false, '700001', 'X', 'V-6', 1, 'manual', 'e',
        '2020-03-12T10:00:00Z'::timestamptz, ${v}::uuid)`);
    const [dist] = await h.db.insert(distribuidor).values({ nombre: 'Distribuidora Filtro' }).returning();
    const [rec] = await h.db
      .insert(recepcion)
      .values({ distribuidorId: dist!.id, fechaCompra: '2020-03-01', empleado: 'e' })
      .returning();
    const linea = {
      recepcionId: rec!.id,
      nombreFarmaco: 'X',
      unidades: 5,
      origenDatos: 'manual',
      empleado: 'e',
    };
    await h.db.insert(recepcionLinea).values([
      { ...linea, numero: 1, cn: '700001', lote: 'E-1', caducidad: '2022-01-31' },
      { ...linea, numero: 2, cn: '700002', lote: 'E-2', caducidad: '2022-01-31' },
    ]);
    await h.db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, rec!.id));
    const imps = await h.db
      .insert(importacion)
      .values(
        ['entradas', 'salidas'].map((tipo) => ({
          tipo,
          fichero: 'f.csv',
          sha256: `filtro-${tipo}`,
          filas: 1,
          creadaPor: 'e',
        })),
      )
      .returning();
    const imp = { fila: 1, fecha: '2020-03-02', nombreFarmaco: 'X', unidades: 1 };
    await h.db.insert(entradaImportada).values([
      { ...imp, importacionId: imps[0]!.id, distribuidor: 'D', cn: ' 7000019 ', lote: 'EI' },
      { ...imp, importacionId: imps[0]!.id, fila: 2, distribuidor: 'D', cn: null, lote: 'EI-SIN-CODIGO' },
    ]);
    await h.db.insert(salidaImportada).values([
      { ...imp, importacionId: imps[1]!.id, plantilla: 'B', cn: ' 700001', lote: 'SI' },
      { ...imp, importacionId: imps[1]!.id, fila: 2, plantilla: 'B', cn: '700002', lote: 'SI-OTRO' },
    ]);
    const [ret] = await h.db
      .insert(retirada)
      .values({
        anio: 2020,
        secuencia: 1,
        numero: 'RET-2020-0001',
        fecha: '2020-04-01',
        creadaPor: 'quien-retira',
        confirmadaAt: at,
      })
      .returning();
    const rl = {
      retiradaId: ret!.id,
      nombre: 'X',
      caducidad: '2022-01-31',
      unidades: 1,
      motivo: 'CADUCADO',
      origenDatos: 'manual',
      actualizarStock: false,
    };
    await h.db.insert(retiradaLinea).values([
      { ...rl, numero: 1, cn: '700001', lote: 'R-1' },
      { ...rl, numero: 2, cn: '700002', lote: 'R-2' },
    ]);
    await h.db.insert(retiradaAnulacion).values({
      retiradaId: ret!.id,
      motivo: 'error al registrar',
      actor: 'quien-anula',
      at: new Date('2020-04-02T10:00:00Z'),
    });
    let id = 8_000_000;
    for (const [cn, quantity, lote] of [
      ['700001', -1, 'J-BAJA'],
      ['700001', 2, 'J-ALTA'],
      ['700002', -1, 'J-OTRO'],
      ['700002', 2, 'J-OTRO'],
    ] as const) {
      id++;
      await h.db.insert(siwebMovimiento).values({
        id,
        variantId: 1,
        cn,
        quantity,
        reason: 'manual',
        batchNumber: lote,
        createdAtSiweb: at,
        leidoAt: at,
      });
      await h.db.insert(movimientoJustificacion).values({
        movimientoId: id,
        tipo: 'MOTIVO',
        motivo: 'ROTURA',
        nota: 'nota libre',
        actor: 'quien-justifica',
        at,
      });
    }
  });
  const de = (xs: Array<{ lote: string | null }>) => xs.map((x) => x.lote).sort();

  it('solo ese medicamento, con 6 o 7 cifras y con espacios alrededor', async () => {
    const f = { cns: ['700001'] };
    expect(de(await reg.entradas(...A, f))).toEqual(['E-1', 'EI']);
    expect(de(await reg.salidas(...A, { ...OPCS, ...f }))).toEqual(['SI', 'V-6', 'V-7']);
    expect(de(await reg.bajas(...A, f))).toEqual(['J-BAJA', 'R-1', 'R-1']);
    expect(de(await reg.altas(...A, f))).toEqual(['J-ALTA']);
  });

  it('lista vacía: nada', async () => {
    const f = { cns: [] };
    expect(await reg.entradas(...A, f)).toEqual([]);
    expect(await reg.salidas(...A, { ...OPCS, ...f })).toEqual([]);
    expect(await reg.bajas(...A, f)).toEqual([]);
    expect(await reg.altas(...A, f)).toEqual([]);
  });

  it('sin filtro sigue saliendo todo, también lo que no tiene código', async () => {
    expect(de(await reg.entradas(...A))).toEqual(['E-1', 'E-2', 'EI', 'EI-SIN-CODIGO']);
    expect(de(await reg.salidas(...A, OPCS))).toEqual(['SI', 'SI-OTRO', 'V-6', 'V-7', 'V-OTRO']);
    expect(de(await reg.bajas(...A))).toEqual(['J-BAJA', 'J-OTRO', 'R-1', 'R-1', 'R-2', 'R-2']);
  });

  it('trae los datos que enlazan con el documento y la persona', async () => {
    const f = { cns: ['700001'] };
    const v = (await reg.salidas(...A, { ...OPCS, ...f })).find((s) => s.lote === 'V-6')!;
    expect(v).toMatchObject({
      anulada: true,
      serie: 'SERIE-1',
      fechaAnulacion: new Date('2020-03-12T10:00:00Z'),
    });
    const bajas = await reg.bajas(...A, f);
    expect(bajas.filter((b) => b.retiradaId).map((b) => [b.tipo, b.empleado])).toEqual([
      ['BAJA', 'quien-retira'],
      ['ANULACIÓN BAJA', 'quien-anula'],
    ]);
    expect(bajas.find((b) => !b.retiradaId)!.empleado).toBe('quien-justifica');
  });
});

describe('enviosPorRevisar', () => {
  it('no cuenta un contacto fallido como un envío de stock por revisar (specs/027)', async () => {
    const fila = { payload: {}, status: 'failed' };
    const [stock] = await h.db
      .insert(outbox)
      .values([
        { ...fila, operation: 'stock_adjustment_entry', idempotencyKey: 'T-STOCK' },
        { ...fila, operation: OPERACION_CONTACTO, idempotencyKey: 'T-CONTACTO' },
      ])
      .returning();
    expect(await enviosPorRevisar(h.db)).toEqual([stock!.id]);
  });
});
