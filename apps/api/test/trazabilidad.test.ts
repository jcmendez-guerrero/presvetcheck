import { beforeAll, describe, expect, it } from 'vitest';
import { desc, eq, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import {
  accesoApi,
  auditEvent,
  distribuidor,
  entradaImportada,
  filas,
  importacion,
  movimientoJustificacion,
  propietario,
  receta,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  salidaImportada,
  siwebMovimiento,
  usuario,
} from '@mmx/db';
import {
  ACCION_DESTINATARIOS,
  BuscarTrazabilidadResponse,
  DestinatariosResponse,
  Recorrido,
} from '@mmx/shared';
import { buildApp } from '../src/app';
import { api, entorno, sinAuditoria, type Entorno } from './entorno';

/** Trazabilidad por lote (specs/022). Todos los datos son inventados. */
const CN = '570016';
const PERSONAL = ['Propietaria Inventada', '600111222', '12345678Z', '5678', 'Calle Inventada', 'nota libre'];
// Los UUID son aleatorios y a veces contienen '5678' por azar.
const sinIds = (cuerpo: string) => cuerpo.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '');
let E: Entorno;
let recetaId: string;

const buscar = (body: object, u: Parameters<typeof api>[1] = 'dev-empleado') =>
  api(E.app, u, 'POST', '/api/trazabilidad/buscar', body);
const ver = (cn: string, lote: string, u: Parameters<typeof api>[1] = 'dev-empleado', extra = '') =>
  api(E.app, u, 'GET', `/api/trazabilidad/recorrido?cn=${cn}&lote=${encodeURIComponent(lote)}${extra}`);

async function venta(o: {
  cn?: string;
  lote: string;
  unidades: number;
  propietarioId?: string;
  conReceta?: boolean;
  anula?: string;
}) {
  const r = await E.deps.db.execute(sql`
    insert into dispensacion (id, canal, con_receta, cn, nombre_farmaco, lote, unidades, metodo_captura, empleado,
      fecha_venta, receta_id, propietario_id, anula_dispensacion_id)
    values (gen_random_uuid(), 'presencial', ${o.conReceta ?? false}, ${o.cn ?? CN}, 'Med', ${o.lote}, ${o.unidades},
      'manual', 'e', '2025-03-10T10:00:00Z'::timestamptz, ${o.conReceta ? recetaId : null}::uuid,
      ${o.propietarioId ?? null}::uuid, ${o.anula ?? null}::uuid)
    returning id`);
  return filas<{ id: string }>(r)[0]!.id;
}

