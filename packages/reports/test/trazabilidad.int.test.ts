import { loadRules } from '@mmx/shared/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { CodigoEstadoRecepcion } from '@mmx/shared';
import {
  ColumnCipher,
  createDb,
  distribuidor,
  entradaImportada,
  importacion,
  movimientoJustificacion,
  propietario,
  receta,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaLinea,
  runMigrations,
  salidaImportada,
  siwebMovimiento,
  type DbHandle,
} from '@mmx/db';
import { RegistrosService, destinatariosDe, trazarRecorrido } from '../src';

/** Búsqueda de trazabilidad (specs/022) contra PostgreSQL 16: `pnpm test:int`. Datos inventados. */
let container: StartedPostgreSqlContainer;
let h: DbHandle;
let reg: RegistrosService;

async function venta(o: {
  cn: string;
  lote: string;
  nombre?: string;
  fecha?: string;
  original?: string;
  serie?: string;
  recetaId?: string;
}) {
  await h.db.execute(sql`
    insert into dispensacion (id, canal, con_receta, cn, nombre_farmaco, lote, unidades, serial, receta_id,
      metodo_captura, empleado, fecha_venta, fecha_original)
    values (gen_random_uuid(), 'presencial', ${!!o.recetaId}, ${o.cn}, ${o.nombre ?? 'VENTA MED'}, ${o.lote}, 1,
      ${o.serie ?? null}, ${o.recetaId ?? null}::uuid, 'manual', 'e',
      ${o.fecha ?? '2025-05-05T10:00:00Z'}::timestamptz, ${o.original ?? null}::date)`);
}

