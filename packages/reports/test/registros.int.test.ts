import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { calcularInformeAnual } from '@mmx/domain';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import {
  ColumnCipher,
  createDb,
  distribuidor,
  entradaImportada,
  enviosPorRevisar,
  importacion,
  dispensacion,
  movimientoJustificacion,
  propietario,
  OPERACION_CONTACTO,
  outbox,
  receta,
  recetaLinea,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  runMigrations,
  salidaImportada,
  siwebMovimiento,
  veterinario,
  cimavetMaestra,
  MAESTRA,
  type DbHandle,
} from '@mmx/db';
import { loadRules } from '@mmx/shared/node';
import {
  RegistrosService,
  actividadDeLocalidad,
  agregarActividad,
  agregarLocalidades,
  agregarMovimientos,
  analizarSalidas,
  fechaEntrada,
  generarReporteSemanal,
  mesesCompletos,
  periodoAnterior,
  registrarOposicion,
} from '../src';

/**
 * Integración contra PostgreSQL 16 real (Testcontainers): `pnpm test:int`.
 * PGlite (el resto de tests) acepta `Date` donde postgres-js, el driver de Azure, no: este fichero es el que
 * detecta ese tipo de fallo en los filtros por fecha de los registros (specs/012).
 */
let container: StartedPostgreSqlContainer;
let h: DbHandle;
let reg: RegistrosService;
const cipher = new ColumnCipher(randomBytes(32).toString('base64'));
const rules = loadRules().bundle;

const OPCS = { incluirPropietario: false, dniCompleto: false };