beforeAll(async () => {
  E = await entorno();
  const db = E.deps.db;
  const c = E.deps.cipher;
  const [dist] = await db.insert(distribuidor).values({ nombre: 'Distribuidora Traza' }).returning();
  const [rec] = await db
    .insert(recepcion)
    .values({ distribuidorId: dist!.id, albaran: 'TZ-1', fechaCompra: '2025-03-02', empleado: 'e' })
    .returning();
  const linea = { recepcionId: rec!.id, cn: CN, nombreFarmaco: 'Med', origenDatos: 'manual', empleado: 'e' };
  await db.insert(recepcionLinea).values([
    { ...linea, numero: 1, lote: 'TZ-A', caducidad: '2027-06-30', unidades: 10 },
    { ...linea, numero: 2, lote: 'TZ/B 1', caducidad: '2027-06-30', unidades: 2 },
  ]);
  await db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, rec!.id));

  const [rx] = await db
    .insert(receta)
    .values({ tipo: 'papel', numero: 'TZ-RX-1', estado: 'CONFIRMADA', creadaPor: 'e' })
    .returning();
  recetaId = rx!.id;
  const [prop] = await db
    .insert(propietario)
    .values({
      nombreEnc: c.encrypt('Propietaria Inventada')!,
      movilEnc: c.encrypt('600111222'),
      dniEnc: c.encrypt('12345678Z'),
      direccionEnc: c.encrypt('Calle Inventada 1'),
    })
    .returning();
  await venta({ lote: 'TZ-A', unidades: 2, conReceta: true, propietarioId: prop!.id });
  await venta({ lote: 'tz-a ', unidades: 1 });
  const anulada = await venta({ lote: 'TZ-A', unidades: 5 });
  await venta({ lote: 'TZ-A', unidades: 5, anula: anulada });
  await venta({ cn: '123456', lote: 'TZ-HUERFANO', unidades: 1 });

  await db.insert(siwebMovimiento).values({
    id: 770001,
    cn: CN,
    variantId: 1,
    quantity: -3,
    batchNumber: 'TZ-A',
    reason: 'manual',
    createdAtSiweb: new Date('2025-03-12T10:00:00Z'),
    leidoAt: new Date('2025-03-12T11:00:00Z'),
  });
  await db.insert(movimientoJustificacion).values({
    movimientoId: 770001,
    tipo: 'MOTIVO',
    motivo: 'ROTURA',
    nota: 'nota libre',
    actor: 'e',
    at: new Date('2025-03-12T12:00:00Z'),
  });
  const [imp] = await db
    .insert(importacion)
    .values({ tipo: 'entradas', fichero: 'a.csv', sha256: 'traza-a', filas: 1, creadaPor: 'e' })
    .returning();
  // Dentro de los 5 años de conservación respecto al reloj de los tests (14/10/2026).
  await db.insert(entradaImportada).values({
    importacionId: imp!.id,
    fila: 1,
    fecha: '2021-11-14',
    distribuidor: 'Proveedor Antiguo',
    nombreFarmaco: 'Med antiguo',
    cn: '123457',
    lote: 'TZ-VIEJO',
    unidades: 1,
  });
  await db.insert(entradaImportada).values({
    importacionId: imp!.id,
    fila: 2,
    fecha: '2022-01-10',
    distribuidor: 'Proveedor Antiguo',
    nombreFarmaco: 'Importado sin lote',
    cn: '123459',
    lote: null,
    unidades: 3,
  });
});

describe('POST /api/trazabilidad/buscar', () => {
  it('encuentra el lote con su saldo y todo el recorrido, no solo lo que coincide', async () => {
    const r = await buscar({ q: 'tz-rx-1' });
    expect(r.status).toBe(200);
    expect(r.res.headers['cache-control']).toBe('no-store');
    const b = BuscarTrazabilidadResponse.parse(r.json);
    expect(b.resultados).toHaveLength(1);
    expect(b.resultados[0]).toMatchObject({
      cn: CN,
      lote: 'TZ-A',
      primerMovimiento: '2025-03-02',
      ultimoMovimiento: '2025-03-12',
      caducidades: ['2027-06-30'],
      saldo: 4,
    });
    expect(b.hayMas).toBe(false);
  });

  it('sin coincidencias: lista vacía y desde cuándo hay registros', async () => {
    const { json } = await buscar({ q: 'no-existe-nada' });
    expect(json).toEqual({ resultados: [], hayMas: false, registrosDesde: '2021-11-14' });
  });

  it.each([
    ['nombre', 'Propietaria Inventada'],
    ['teléfono', '600111222'],
    ['DNI', '12345678Z'],
  ])('no se puede buscar por el %s del propietario (FR-006)', async (_n, q) => {
    expect((await buscar({ q })).json.resultados).toEqual([]);
  });

  it.each([
    ['texto corto', { q: ' a ' }],
    ['sin texto', {}],
    ['fecha final anterior', { q: 'tz', desde: '2025-03-02', hasta: '2025-03-01' }],
    ['fecha que no existe', { q: 'tz', desde: '2025-02-30' }],
  ])('%s → 400', async (_n, body) => {
    expect((await buscar(body)).status).toBe(400);
  });
});