async function recibir(estado: CodigoEstadoRecepcion, proveedor: string, albaran: string, lineas: object[]) {
  const [d] = await h.db.insert(distribuidor).values({ nombre: proveedor }).returning();
  const [r] = await h.db
    .insert(recepcion)
    .values({ distribuidorId: d!.id, albaran, fechaCompra: '2025-01-10', empleado: 'e' })
    .returning();
  await h.db.insert(recepcionLinea).values(
    lineas.map((l, i) => ({
      recepcionId: r!.id,
      numero: i + 1,
      nombreFarmaco: 'RECIBIDO MED',
      unidades: 5,
      origenDatos: 'manual',
      empleado: 'e',
      ...l,
    })),
  );
  if (estado !== 'ABIERTA') await h.db.update(recepcion).set({ estado }).where(eq(recepcion.id, r!.id));
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  h = await createDb(container.getConnectionUri(), { max: 2 });
  await runMigrations(h);
  const cipher = new ColumnCipher(randomBytes(32).toString('base64'));
  reg = new RegistrosService({ db: h.db, cipher, rules: loadRules().bundle });

  await recibir('FINALIZADA', 'Distribución Ñandú', 'ALB-REC-77', [
    { cn: '600001', lote: 'Rec-Aa1', nombreFarmaco: 'JARABE ANTITÓXICO', seriales: ['SN-REC-1'] },
    { cn: '600002', lote: 'REC-AA1', nombreFarmaco: 'OTRO MEDICAMENTO' },
    { cn: '600003', lote: null, nombreFarmaco: 'SINLOTE MED' },
    { cn: null, tipo: 'producto', lote: 'PIENSO-1', nombreFarmaco: 'Pienso' },
  ]);
  await recibir('ABIERTA', 'Prov Abierta', 'ALB-ABIERTA', [{ cn: '600004', lote: 'L-ABIERTA' }]);
  await recibir('DESCARTADA', 'Prov Descartada', 'ALB-DESCARTADA', [{ cn: '600004', lote: 'L-DESCARTADA' }]);

  const imp = async (tipo: string, n: string, anuladaAt: Date | null = null) =>
    (
      await h.db
        .insert(importacion)
        .values({ tipo, fichero: 'f.csv', sha256: n, filas: 1, creadaPor: 'e', anuladaAt })
        .returning()
    )[0]!.id;
  const ent = { fila: 1, fecha: '2024-02-02', nombreFarmaco: 'ENTRADA IMPORTADA', unidades: 1 };
  const vigente = await imp('entradas', 'e1');
  await h.db.insert(entradaImportada).values([
    {
      ...ent,
      importacionId: vigente,
      distribuidor: 'Proveedor Histórico',
      albaran: 'ALB-IMP-9',
      cn: '6100019',
      lote: 'IMP-1',
    },
    {
      ...ent,
      importacionId: vigente,
      fila: 2,
      distribuidor: 'D',
      nombreFarmaco: 'SIN CODIGO UNO',
      cn: null,
      lote: 'COMUN',
    },
    {
      ...ent,
      importacionId: vigente,
      fila: 3,
      distribuidor: 'D',
      nombreFarmaco: 'SIN CODIGO DOS',
      cn: null,
      lote: 'COMUN',
    },
  ]);
  await h.db.insert(entradaImportada).values({
    ...ent,
    importacionId: await imp('entradas', 'e2', new Date()),
    distribuidor: 'D',
    cn: '610002',
    lote: 'IMP-ANULADA',
  });
  await h.db.insert(salidaImportada).values({
    importacionId: await imp('salidas', 's1'),
    fila: 1,
    fecha: '2024-03-03',
    plantilla: 'A',
    nombreFarmaco: 'SALIDA IMPORTADA',
    cn: '620001',
    lote: 'SIMP-1',
    unidades: 1,
    numeroReceta: 'REC-IMP-5',
    propietarioNombreEnc: cipher.encrypt('Persona Inventada'),
    propietarioMovilEnc: cipher.encrypt('600111222'),
    propietarioDniEnc: cipher.encrypt('12345678Z'),
  });

  const [rx] = await h.db
    .insert(receta)
    .values({ tipo: 'papel', numero: 'REC-PROPIA-8', estado: 'CONFIRMADA', creadaPor: 'e' })
    .returning();
  await venta({
    cn: '630001',
    lote: 'V-1',
    nombre: 'CÁPSULA VENDIDA',
    serie: 'SN-VENTA-1',
    recetaId: rx!.id,
  });
  // 23:30 UTC del 30 de junio es 1 de julio en Madrid.
  await venta({ cn: '630002', lote: 'BORDE-1', fecha: '2025-06-30T22:30:00Z' });
  await venta({ cn: '630003', lote: 'ORIGINAL-1', fecha: '2025-08-01T10:00:00Z', original: '2025-07-15' });
  await venta({ cn: '630004', lote: 'A%B_C\\D' });
  await venta({ cn: '630005', lote: 'AXBXCXD' });

  const [ret] = await h.db
    .insert(retirada)
    .values({
      anio: 2025,
      secuencia: 7,
      numero: 'RET-2025-0007',
      fecha: '2025-09-09',
      creadaPor: 'e',
      confirmadaAt: new Date('2025-09-09T10:00:00Z'),
    })
    .returning();
  await h.db.insert(retiradaLinea).values({
    retiradaId: ret!.id,
    numero: 1,
    cn: '640001',
    nombre: 'RETIRADO MED',
    lote: 'RET-L1',
    caducidad: '2025-08-31',
    unidades: 1,
    motivo: 'CADUCADO',
    proveedorTexto: 'Proveedor de Retirada',
    origenDatos: 'manual',
    actualizarStock: false,
  });
  const at = new Date('2025-10-10T10:00:00Z');
  for (const [id, cn, lote, tipo] of [
    [1, '650001', 'JUST-1', 'MOTIVO'],
    [2, '650001', 'VINCULADO-1', 'AUTO_VENTA'],
  ] as const) {
    await h.db.insert(siwebMovimiento).values({
      id,
      variantId: 1,
      cn,
      quantity: -1,
      reason: 'x',
      batchNumber: lote,
      createdAtSiweb: at,
      leidoAt: at,
    });
    await h.db.insert(movimientoJustificacion).values({
      movimientoId: id,
      tipo,
      ...(tipo === 'MOTIVO' ? { motivo: 'ROTURA', nota: 'nota libre' } : { dispensacionId: rx!.id }),
      actor: 'e',
      at,
    });
  }
});
afterAll(async () => {
  await h?.close();
  await container?.stop();
});

const buscar = async (q: string, f: { desde?: string; hasta?: string } = {}) =>
  (await reg.buscarLotes({ q, ...f })).lotes.map((l) => `${l.cn}/${l.lote}`).sort();