/** Inserta una salida; `lote` identifica la fila en las aserciones. Devuelve su id. */
async function salida(o: {
  lote: string;
  venta: string;
  original?: string;
  anula?: string;
  nregistro?: string;
  dniRetiraEnc?: string;
}): Promise<string> {
  const res = await h.db.execute(sql`
    insert into dispensacion (id, canal, con_receta, cn, nregistro, nombre_farmaco, lote, unidades,
      metodo_captura, empleado, fecha_venta, fecha_original, anula_dispensacion_id, dni_retira_enc)
    values (gen_random_uuid(), 'presencial', false, '570016', ${o.nregistro ?? null}, 'X', ${o.lote}, 1,
      'manual', 'e', ${o.venta}::timestamptz, ${o.original ?? null}::date, ${o.anula ?? null}::uuid, ${o.dniRetiraEnc ?? null})
    returning id`);
  return (res as unknown as Array<{ id: string }>)[0]!.id;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  h = await createDb(container.getConnectionUri(), { max: 2 });
  await runMigrations(h);
  reg = new RegistrosService({ db: h.db, cipher, rules });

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

it('un DNI dañado se marca en su salida y no impide leer las demás', async () => {
  await salida({ lote: 'DANADA', venta: '2026-12-01T10:00:00Z', dniRetiraEnc: 'v1:AAAA' });
  await salida({ lote: 'SANA', venta: '2026-12-01T11:00:00Z' });
  const res = await reg.salidas('2026-12-01', '2026-12-01', { incluirPropietario: true, dniCompleto: false });
  expect(res.map((s) => [s.lote, s.dniRetira, s.tieneDni])).toEqual([
    ['DANADA', 'no se puede leer', true],
    ['SANA', null, false],
  ]);
});

describe('datos del veterinario en las salidas (specs/027)', () => {
  const D = ['2019-05-01', '2019-05-31'] as const;

  it('el panel de análisis usa los mismos datos que el registro (specs/026)', async () => {
    const registro = await reg.salidas(...D, OPCS);
    const panel = await reg.titularesAnalisis(...D);
    const datos = (id: string, ...resto: unknown[]) => [id, ...resto];
    expect(panel.map((e) => datos(e.id, ...Object.values(e.prescriptor!))).sort()).toEqual(
      registro.map((s) => datos(s.id, s.numColegiado, s.clinica, s.direccionVeterinario)).sort(),
    );
    expect(panel.map((e) => e.prescriptor!.centro)).toContain('Clínica A');
  });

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

/** Panel de análisis (specs/026): cuadra con los registros. Año 2021, propio de estas pruebas. */
describe('consultas del panel de análisis', () => {
  const P = { desde: '2021-05-01', hasta: '2021-05-31' };

  beforeAll(async () => {
    await salida({ lote: 'P-VALE', venta: '2021-05-10T10:00:00Z' });
    // Anulada, y su anulación en otro mes.
    const anulada = await salida({ lote: 'P-ANULADA', venta: '2021-05-11T10:00:00Z' });
    await salida({ lote: 'P-ANULACION', venta: '2021-06-02T10:00:00Z', anula: anulada });
    // Registrada en junio con fecha original de mayo, y al revés.
    await salida({ lote: 'P-ORIGINAL', venta: '2021-06-15T10:00:00Z', original: '2021-05-31' });
    await salida({ lote: 'P-DE-ABRIL', venta: '2021-05-20T10:00:00Z', original: '2021-04-20' });
    // Medianoche en Madrid (CEST): 23:59 del 31 de mayo y 00:01 del 1 de junio.
    await salida({ lote: 'P-BORDE', venta: '2021-05-31T21:59:00Z' });
    await salida({ lote: 'P-FUERA', venta: '2021-05-31T22:01:00Z' });
    // Con receta, dos líneas; una es una fracción.
    const [r] = await h.db
      .insert(receta)
      .values({ tipo: 'papel', numero: 'P-1', creadaPor: 'e' })
      .returning();
    const linea = {
      canal: 'presencial',
      conReceta: true,
      recetaId: r!.id,
      cn: '570016',
      nombreFarmaco: 'X',
      metodoCaptura: 'manual',
      empleado: 'e',
      fechaVenta: new Date('2021-05-12T10:00:00Z'),
    };
    await h.db.insert(dispensacion).values([
      { ...linea, lote: 'P-R1', unidades: 3 },
      { ...linea, lote: 'P-R2', unidades: 0, unidadesForma: 10 },
    ]);

    const imps = await h.db
      .insert(importacion)
      .values([
        { tipo: 'salidas', fichero: 'p1.csv', sha256: 'panel-1', filas: 1, creadaPor: 'e' },
        {
          tipo: 'salidas',
          fichero: 'p2.csv',
          sha256: 'panel-2',
          filas: 1,
          creadaPor: 'e',
          anuladaAt: new Date(),
        },
        { tipo: 'entradas', fichero: 'p3.csv', sha256: 'panel-3', filas: 1, creadaPor: 'e' },
      ])
      .returning();
    const imp = { fecha: '2021-05-05', nombreFarmaco: 'X', plantilla: 'A', numeroReceta: 'I-1' };
    // Las cantidades, como las deja la importación: guarda en `unidades` la primera cifra de un texto.
    const cantidades = analizarSalidas(
      ['Fecha', 'Medicamento', 'Unidades'],
      ['1 caja 20 comprimidos', '10 comprimidos', '4'].map((u) => ['05/05/2021', 'X', u]),
      'A',
    ).filas.map(({ unidades, unidadesTexto }) => ({ unidades, unidadesTexto }));
    expect(cantidades.map((c) => c.unidades)).toEqual([1, 10, 4]);
    await h.db.insert(salidaImportada).values([
      { ...imp, importacionId: imps[0]!.id, fila: 1, ...cantidades[0] },
      { ...imp, importacionId: imps[0]!.id, fila: 2, ...cantidades[2], cn: '570016' },
      { ...imp, importacionId: imps[0]!.id, fila: 3, ...cantidades[1] },
      { ...imp, importacionId: imps[1]!.id, fila: 1, unidades: 99 },
    ]);
    await h.db.insert(entradaImportada).values({
      importacionId: imps[2]!.id,
      fila: 1,
      fecha: '2021-05-06',
      distribuidor: 'D',
      nombreFarmaco: 'X',
      unidades: 5,
    });

    const [dist] = await h.db.insert(distribuidor).values({ nombre: 'Dist panel' }).returning();
    for (const [estado, unidades] of [
      ['FINALIZADA', 10],
      ['ABIERTA', 100],
      ['DESCARTADA', 1000],
    ] as const) {
      const [rec] = await h.db
        .insert(recepcion)
        .values({
          distribuidorId: dist!.id,
          fechaCompra: '2021-04-29',
          fechaRecepcion: '2021-05-03',
          empleado: 'e',
        })
        .returning();
      await h.db.insert(recepcionLinea).values({
        recepcionId: rec!.id,
        numero: 1,
        cn: '570016',
        nombreFarmaco: 'X',
        lote: `P-${estado}`,
        unidades,
        origenDatos: 'manual',
        empleado: 'e',
      } as typeof recepcionLinea.$inferInsert);
      if (estado !== 'ABIERTA') await h.db.update(recepcion).set({ estado }).where(eq(recepcion.id, rec!.id));
    }

    // Dos retiradas de mayo; una se anula en julio, fuera del periodo.
    for (const secuencia of [1, 2]) {
      const [ret] = await h.db
        .insert(retirada)
        .values({
          anio: 2021,
          secuencia,
          numero: `RET-2021-000${secuencia}`,
          fecha: '2021-05-15',
          creadaPor: 'e',
          confirmadaAt: new Date('2021-05-15T10:00:00Z'),
        })
        .returning();
      await h.db.insert(retiradaLinea).values({
        retiradaId: ret!.id,
        numero: 1,
        cn: '570016',
        nombre: 'X',
        lote: `P-RET-${secuencia}`,
        caducidad: '2022-01-31',
        unidades: secuencia,
        motivo: 'CADUCADO',
        origenDatos: 'manual',
        actualizarStock: false,
      });
      if (secuencia === 2)
        await h.db.insert(retiradaAnulacion).values({
          retiradaId: ret!.id,
          motivo: 'error al registrar',
          actor: 'e',
          at: new Date('2021-07-01T10:00:00Z'),
        });
    }
    // Baja justificada dos veces: la segunda sustituye a la primera y solo cuenta ella.
    const at = new Date('2021-05-16T10:00:00Z');
    await h.db.insert(siwebMovimiento).values({
      id: 8_100_000,
      variantId: 1,
      cn: '570016',
      quantity: -7,
      reason: 'manual',
      batchNumber: 'P-JUST',
      createdAtSiweb: at,
      leidoAt: at,
    });
    const just = { movimientoId: 8_100_000, tipo: 'MOTIVO', actor: 'e', at };
    const [primera] = await h.db
      .insert(movimientoJustificacion)
      .values({ ...just, motivo: 'ROTURA', nota: 'nota de prueba' })
      .returning();
    await h.db
      .insert(movimientoJustificacion)
      .values({ ...just, motivo: 'CADUCADO', nota: 'nota de prueba', sustituyeA: primera!.id });
  });

  it('salidas: anuladas fuera, fecha original, medianoche de Madrid, importaciones y cantidad en texto', async () => {
    const s = await reg.salidasAnalisis(P.desde, P.hasta);
    expect(s.map((x) => `${x.fecha} ${x.envases}`).sort()).toEqual([
      '2021-05-05 4',
      '2021-05-05 null',
      '2021-05-05 null',
      '2021-05-10 1',
      '2021-05-12 0',
      '2021-05-12 3',
      '2021-05-31 1',
      '2021-05-31 1',
    ]);
    expect(s.filter((x) => x.fraccion)).toHaveLength(1);
  });

  it('cuadra con el registro de salidas: envases y recetas (SC-002)', async () => {
    const registro = (await reg.salidas(P.desde, P.hasta, OPCS)).filter((s) => !s.anulada);
    const r = agregarActividad(await reg.salidasAnalisis(P.desde, P.hasta), P, {});
    // El registro muestra la cantidad en texto tal cual; el panel no la cuenta como envases (US1/AC10).
    const contables = registro.filter((s) => /^\d+$/.test(s.unidadesTexto ?? '0'));
    expect(registro.length - contables.length).toBe(2);
    expect(r.cifras.envasesDispensados.actual).toBe(contables.reduce((n, s) => n + s.unidades, 0));
    const recetas = new Set(
      registro.filter((s) => s.conReceta).map((s) => s.recetaId ?? `${s.numeroReceta}|${s.numColegiado}`),
    );
    expect(r.cifras.recetas.actual).toBe(recetas.size);
    expect(r.cifras).toMatchObject({ fracciones: 1, sinEnvases: { actual: 2 } });
    const sumados = await reg.envasesDispensados(P.desde, P.hasta);
    expect(sumados.reduce((n, s) => n + s.envases, 0)).toBe(r.cifras.envasesDispensados.actual);
    expect(sumados.reduce((n, s) => n + s.sinEnvases, 0)).toBe(2);
  });

  it('retiradas vigentes: ni la anulada fuera del periodo ni la justificación sustituida', async () => {
    const b = await reg.bajasVigentes(P.desde, P.hasta);
    expect(b.map((x) => [x.lote, x.unidades, x.motivo]).sort()).toEqual([
      ['P-JUST', 7, expect.stringMatching(/caduc/i)],
      ['P-RET-1', 1, expect.stringMatching(/caduc/i)],
    ]);
  });

  it('entradas: solo recepciones finalizadas e importaciones, como en el registro', async () => {
    const e = await reg.entradas(P.desde, P.hasta);
    const m = agregarMovimientos(
      {
        entradas: e.map((x) => ({
          fecha: fechaEntrada(x),
          medicamento: { cn: x.cn, nombre: x.nombreFarmaco },
          envases: x.unidades,
          grupo: x.distribuidor,
        })),
        bajas: [],
        dispensados: [],
        salidasAntes: false,
      },
      P,
      {},
    );
    expect(m.cifras.envasesRecibidos.actual).toBe(15);
  });

  it('SC-005: último año con 50.000 salidas al año, p95 < 3 s', { timeout: 180_000 }, async () => {
    const ANIO = { desde: '2018-01-01', hasta: '2018-12-31' };
    // Como en la aplicación, una ficha de titular por receta dispensada; aquí, de 5.000 personas.
    for (let k = 0; k < 6; k++)
      await h.db.insert(propietario).values(
        Array.from({ length: 10_000 }, (_x, j) => {
          const i = (k * 10_000 + j) % 5000;
          return {
            nombreEnc: cipher.encrypt(`Persona Inventada ${i}`),
            movilEnc: cipher.encrypt(String(600_000_000 + i)),
            dniEnc: cipher.encrypt(`DNI${i}`),
            direccionEnc: cipher.encrypt(
              `Calle Falsa ${i}, 28${100 + (i % 800)} ${['Getafe', 'Leganés', 'Alcobendas'][i % 3]}`,
            ),
          };
        }),
      );
    await h.db.execute(sql`insert into veterinario (id, nombre, num_colegiado, colegio, clinica, direccion)
      select gen_random_uuid(), 'Vet ' || n, 'PERF' || n, 'Madrid', 'Clínica ' || (n % 150),
        'Calle Falsa ' || n || ', ' || (array['Getafe', 'Leganés'])[1 + n % 2] from generate_series(1, 300) n`);
    await h.db.execute(sql`with v as (
        select *, row_number() over () as n from veterinario where num_colegiado like 'PERF%')
      insert into receta (id, tipo, numero, veterinario_id, num_colegiado, creada_por, confirmacion)
      select gen_random_uuid(), 'papel', 'PERF-' || g, v.id, 'x', 'e', jsonb_build_object('veterinario',
        jsonb_build_object('nombre', v.nombre, 'numColegiado', v.num_colegiado, 'clinica', v.clinica, 'direccion', v.direccion))
      from generate_series(1, 60000) g join v on v.n = 1 + g % 300`);
    await h.db.execute(sql`with r as (
        select id, row_number() over () as n from receta where numero like 'PERF-%'),
      p as (select id, row_number() over () as n from propietario)
      insert into dispensacion (id, canal, con_receta, receta_id, cn, nombre_farmaco, especie_txt, lote, unidades,
        metodo_captura, empleado, fecha_venta, propietario_id)
      select gen_random_uuid(), 'presencial', true, r.id, (600000 + g % 900)::text, 'Med ' || (g % 900),
        (array['Perro', 'Gato', 'Conejo'])[1 + g % 3], 'PERF', 1, 'manual', 'e',
        timestamptz '2017-01-01 10:00Z' + (g % 730) * interval '1 day', p.id
      from generate_series(1, 100000) g join r on r.n = 1 + g % 60000 join p on p.n = r.n`);
    await h.db.execute(sql`analyze`);
    const rango = [periodoAnterior(ANIO).desde, ANIO.hasta] as const;
    const meses = mesesCompletos(ANIO)!;
    const deMeses = () =>
      Promise.all([
        reg.salidasAnalisis(meses.desde, meses.hasta),
        reg.titularesAnalisis(meses.desde, meses.hasta),
      ]);
    // Lo que hace la pantalla: las tres consultas a la vez, cada una con su recuento.
    const vista = () =>
      Promise.all([
        reg.salidasAnalisis(...rango).then((s) => agregarActividad(s, ANIO, {})),
        Promise.all([
          reg.entradas(...rango),
          reg.bajasVigentes(...rango),
          reg.envasesDispensados(ANIO.desde, ANIO.hasta),
          reg.envasesDispensados(rango[0], '2017-12-31'),
        ]).then(([, , dispensados, antes]) =>
          agregarMovimientos(
            { entradas: [], bajas: [], dispensados, salidasAntes: antes.length > 0 },
            ANIO,
            {},
          ),
        ),
        reg.titularesAnalisis(meses.desde, meses.hasta).then((t) => agregarLocalidades(t, ANIO)),
      ]);
    const [a, m, l] = await vista();
    expect(a.cifras.envasesDispensados.actual).toBeGreaterThan(49_000);
    // Lo sumado en la base de datos coincide con lo leído fila a fila.
    expect(m.porMedicamento.reduce((n, x) => n + x.dispensados, 0)).toBe(a.cifras.envasesDispensados.actual);
    expect(l.clientes.filas).toHaveLength(3);
    expect(l.opciones.clientes).toHaveLength(3);
    expect(l.opciones.centros).toHaveLength(2);
    const tiempos: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      await vista();
      tiempos.push(performance.now() - t0);
    }
    tiempos.sort((x, y) => x - y);
    console.warn(`SC-005: mediana ${Math.round(tiempos[9]!)} ms, p95 ${Math.round(tiempos[18]!)} ms`);
    expect(tiempos[18]!).toBeLessThan(3000);
    // Informe anual (specs/030): leer y calcular el mismo año.
    const t1 = performance.now();
    const informe = calcularInformeAnual({
      anio: 2018,
      iniciales: 0,
      movimientos: await reg.movimientosInformeAnual(ANIO.desde, ANIO.hasta),
    });
    const msInforme = performance.now() - t1;
    console.warn(`Informe anual con ${informe.balance.salidas} salidas: ${Math.round(msInforme)} ms`);
    expect(informe.balance.salidas).toBeGreaterThan(49_000);
    expect(msInforme).toBeLessThan(3000);
    // Con alguien opuesto sus entregas no cuentan en ninguna de las tres (FR-033).
    const t0 = performance.now();
    const { entregas } = await h.db.transaction((tx) =>
      registrarOposicion(tx, cipher, { dni: 'dni-7', nombre: 'Otra', telefono: null }),
    );
    console.warn(`Registrar una oposición: ${Math.round(performance.now() - t0)} ms, ${entregas} entregas`);
    const conOposicion: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      const [b, c, lo] = await vista();
      conOposicion.push(performance.now() - t0);
      if (i) continue;
      expect(b.cifras.envasesDispensados.actual).toBeLessThan(a.cifras.envasesDispensados.actual);
      expect(c.porMedicamento.reduce((n, x) => n + x.dispensados, 0)).toBe(
        b.cifras.envasesDispensados.actual,
      );
      expect(lo.clientes.filas).toHaveLength(3);
    }
    conOposicion.sort((x, y) => x - y);
    console.warn(
      `SC-005, con oposición: mediana ${Math.round(conOposicion[9]!)} ms, p95 ${Math.round(conOposicion[18]!)} ms`,
    );
    expect(conOposicion[18]!).toBeLessThan(3000);
    // El informe anual es un registro oficial: cuenta también las entregas de quien se opone.
    expect(
      calcularInformeAnual({
        anio: 2018,
        iniciales: 0,
        movimientos: await reg.movimientosInformeAnual(ANIO.desde, ANIO.hasta),
      }).balance,
    ).toEqual(informe.balance);
    // Con filtro de localidad, las salidas necesitan también los titulares.
    const filtradas: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const r = actividadDeLocalidad(...(await deMeses()), meses, {
        localidadCentro: l.opciones.centros[0]!.clave,
      });
      filtradas.push(performance.now() - t0);
      expect(r!.cifras.recetas.actual).toBeGreaterThan(1000);
    }
    console.warn(`SC-005, con localidad: máximo ${Math.round(Math.max(...filtradas))} ms`);
    expect(Math.max(...filtradas)).toBeLessThan(3000);
  });
});