describe('GET /api/trazabilidad/recorrido', () => {
  it('recorrido completo', async () => {
    const r = await ver(CN, ' tz-a');
    expect(r.status).toBe(200);
    expect(r.res.headers['cache-control']).toBe('no-store');
    const t = Recorrido.parse(r.json);
    expect(t.nombre).toMatch(/CLAVUBAY/i);
    expect(t.totales).toEqual({ entradas: 10, salidas: 3, bajas: 3, altas: 0, conFracciones: false });
    expect(t.saldo).toBe(4);
    expect(t.avisos).toEqual([]);
    expect(t.origenes).toMatchObject([{ proveedor: 'Distribuidora Traza', albaran: 'TZ-1', unidades: 10 }]);
    expect(t.movimientos.filter((m) => m.documento).map((m) => m.documento!.tipo)).toEqual([
      'recepcion',
      'receta',
    ]);
    expect(t.movimientos.filter((m) => m.anulado)).toHaveLength(1);
    expect(t.registrosDesde).toBe('2021-11-14');
    expect(t.generado.at).toBe('2026-10-14T10:00:00.000Z');
    expect(t.generado.por).toBeTruthy();
  });

  it('coincide con los registros de entradas, salidas y bajas (SC-004)', async () => {
    const t = Recorrido.parse((await ver(CN, 'TZ-A')).json);
    const sumar = async (tipo: string, col: string) => {
      const url = `/api/registros/${tipo}?desde=2020-01-01&hasta=2026-12-31`;
      const tabla = (await api(E.app, 'dev-empleado', 'GET', url)).json.tablas[0] as {
        columnas: string[];
        filas: (string | number)[][];
      };
      const i = (n: string) => tabla.columnas.indexOf(n);
      return tabla.filas
        .filter((f) => f[i('CÓDIGO NACIONAL')] === CN)
        .filter((f) => String(f[i('LOTE')]).trim().toUpperCase() === 'TZ-A')
        .filter((f) => i('ANULADA (S/N)') < 0 || f[i('ANULADA (S/N)')] === 'N')
        .reduce((s, f) => s + Number(f[i(col)]), 0);
    };
    expect(await sumar('entradas', 'UNIDADES')).toBe(t.totales.entradas);
    expect(await sumar('todas-salidas', 'UNIDADES DISPENSADAS')).toBe(t.totales.salidas);
    expect(await sumar('bajas', 'UNIDADES')).toBe(t.totales.bajas);
  });

  it('sin entrada: lo dice y no supone un proveedor (SC-005)', async () => {
    const t = Recorrido.parse((await ver('123456', 'TZ-HUERFANO')).json);
    expect(t.origenes).toEqual([]);
    expect(t.avisos.map((a) => a.codigo)).toEqual(['SIN_ENTRADA', 'SALDO_NEGATIVO']);
  });

  it('el último movimiento es el más reciente, aunque la anulación vaya junto a su original', async () => {
    const db = E.deps.db;
    const [ret] = await db
      .insert(retirada)
      .values({
        anio: 2025,
        secuencia: 901,
        numero: 'RET-2025-0901',
        fecha: '2025-03-01',
        creadaPor: 'e',
        confirmadaAt: new Date('2025-03-01T10:00:00Z'),
      })
      .returning();
    await db.insert(retiradaLinea).values({
      retiradaId: ret!.id,
      numero: 1,
      cn: '123458',
      nombre: 'Med',
      lote: 'TZ-ANUL',
      caducidad: '2027-01-31',
      unidades: 1,
      motivo: 'CADUCADO',
      origenDatos: 'manual',
      actualizarStock: false,
    });
    await db
      .insert(retiradaAnulacion)
      .values({ retiradaId: ret!.id, motivo: 'x', actor: 'e', at: new Date('2025-03-20T10:00:00Z') });
    await venta({ cn: '123458', lote: 'TZ-ANUL', unidades: 1 });
    const t = Recorrido.parse((await ver('123458', 'TZ-ANUL')).json);
    expect(t.movimientos.map((m) => m.tipo)).toEqual(['baja', 'anulacion_baja', 'salida_presencial']);
    expect((await buscar({ q: 'tz-anul' })).json.resultados).toMatchObject([
      { primerMovimiento: '2025-03-01', ultimoMovimiento: '2025-03-20' },
    ]);
  });

  it('un movimiento de hace 4 años y 11 meses se encuentra (FR-024)', async () => {
    expect((await buscar({ q: 'tz-viejo' })).json.resultados).toHaveLength(1);
    expect((await ver('123457', 'TZ-VIEJO')).json.totales.entradas).toBe(1);
  });

  it('lote con barra y espacio, y código de 7 cifras', async () => {
    expect((await ver(`${CN}9`, 'TZ/B 1')).json).toMatchObject({ cn: CN, lote: 'TZ/B 1', saldo: 2 });
  });

  it('nunca lleva datos del propietario ni notas (FR-019)', async () => {
    const cuerpos = [(await ver(CN, 'TZ-A')).res.body, (await buscar({ q: 'tz-a' })).res.body];
    for (const b of cuerpos) for (const dato of PERSONAL) expect(sinIds(b)).not.toContain(dato);
  });

  it.each([
    ['lote desconocido', CN, 'NO-EXISTE', 404],
    ['código no válido', 'abc', 'TZ-A', 400],
    ['lote en blanco', CN, ' ', 400],
  ])('%s → %i', async (_n, cn, lote, status) => {
    expect((await ver(cn, lote)).status).toBe(status);
  });
});