describe('RegistrosService.buscarLotes en PostgreSQL 16', () => {
  it.each([
    [
      'lote, sin mayúsculas ni espacios: un resultado por medicamento',
      ' rec-aa1 ',
      ['600001/rec-aa1', '600002/rec-aa1'],
    ],
    ['código de 6 cifras', '600001', ['600001/rec-aa1']],
    ['código de 7 cifras guardado con 6', '6000019', ['600001/rec-aa1']],
    ['código de 6 cifras guardado con 7', '610001', ['610001/imp-1']],
    ['nombre sin tilde', 'antitoxico', ['600001/rec-aa1']],
    ['nombre con tilde y mayúsculas', 'CÁPSULA', ['630001/v-1']],
    ['proveedor sin tilde ni eñe', 'distribucion nandu', ['600001/rec-aa1', '600002/rec-aa1', '600003/null']],
    ['proveedor importado', 'proveedor historico', ['610001/imp-1']],
    ['proveedor de una retirada', 'proveedor de retirada', ['640001/ret-l1']],
    ['serie recibida', 'SN-REC-1', ['600001/rec-aa1']],
    ['serie vendida', 'SN-VENTA-1', ['630001/v-1']],
    ['una serie a medias no', 'SN-VENTA', []],
    ['albarán', 'alb-rec-77', ['600001/rec-aa1', '600002/rec-aa1', '600003/null']],
    ['albarán importado', 'alb-imp-9', ['610001/imp-1']],
    ['nº de receta', 'rec-propia-8', ['630001/v-1']],
    ['nº de receta importada', 'rec-imp-5', ['620001/simp-1']],
    ['nº de retirada', 'ret-2025-0007', ['640001/ret-l1']],
    ['baja justificada con motivo', 'just-1', ['650001/just-1']],
    ['movimiento vinculado a una venta: ya cuenta como venta', 'vinculado-1', []],
    ['recepción abierta', 'l-abierta', []],
    ['recepción descartada', 'l-descartada', []],
    ['importación anulada', 'imp-anulada', []],
    ['producto que no es medicamento', 'pienso', []],
    ['sin código: cada nombre por separado', 'comun', ['null/comun', 'null/comun']],
    ['% es literal', '%', ['630004/a%b_c\\d']],
    ['_ es literal', 'b_c', ['630004/a%b_c\\d']],
    ['\\ es literal', 'c\\d', ['630004/a%b_c\\d']],
    ['nombre del propietario', 'Persona Inventada', []],
    ['teléfono del propietario', '600111222', []],
    ['DNI del propietario', '12345678Z', []],
  ])('%s', async (_n, q, esperado) => {
    expect(await buscar(q)).toEqual(esperado);
  });

  it.each([
    ['último día anterior en Madrid', 'borde-1', { hasta: '2025-06-30' }, 0],
    ['primer día en Madrid', 'borde-1', { desde: '2025-07-01', hasta: '2025-07-01' }, 1],
    ['manda la fecha original', 'original-1', { desde: '2025-07-15', hasta: '2025-07-15' }, 1],
    ['no la de registro', 'original-1', { desde: '2025-08-01' }, 0],
  ])('fechas: %s', async (_n, q, f, n) => {
    expect(await buscar(q, f)).toHaveLength(n);
  });

  it('trae nombre, caducidades y fechas de lo que coincide', async () => {
    expect((await reg.buscarLotes({ q: 'ret-l1' })).lotes).toEqual([
      {
        cn: '640001',
        lote: 'ret-l1',
        nombre: 'RETIRADO MED',
        caducidades: ['2025-08-31'],
        primero: '2025-09-09',
        ultimo: '2025-09-09',
      },
    ]);
  });

  it('la fecha del registro más antiguo', async () => {
    expect(await reg.registrosDesde()).toBe('2024-02-02');
  });

  it('como mucho 50, los más recientes, y avisa de que hay más', async () => {
    for (let i = 0; i < 51; i++)
      await venta({
        cn: '660001',
        lote: `MUCHOS-${i}`,
        fecha: new Date(Date.UTC(2025, 0, 1 + i, 10)).toISOString(),
      });
    const r = await reg.buscarLotes({ q: 'muchos-' });
    expect(r.hayMas).toBe(true);
    expect(r.lotes).toHaveLength(50);
    expect(r.lotes[0]!.lote).toBe('muchos-50');
    expect(r.lotes.map((l) => l.lote)).not.toContain('muchos-0');
    expect((await reg.buscarLotes({ q: 'muchos-1' })).hayMas).toBe(false);
  });
});