describe('informe anual (specs/030): cuadra con los registros', () => {
  const ANIO = 2022;
  const A = ['2022-01-01', '2022-12-31'] as const;
  const suma = (xs: Array<{ unidades: number }>) => xs.reduce((n, x) => n + x.unidades, 0);
  const calcular = async (filtro = {}) =>
    calcularInformeAnual({
      anio: ANIO,
      iniciales: 0,
      movimientos: await reg.movimientosInformeAnual(...A, filtro),
    });

  beforeAll(async () => {
    const [p] = await h.db
      .insert(propietario)
      .values({ nombreEnc: cipher.encrypt('Persona Inventada'), movilEnc: cipher.encrypt('600000000') })
      .returning();
    const venta = {
      canal: 'presencial',
      conReceta: false,
      cn: '810001',
      nombreFarmaco: 'X',
      lote: 'IA-1',
      unidades: 1,
      metodoCaptura: 'manual',
      empleado: 'e',
      propietarioId: p!.id,
    };
    const dia = (d: string) => new Date(`${d}T10:00:00Z`);
    const fraccion = { ...venta, unidades: 0, unidadesForma: 10, serial: 'IA-S1' };
    const ventas = await h.db
      .insert(dispensacion)
      .values([
        { ...venta, unidades: 4, fechaVenta: dia('2022-03-01') },
        // Registrada en enero con fecha original de diciembre, y al revés: la de enero de 2022 es de 2021.
        { ...venta, unidades: 2, fechaVenta: dia('2023-01-10'), fechaOriginal: '2022-12-30' },
        { ...venta, unidades: 50, fechaVenta: dia('2022-01-03'), fechaOriginal: '2021-12-31' },
        { ...venta, unidades: 7, fechaVenta: dia('2022-03-02') },
        // Una caja en dos entregas; otra, empezada el año anterior; otra, sin serie; y una entrega anulada.
        { ...fraccion, fechaVenta: dia('2022-04-01') },
        { ...fraccion, fechaVenta: dia('2022-04-02') },
        { ...fraccion, serial: 'IA-S2', fechaVenta: dia('2021-12-20') },
        { ...fraccion, serial: 'IA-S2', fechaVenta: dia('2022-01-05') },
        { ...fraccion, serial: null, fechaVenta: dia('2022-04-03') },
        { ...fraccion, serial: 'IA-S3', fechaVenta: dia('2022-04-04') },
        { ...venta, cn: '810002', unidades: 3, fechaVenta: dia('2022-05-01') },
      ])
      .returning();
    await h.db.insert(dispensacion).values([
      { ...venta, unidades: 7, fechaVenta: dia('2022-03-03'), anulaDispensacionId: ventas[3]!.id },
      { ...fraccion, serial: 'IA-S3', fechaVenta: dia('2022-04-05'), anulaDispensacionId: ventas[9]!.id },
    ]);

    const imps = await h.db
      .insert(importacion)
      .values(
        (['entradas', 'salidas', 'anulada'] as const).map((k) => ({
          tipo: k === 'entradas' ? 'entradas' : 'salidas',
          fichero: 'ia.csv',
          sha256: `ia-${k}`,
          filas: 1,
          creadaPor: 'e',
          anuladaAt: k === 'anulada' ? new Date() : null,
        })),
      )
      .returning();
    const imp = { fecha: '2022-02-01', nombreFarmaco: 'X', cn: '8100019', lote: 'IA-1' };
    await h.db
      .insert(entradaImportada)
      .values({ ...imp, importacionId: imps[0]!.id, fila: 1, distribuidor: 'D', unidades: 40 });
    const deSalida = { ...imp, plantilla: 'A', importacionId: imps[1]!.id };
    await h.db.insert(salidaImportada).values([
      { ...deSalida, fila: 1, unidades: 6 },
      { ...deSalida, fila: 2, unidades: 2, unidadesTexto: '2 cajas 20 comprimidos' },
      { ...deSalida, fila: 3, unidades: 10, unidadesTexto: '10 comprimidos' },
      { ...deSalida, importacionId: imps[2]!.id, fila: 1, unidades: 99 },
    ]);

    const [ret] = await h.db
      .insert(retirada)
      .values({
        anio: ANIO,
        secuencia: 1,
        numero: 'RET-2022-0001',
        fecha: '2022-06-01',
        creadaPor: 'e',
        confirmadaAt: dia('2022-06-01'),
      })
      .returning();
    const rl = {
      retiradaId: ret!.id,
      cn: '810001',
      nombre: 'X',
      lote: 'IA-9',
      caducidad: '2023-01-31',
      origenDatos: 'manual',
      actualizarStock: false,
    };
    await h.db.insert(retiradaLinea).values([
      { ...rl, numero: 1, unidades: 3, motivo: 'CADUCADO' },
      { ...rl, numero: 2, unidades: 1, motivo: 'CADUCADO', devueltoPorCliente: true },
    ]);

    // Movimientos de Siweb360: con motivo, sustituido, devuelto, vinculado a una recepción y sin confirmar.
    const movs = [-2, -5, 1, 1, 8, -9].map((quantity, i) => ({
      id: 8_200_000 + i,
      variantId: 1,
      cn: '810001',
      quantity,
      reason: 'manual',
      batchNumber: 'IA-9',
      createdAtSiweb: dia('2022-07-01'),
      leidoAt: dia('2022-07-01'),
    }));
    await h.db.insert(siwebMovimiento).values(movs);
    const just = { tipo: 'MOTIVO', actor: 'e', at: dia('2022-07-02'), nota: 'nota de prueba' };
    const [, primera] = await h.db
      .insert(movimientoJustificacion)
      .values([
        { ...just, movimientoId: movs[0]!.id, motivo: 'ROTURA' },
        { ...just, movimientoId: movs[1]!.id, motivo: 'ALERTA_SANITARIA' },
        // La dispensación devuelta es del mismo año: la salida ya cuenta.
        { ...just, movimientoId: movs[2]!.id, motivo: 'DEVOLUCION_CLIENTE', dispensacionId: ventas[0]!.id },
        { ...just, movimientoId: movs[3]!.id, motivo: 'DEVOLUCION_CLIENTE', dispensadaEl: '2021-12-31' },
        {
          ...just,
          movimientoId: movs[4]!.id,
          tipo: 'VINCULO_RECEPCION',
          recepcionLineaId: '00000000-0000-4000-8000-000000000001',
        },
      ])
      .returning();
    await h.db
      .insert(movimientoJustificacion)
      .values({ ...just, movimientoId: movs[1]!.id, motivo: 'ROBO_PERDIDA', sustituyeA: primera!.id });
  });

  it('entradas, salidas, no conformes y fracciones coinciden con los registros (SC-002)', async () => {
    const r = await calcular();
    const registro = (await reg.salidas(...A, OPCS)).filter((s) => !s.anulada);
    const enteras = registro.filter((s) => /^\d+$/.test(s.unidadesTexto ?? '0'));
    const entradas = await reg.entradas(...A);
    const bajas = (await reg.bajas(...A)).filter((b) => b.tipo === 'BAJA');
    expect([suma(entradas), suma(enteras), suma(bajas)]).toEqual([40, 15, 16]);
    // 15 envases + 2 cajas y 1 en texto + 2 cajas fraccionadas + 10 bajas (2 rotos, 5 robados, 3 caducados) + 1 devuelto
    // de otro año, que también entra.
    expect(r.balance).toEqual({ iniciales: 0, entradas: 41, salidas: 31, total: 10 });
    expect(r.noConformes).toEqual({
      caducados: 3,
      rotos: 2,
      retiradosMercado: 0,
      devolucionesProveedor: 0,
      errorDispensacion: 2,
      total: 7,
    });
    expect(r.otrasSalidas).toEqual({ roboPerdida: 5, otros: 0 });
    expect(r.fraccionadas).toEqual({ entregas: 4, cajas: 2 });
    expect(r.avisos).toEqual([
      { codigo: 'FRACCIONES_SIN_SERIE', cantidad: 1 },
      { codigo: 'CANTIDADES_EN_TEXTO', cantidad: 2 },
    ]);
  });

  it('una devolución de una dispensación anulada cuenta como salida', async () => {
    const [d] = await h.db
      .select()
      .from(dispensacion)
      .where(eq(dispensacion.fechaVenta, new Date('2022-03-02T10:00:00Z')));
    const at = new Date('2022-08-01T10:00:00Z');
    const mov = { id: 8_200_100, variantId: 1, cn: '810003', quantity: 1, reason: 'manual' };
    await h.db.insert(siwebMovimiento).values({ ...mov, createdAtSiweb: at, leidoAt: at });
    await h.db.insert(movimientoJustificacion).values({
      movimientoId: mov.id,
      tipo: 'MOTIVO',
      motivo: 'DEVOLUCION_CLIENTE',
      nota: 'nota de prueba',
      dispensacionId: d!.id,
      actor: 'e',
      at,
    });
    expect((await calcular({ cns: ['810003'] })).balance).toMatchObject({ entradas: 0, salidas: 1 });
  });

  it('una entrega en fracción con dos formatos del mismo lote es una caja (specs/031)', async () => {
    const [r] = await h.db
      .insert(receta)
      .values({ tipo: 'papel', numero: 'IA-FR', creadaPor: 'e' })
      .returning();
    const lineas = await h.db
      .insert(recetaLinea)
      .values([1, 2].map((orden) => ({ recetaId: r!.id, orden })))
      .returning();
    const parte = {
      canal: 'presencial',
      conReceta: true,
      recetaId: r!.id,
      recetaLineaId: lineas[0]!.id,
      cn: '810004',
      nombreFarmaco: 'X',
      lote: 'IA-FR',
      unidades: 0,
      unidadesForma: 10,
      metodoCaptura: 'manual',
      empleado: 'e',
      fechaVenta: new Date('2022-06-01T10:00:00Z'),
    };
    // La primera entrega: un blíster y dos comprimidos del mismo lote. Después, otro lote y otra línea.
    await h.db
      .insert(dispensacion)
      .values([
        parte,
        { ...parte, unidadesForma: 2 },
        { ...parte, lote: 'IA-FR2' },
        { ...parte, recetaLineaId: lineas[1]!.id },
      ]);
    const r1 = await calcular({ cns: ['810004'] });
    expect(r1.fraccionadas).toEqual({ entregas: 3, cajas: 3 });
    expect(r1.balance.salidas).toBe(3);
  });

  it('filtro por medicamento', async () => {
    expect((await calcular({ cns: ['810002'] })).balance).toMatchObject({ entradas: 0, salidas: 3 });
    expect(await reg.movimientosInformeAnual(...A, { cns: [] })).toEqual([]);
  });

  it('sin datos del titular (SC-008)', async () => {
    const texto = JSON.stringify(await reg.movimientosInformeAnual(...A));
    expect(texto).not.toMatch(/Persona Inventada|600000000|propietario|receta/i);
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

describe('Reporte semanal: fracciones para revisar (specs/031)', () => {
  it('lista las salidas vigentes de la semana con otra fracción, sin datos del propietario', async () => {
    const fila = {
      canal: 'presencial',
      conReceta: true,
      metodoCaptura: 'manual',
      cn: '599970',
      nombreFarmaco: 'FRACCIOVET 15 MG',
      unidades: 0,
      unidadesForma: 4,
      unidadesTexto: '4 comprimidos',
      fechaVenta: new Date('2031-03-05T10:00:00Z'),
      empleado: 'e',
      avisos: ['FRACCION_DISTINTA_AUTORIZADA'],
    } as const;
    const filas = await h.db
      .insert(dispensacion)
      .values([
        { ...fila, avisos: [...fila.avisos], lote: 'REVISAR' },
        { ...fila, avisos: [], lote: 'SIN-AVISO' },
        {
          ...fila,
          avisos: [...fila.avisos],
          lote: 'OTRA-SEMANA',
          fechaVenta: new Date('2031-03-12T10:00:00Z'),
        },
        { ...fila, avisos: [...fila.avisos], lote: 'ANULADA' },
      ])
      .returning({ id: dispensacion.id });
    await salida({ lote: 'ANULADA', venta: '2031-03-05T11:00:00Z', anula: filas[3]!.id });
    const tablas = await generarReporteSemanal(
      { db: h.db, cipher, rules, lotesProximos: null, producto_no_valido: [] },
      { desde: '2031-03-03', hasta: '2031-03-09' },
      '2031-03-10',
    );
    const hoja = tablas.find((t) => t.nombre === '4d Fracciones para revisar')!;
    expect(hoja.filas.map((f) => f[4])).toEqual(['REVISAR']);
    expect(hoja.columnas.join()).not.toMatch(/PROPIETARIO|DNI|TITULAR/);
  });
});

describe('especie según CIMAVet (specs/037)', () => {
  it('concilia al leer salidas propias e importadas, sin tocar lo guardado (SC-006)', async () => {
    await h.db.insert(cimavetMaestra).values(
      [
        [14, 'Perros'],
        [15, 'Gatos'],
      ].map(([id, nombre]) => ({
        tipo: MAESTRA.ESPECIES,
        clave: String(id),
        id: Number(id),
        nombre: String(nombre),
        nombreNorm: String(nombre).toLowerCase(),
      })),
    );
    const casos = [
      { lote: 'E1', ids: [14], texto: 'CANINA', nombre: 'Perros', unica: 'Perros' },
      { lote: 'E2', ids: null, texto: 'perro', nombre: 'Perros', unica: 'Perros' },
      { lote: 'E3', ids: null, texto: 'Perros, Gatos', nombre: 'Perros, Gatos', unica: null },
      { lote: 'E4', ids: null, texto: 'conejillo', nombre: 'conejillo', unica: null },
      { lote: 'E5', ids: null, texto: null, nombre: null, unica: null },
    ];
    await h.db.insert(dispensacion).values(
      casos.map((c) => ({
        canal: 'presencial' as const,
        conReceta: false,
        cn: '570016',
        nombreFarmaco: 'X',
        lote: c.lote,
        unidades: 1,
        metodoCaptura: 'manual' as const,
        empleado: 'e',
        fechaVenta: new Date('2032-03-05T10:00:00Z'),
        especieTxt: c.texto,
        especieIds: c.ids,
      })),
    );
    const [imp] = await h.db
      .insert(importacion)
      .values({ tipo: 'salidas', fichero: 'especies.csv', sha256: 'especies', filas: 4, creadaPor: 'e' })
      .returning();
    const importadas = casos.slice(1);
    await h.db.insert(salidaImportada).values(
      importadas.map((c, i) => ({
        importacionId: imp!.id,
        fila: i + 1,
        plantilla: 'B',
        fecha: '2032-03-06',
        nombreFarmaco: 'X',
        cn: '570016',
        lote: `I-${c.lote}`,
        unidades: 1,
        especie: c.texto,
      })),
    );
    const guardado = async () =>
      JSON.stringify([
        await h.db.select().from(dispensacion).orderBy(dispensacion.id),
        await h.db.select().from(salidaImportada).orderBy(salidaImportada.id),
      ]);
    const antes = await guardado();

    const salidas = await reg.salidas('2032-03-01', '2032-03-31', OPCS);
    const analisis = await reg.salidasAnalisis('2032-03-01', '2032-03-31');
    expect(salidas).toHaveLength(9);
    for (const [prefijo, lista] of [
      ['', casos],
      ['I-', importadas],
    ] as const)
      for (const c of lista) {
        const lote = `${prefijo}${c.lote}`;
        expect(
          salidas.find((s) => s.lote === lote),
          lote,
        ).toMatchObject({
          especie: c.nombre,
          especieOriginal: c.texto,
        });
        expect(analisis.find((s) => s.lote === lote)!.especie, lote).toBe(c.unica);
      }
    expect(await guardado()).toBe(antes);
  });
});