describe('GET /api/trazabilidad/recorrido sin lote (FR-007b)', () => {
  const todo = (cn: string, extra = '') =>
    api(E.app, 'dev-empleado', 'GET', `/api/trazabilidad/recorrido?cn=${cn}${extra}`);

  it('todos los lotes del medicamento, sin datos del propietario', async () => {
    const r = await todo(`${CN}9`);
    expect(r.status).toBe(200);
    const t = Recorrido.parse(r.json);
    expect(t).toMatchObject({
      cn: CN,
      lote: null,
      totales: { entradas: 12, salidas: 3, bajas: 3 },
      saldo: 6,
    });
    expect(t.lotes.map((l) => l.lote)).toEqual(['TZ-A', 'TZ/B 1']);
    for (const dato of PERSONAL) expect(sinIds(r.res.body)).not.toContain(dato);
  });

  it('una entrada importada sin lote se encuentra y se puede seguir', async () => {
    const { resultados } = (await buscar({ q: 'importado sin lote' })).json;
    expect(resultados).toMatchObject([{ cn: '123459', lote: null, saldo: null }]);
    const t = Recorrido.parse((await todo('123459')).json);
    expect(t.origenes).toMatchObject([{ proveedor: 'Proveedor Antiguo', unidades: 3 }]);
    expect(t.lotes).toMatchObject([{ lote: null, saldo: 3 }]);
  });

  it('Excel con la hoja de lotes y nombre sin lote', async () => {
    const { res } = await todo(CN, '&formato=xlsx');
    expect(res.headers['content-disposition']).toBe(`attachment; filename="trazabilidad-${CN}.xlsx"`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((w) => w.name)).toContain('Lotes');
  });

  it('medicamento sin movimientos → 404; sin código → 400', async () => {
    expect((await todo('999999')).status).toBe(404);
    expect((await todo('')).status).toBe(400);
  });
});

describe('permisos', () => {
  it.each([
    [null, 401],
    ['dev-empleado', 200],
    ['dev-veterinaria', 200],
    ['dev-admin', 200],
  ] as const)('%s → %i', async (u, status) => {
    expect((await buscar({ q: 'tz-a' }, u)).status).toBe(status);
    expect((await ver(CN, 'TZ-A', u)).status).toBe(status);
  });
});

describe('GET /api/trazabilidad/recorrido?formato=xlsx', () => {
  it('mismos totales que la pantalla y sin datos del propietario', async () => {
    const t = Recorrido.parse((await ver(CN, 'TZ-A')).json);
    const { res } = await ver(CN, 'TZ-A', 'dev-empleado', '&formato=xlsx');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['cache-control']).toBe('no-store');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Resumen', 'Entradas', 'Salidas', 'Bajas']);
    const resumen = new Map<unknown, unknown>();
    wb.getWorksheet('Resumen')!.eachRow((r) => void resumen.set(r.getCell(1).value, r.getCell(2).value));
    expect(resumen.get('Entradas (envases)')).toBe(t.totales.entradas);
    expect(resumen.get('Salidas (envases)')).toBe(t.totales.salidas);
    expect(resumen.get('Bajas (envases)')).toBe(t.totales.bajas);
    expect(resumen.get('Saldo según los registros (no es el stock actual)')).toBe(t.saldo);
    const celdas: string[] = [];
    wb.eachSheet((w) => w.eachRow((r) => r.eachCell((c) => void celdas.push(String(c.value)))));
    for (const dato of PERSONAL) expect(celdas.join('|')).not.toContain(dato);
  });

  it('un lote con comillas, barra y salto de línea da un nombre de fichero seguro', async () => {
    const lote = 'X"/\r\nY';
    await venta({ cn: '123458', lote, unidades: 1 });
    const { res } = await ver('123458', lote, 'dev-empleado', '&formato=xlsx');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="trazabilidad-123458-X____Y.xlsx"');
  });
});