/** Rendimiento (SC-003): 50.000 movimientos de 5 años y 500 medicamentos. Sin nada más en marcha, o mide otra cosa. */
describe('rendimiento con 5 años de registros', () => {
  let c: StartedPostgreSqlContainer;
  let g: DbHandle;
  let r: RegistrosService;

  beforeAll(async () => {
    c = await new PostgreSqlContainer('postgres:16-alpine').start();
    g = await createDb(c.getConnectionUri(), { max: 5 });
    await runMigrations(g);
    const cipher = new ColumnCipher(randomBytes(32).toString('base64'));
    r = new RegistrosService({ db: g.db, cipher, rules: loadRules().bundle });
    const cn = (i: string) => sql.raw(`(600000 + ${i} % 500)::text`);
    const lote = (i: string) => sql.raw(`'L-' || (${i} % 500) || '-' || (${i} / 500 % 10)`);
    const dia = (i: string) => sql.raw(`date '2021-01-01' + ${i} % 1800`);
    await g.db.execute(sql`insert into distribuidor (id, nombre)
      select gen_random_uuid(), 'Proveedor ' || i from generate_series(1, 20) i`);
    await g.db.execute(sql`insert into recepcion (id, distribuidor_id, albaran, fecha_compra, empleado)
      select gen_random_uuid(), (array(select id from distribuidor))[1 + i % 20], 'ALB-' || i, ${dia('i')}, 'e'
      from generate_series(0, 1499) i`);
    await g.db.execute(sql`insert into recepcion_linea
        (id, recepcion_id, numero, nombre_farmaco, cn, lote, caducidad, unidades, origen_datos, empleado, seriales)
      select gen_random_uuid(), (array(select id from recepcion))[1 + i / 10], 1 + i % 10, 'Medicamento ' || (i % 500),
        ${cn('i')}, ${lote('i')}, date '2030-01-31', 20, 'manual', 'e', array['SN-' || i]
      from generate_series(0, 14999) i`);
    // El más vendido: 500 entradas, 6.000 ventas y 100 lotes de un solo medicamento.
    await g.db.execute(sql`insert into recepcion_linea
        (id, recepcion_id, numero, nombre_farmaco, cn, lote, caducidad, unidades, origen_datos, empleado, seriales)
      select gen_random_uuid(), (array(select id from recepcion))[1 + i], 101, 'Superventas', '699999',
        'G-' || (i % 100), date '2030-01-31', 20, 'manual', 'e',
        array(select 'SG-' || (i * 20 + k) from generate_series(0, 19) k)
      from generate_series(0, 499) i`);
    await g.db.execute(sql`update recepcion set estado = 'FINALIZADA'`);
    const [p] = await g.db
      .insert(propietario)
      .values({
        nombreEnc: cipher.encrypt('Persona Inventada')!,
        movilEnc: cipher.encrypt('600111222'),
        dniEnc: cipher.encrypt('12345678Z'),
        direccionEnc: cipher.encrypt('Calle Inventada 1'),
      })
      .returning();
    await g.db.execute(sql`insert into dispensacion
        (id, canal, con_receta, cn, nombre_farmaco, lote, unidades, serial, metodo_captura, empleado, fecha_venta,
        propietario_id)
      select gen_random_uuid(), 'presencial', false, ${cn('i')}, 'Medicamento ' || (i % 500), ${lote('i')}, 1,
        'SN-' || i, 'manual', 'e', ${dia('i')} + time '10:00', ${p!.id}::uuid
      from generate_series(0, 24999) i`);
    await g.db.execute(sql`insert into dispensacion
        (id, canal, con_receta, cn, nombre_farmaco, lote, unidades, serial, metodo_captura, empleado, fecha_venta,
        propietario_id)
      select gen_random_uuid(), 'presencial', false, '699999', 'Superventas', 'G-' || (i / 20 % 100), 1,
        'SG-' || i, 'manual', 'e', ${dia('i')} + time '10:00', ${p!.id}::uuid
      from generate_series(0, 5999) i`);
    await g.db.execute(sql`insert into dispensacion
        (id, canal, con_receta, cn, nombre_farmaco, lote, unidades, metodo_captura, empleado, fecha_venta,
        anula_dispensacion_id)
      select gen_random_uuid(), canal, false, cn, nombre_farmaco, lote, unidades, 'manual', 'e', fecha_venta, id
      from dispensacion limit 500`);
    const [imp] = await g.db
      .insert(importacion)
      .values({ tipo: 'salidas', fichero: 'f.csv', sha256: 'x', filas: 4500, creadaPor: 'e' })
      .returning();
    await g.db.execute(sql`insert into salida_importada
        (id, importacion_id, fila, fecha, plantilla, nombre_farmaco, cn, lote, unidades)
      select gen_random_uuid(), ${imp!.id}::uuid, i, ${dia('i')}, 'B', 'Medicamento ' || (i % 500), ${cn('i')},
        ${lote('i')}, 1
      from generate_series(1, 4500) i`);
    await g.db.execute(sql`insert into siweb_movimiento
        (id, variant_id, cn, quantity, reason, batch_number, created_at_siweb, leido_at)
      select i, i % 500, ${cn('i')}, -1, 'manual', ${lote('i')}, ${dia('i')} + time '10:00', now()
      from generate_series(1, 5000) i`);
    await g.db
      .execute(sql`insert into movimiento_justificacion (id, movimiento_id, tipo, motivo, nota, actor, at)
      select gen_random_uuid(), id, 'MOTIVO', 'ROTURA', 'nota libre', 'e', created_at_siweb from siweb_movimiento`);
    await g.db.execute(sql`analyze`);
  }, 120_000);
  afterAll(async () => {
    await g?.close();
    await c?.stop();
  });

  /** Lo mismo que hace `TrazabilidadService`. */
  const movimientos = async (cns: string[]) => {
    const todo = ['1900-01-01', '2999-12-31'] as const;
    const [entradas, salidas, bajas, altas] = await Promise.all([
      r.entradas(...todo, { cns }),
      r.salidas(...todo, { incluirPropietario: false, dniCompleto: false, cns }),
      r.bajas(...todo, { cns }),
      r.altas(...todo, { cns }),
    ]);
    return { entradas, salidas, bajas, altas };
  };
  const p95 = async (f: (i: number) => Promise<void>) => {
    const ms: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      await f(i);
      ms.push(performance.now() - t0);
    }
    return ms.sort((a, b) => a - b)[18]!;
  };

  it('búsquedas y recorridos: el 95 % en menos de 3 s', async () => {
    // De las más concretas a las que devuelven 50 lotes de 50 medicamentos.
    const textos = [
      'L-7-3',
      '600123',
      'medicamento 4',
      'proveedor 1',
      'ALB-77',
      'SN-1234',
      'l-',
      'no existe',
    ];
    const busqueda = await p95(async (i) => {
      const [{ lotes }] = await Promise.all([
        r.buscarLotes({ q: textos[i % textos.length]! }),
        r.registrosDesde(),
      ]);
      const ms = await movimientos([...new Set(lotes.flatMap((l) => l.cn ?? []))]);
      for (const l of lotes) {
        const suyo = <T extends { cn: string | null }>(xs: T[]) => xs.filter((x) => x.cn === l.cn);
        trazarRecorrido({
          cn: l.cn!,
          lote: l.lote!,
          entradas: suyo(ms.entradas),
          salidas: suyo(ms.salidas),
          bajas: suyo(ms.bajas),
          altas: suyo(ms.altas),
        });
      }
    });
    const recorrido = await p95(async (i) => {
      const cn = String(600000 + i * 7);
      const [ms] = await Promise.all([movimientos([cn]), r.registrosDesde()]);
      expect(trazarRecorrido({ cn, lote: `L-${i * 7}-0`, ...ms })!.movimientos.length).toBeGreaterThan(5);
    });
    // Sin lote, el medicamento con más movimientos (FR-007b).
    const completo = await p95(async () => {
      const [ms] = await Promise.all([movimientos(['699999']), r.registrosDesde()]);
      const t = trazarRecorrido({ cn: '699999', lote: null, ...ms })!;
      expect(t.movimientos).toHaveLength(6500);
      expect(t.lotes).toHaveLength(100);
      expect(t.movimientos.filter((m) => m.entradaId)).toHaveLength(6000);
    });
    // Personas destinatarias (specs/036): se piden aparte y descifran las 6.000 ventas del medicamento.
    const destinatarios = await p95(async (i) => {
      const [ms, salidas] = await Promise.all([
        movimientos(['699999']),
        r.salidas('1900-01-01', '2999-12-31', {
          incluirPropietario: true,
          dniCompleto: false,
          cns: ['699999'],
        }),
      ]);
      const t = trazarRecorrido({ cn: '699999', lote: `G-${i}`, ...ms })!;
      const d = destinatariosDe(t.movimientos, salidas);
      expect(d.localizables.entregas).toBeGreaterThan(50);
      expect(d.sinLocalizar.entregas).toBe(0);
    });
    console.warn(
      `p95 destinatarios ${destinatarios.toFixed(0)} ms, búsqueda ${busqueda.toFixed(0)} ms, recorrido ${recorrido.toFixed(0)} ms, medicamento completo ${completo.toFixed(0)} ms`,
    );
    expect(destinatarios).toBeLessThan(3000);
    expect(completo).toBeLessThan(3000);
    expect(busqueda).toBeLessThan(3000);
    expect(recorrido).toBeLessThan(3000);
  }, 180_000);
});