describe('persona destinataria (specs/036)', () => {
  const CN_DEST = '123461';
  const LOTE = 'DEST-1';
  const DATOS = [
    'Titular Receta',
    '600000001',
    'Compradora Online',
    '600000002',
    'Persona Importada',
    'Calle Importada 3',
    'Clienta Tienda',
    '600000004',
  ];
  const DNI = ['12345678Z', '5678Z'];
  let ids: Record<'receta' | 'online' | 'importada' | 'tienda' | 'anonima' | 'anulada', string>;

  const pedir = (o: object = {}, u: Parameters<typeof api>[1] = 'dev-empleado', app = E.app) =>
    api(app, u, 'POST', '/api/trazabilidad/destinatarios', { cn: CN_DEST, lote: LOTE, ...o });
  const consultas = (u: Parameters<typeof api>[1] = 'dev-admin', q = 'desde=2026-10-14&hasta=2026-10-14') =>
    api(E.app, u, 'GET', `/api/trazabilidad/destinatarios/consultas?${q}`);
  const apuntes = () =>
    E.h.db
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.accion, ACCION_DESTINATARIOS))
      .orderBy(desc(auditEvent.seq));
  const celdas = async (r: Awaited<ReturnType<typeof api>>) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.res.rawPayload as unknown as ExcelJS.Buffer);
    return JSON.stringify(wb.worksheets.map((w) => w.getSheetValues()));
  };

  beforeAll(async () => {
    const { db, cipher: c } = E.deps;
    const persona = async (nombre: string, movil: string) =>
      (
        await db
          .insert(propietario)
          .values({
            nombreEnc: c.encrypt(nombre),
            movilEnc: c.encrypt(movil),
            dniEnc: c.encrypt('12345678Z'),
          })
          .returning()
      )[0]!.id;
    const [rx] = await db
      .insert(receta)
      .values({
        tipo: 'papel',
        numero: 'DEST-RX',
        estado: 'CONFIRMADA',
        creadaPor: 'e',
        rega: 'ES123456789012',
        confirmacion: {
          _cifrado: true,
          titular: {
            nombre: c.encrypt('Titular Receta'),
            telefono: c.encrypt('600000001'),
            dni: c.encrypt('12345678Z'),
            direccion: c.encrypt('Calle Receta 1'),
          },
        } as never,
      })
      .returning();
    const vender = (o: { unidades?: number; propietarioId?: string; anula?: string } = {}) =>
      venta({ cn: CN_DEST, lote: LOTE, unidades: 1, ...o });
    const conReceta = await vender({ unidades: 2 });
    const online = await vender({ propietarioId: await persona('Compradora Online', '600000002') });
    // `dispensacion` no admite cambios: se ajusta con los disparadores apagados.
    await db.execute(sql`alter table dispensacion disable trigger user`);
    await db.execute(
      sql`update dispensacion set con_receta = true, receta_id = ${rx!.id}::uuid where id = ${conReceta}::uuid`,
    );
    await db.execute(sql`update dispensacion set canal = 'online' where id = ${online}::uuid`);
    await db.execute(sql`alter table dispensacion enable trigger user`);
    const tienda = await vender({ propietarioId: await persona('Clienta Tienda', '600000004') });
    const anonima = await vender();
    const anulada = await vender({ propietarioId: await persona('Clienta Anulada', '600000005') });
    await vender({ propietarioId: await persona('Clienta Anulada', '600000005'), anula: anulada });
    const [imp] = await db
      .insert(importacion)
      .values({ tipo: 'salidas', fichero: 's.csv', sha256: 'dest', filas: 1, creadaPor: 'e' })
      .returning();
    const [importada] = await db
      .insert(salidaImportada)
      .values({
        importacionId: imp!.id,
        fila: 1,
        fecha: '2025-01-10',
        plantilla: 'A',
        nombreFarmaco: 'Med',
        cn: CN_DEST,
        lote: LOTE,
        unidades: 1,
        propietarioNombreEnc: c.encrypt('Persona Importada'),
        propietarioDireccionEnc: c.encrypt('Calle Importada 3'),
      })
      .returning();
    ids = { receta: conReceta, online, importada: importada!.id, tienda, anonima, anulada };
  });

  it.each(['pantalla', 'lista', 'informe'])(
    'uso %s: queda en el rastro de acceso (specs/028)',
    async (uso) => {
      const rastro = () => E.h.db.select().from(accesoApi).where(eq(accesoApi.datosTitular, true));
      const antes = (await rastro()).length;
      expect((await pedir({ uso })).status).toBe(200);
      expect(await rastro()).toHaveLength(antes + 1);
    },
  );

  it('cada entrega con su persona, sin DNI, y un apunte sin datos personales', async () => {
    const antes = (await apuntes()).length;
    const r = await pedir({ lote: ' dest-1' });
    expect(r.status).toBe(200);
    expect(r.res.headers['cache-control']).toBe('no-store');
    const b = DestinatariosResponse.parse(r.json);
    expect(b.destinatarios).toEqual({
      [ids.receta]: {
        nombre: 'Titular Receta',
        telefono: '600000001',
        direccion: null,
        rega: 'ES123456789012',
        borrable: false,
      },
      [ids.online]: {
        nombre: 'Compradora Online',
        telefono: '600000002',
        direccion: null,
        rega: null,
        borrable: false,
      },
      [ids.importada]: {
        nombre: 'Persona Importada',
        telefono: null,
        direccion: 'Calle Importada 3',
        rega: null,
        borrable: false,
      },
      [ids.tienda]: {
        nombre: 'Clienta Tienda',
        telefono: '600000004',
        direccion: null,
        rega: null,
        borrable: true,
      },
      [ids.anulada]: expect.objectContaining({ nombre: 'Clienta Anulada' }),
    });
    expect(b.localizables).toEqual({ entregas: 4, unidades: 5, conFracciones: false });
    expect(b.sinLocalizar).toEqual({ entregas: 1, unidades: 1, conFracciones: false });
    for (const x of DNI) expect(sinIds(r.res.body)).not.toContain(x);

    const [a, ...resto] = await apuntes();
    expect(resto).toHaveLength(antes);
    expect(a).toMatchObject({
      actor: 'dev-empleado',
      entidad: 'lote',
      entidadId: null,
      despues: { cn: CN_DEST, lote: LOTE, uso: 'pantalla', entregas: 5 },
    });
    for (const x of DATOS) expect(JSON.stringify(a)).not.toContain(x);
  });

  it.each([
    [null, 401],
    ['dev-empleado', 200],
    ['dev-veterinaria', 200],
    ['dev-admin', 200],
  ] as const)('%s → %i', async (u, status) => {
    expect((await pedir({}, u)).status).toBe(status);
  });

  it('un usuario sin ningún rol no entra', async () => {
    const app = await buildApp({
      deps: {
        ...E.deps,
        config: { ...E.deps.config, AUTH_MODE: 'entra', ENTRA_CLIENT_ID: 'c' } as typeof E.deps.config,
      },
      auth: {
        verificar: async () => ({ oid: 'sin-rol', name: 'Sin Rol', azp: 'c', scp: 'acceso', roles: [] }),
      },
    });
    const r = await app.inject({
      method: 'POST',
      url: '/api/trazabilidad/destinatarios',
      headers: { authorization: 'Bearer x' },
      payload: { cn: CN_DEST, lote: LOTE },
    });
    expect(r.statusCode).toBe(403);
    await app.close();
  });

  it.each([
    ['sin lote', { lote: undefined }, 400],
    ['lote en blanco', { lote: ' ' }, 400],
    ['uso desconocido', { uso: 'otro' }, 400],
    ['lote sin movimientos', { lote: 'NO-EXISTE' }, 404],
  ])('%s → sin apunte', async (_n, o, status) => {
    const antes = (await apuntes()).length;
    expect((await pedir(o)).status).toBe(status);
    expect(await apuntes()).toHaveLength(antes);
  });

  it('el recorrido, la búsqueda y el Excel normal siguen sin datos personales', async () => {
    const xlsx = await ver(CN_DEST, LOTE, 'dev-empleado', '&formato=xlsx');
    const textos = [
      (await ver(CN_DEST, LOTE)).res.body,
      (await buscar({ q: LOTE })).res.body,
      await celdas(xlsx),
    ];
    for (const t of textos) for (const x of DATOS) expect(t).not.toContain(x);
    expect((await buscar({ q: 'Clienta Tienda' })).json.resultados).toEqual([]);
  });

  it('lista de personas a avisar: las vigentes, sin DNI', async () => {
    const r = await pedir({ uso: 'lista' });
    expect(r.res.headers['content-disposition']).toBe(
      `attachment; filename="avisar-${CN_DEST}-${LOTE}.xlsx"`,
    );
    expect(r.res.headers['cache-control']).toBe('no-store');
    const t = await celdas(r);
    for (const x of [...DATOS, 'Persona no identificada']) expect(t).toContain(x);
    for (const x of ['Clienta Anulada', ...DNI]) expect(sinIds(t)).not.toContain(x);
    expect((await apuntes())[0]!.despues).toMatchObject({ uso: 'lista', entregas: 5 });
  });

  it('informe con destinatarios e impresión: con su apunte y sin DNI', async () => {
    const r = await pedir({ uso: 'informe' });
    expect(r.res.headers['content-disposition']).toBe(
      `attachment; filename="trazabilidad-${CN_DEST}-${LOTE}-destinatarios.xlsx"`,
    );
    const t = await celdas(r);
    for (const x of [...DATOS, 'Contiene datos personales']) expect(t).toContain(x);
    for (const x of DNI) expect(sinIds(t)).not.toContain(x);
    expect((await apuntes())[0]!.despues).toMatchObject({ uso: 'informe' });
    expect((await pedir({ uso: 'impreso' })).status).toBe(200);
    expect((await apuntes())[0]!.despues).toMatchObject({ uso: 'impreso' });
  });

  it('si el apunte falla, ningún uso entrega datos, ni en la respuesta ni en los registros técnicos', async () => {
    const lineas: string[] = [];
    const app = await buildApp({ deps: E.deps, logger: { write: (l) => void lineas.push(l) } });
    await sinAuditoria(E, async () => {
      for (const uso of ['pantalla', 'lista', 'informe', 'impreso']) {
        const r = await pedir({ uso }, 'dev-empleado', app);
        expect(r.status).toBe(500);
        for (const x of DATOS) expect(r.res.body).not.toContain(x);
      }
    });
    await app.close();
    const log = lineas.join('');
    expect(log).toContain('error no controlado');
    for (const x of DATOS) expect(log).not.toContain(x);
  });

  it('consultas: quién, qué y cuándo, de la más reciente a la más antigua', async () => {
    await pedir({}, 'dev-veterinaria');
    await pedir({ uso: 'lista' });
    const r = await consultas();
    expect(r.status).toBe(200);
    expect(r.res.headers['cache-control']).toBe('no-store');
    expect(r.json.consultas.slice(0, 2)).toEqual([
      {
        at: '2026-10-14T10:00:00.000Z',
        nombre: 'Empleada de prueba',
        accion: 'lista',
        cn: CN_DEST,
        lote: LOTE,
        entregas: 5,
      },
      expect.objectContaining({ nombre: 'Veterinaria responsable de prueba', accion: 'pantalla' }),
    ]);
    for (const x of DATOS) expect(r.res.body).not.toContain(x);
    // Sin nombre guardado (la purga lo elimina a los 5 años), el identificador.
    await E.h.db.delete(usuario).where(eq(usuario.entraOid, 'dev-empleado'));
    expect((await consultas()).json.consultas[0].nombre).toBe('dev-empleado');
    expect((await consultas('dev-veterinaria')).status).toBe(200);
    expect((await consultas('dev-empleado')).status).toBe(403);
    expect((await consultas(null)).status).toBe(401);
    expect((await consultas('dev-admin', 'desde=2026-10-13&hasta=2026-10-13')).json.consultas).toEqual([]);
    expect((await consultas('dev-admin', '')).status).toBe(400);
  });
});
