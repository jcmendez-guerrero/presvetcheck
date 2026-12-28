import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import {
  auditEvent,
  dispensacion,
  distribuidor,
  establecimiento,
  importacion,
  informeAnual,
  informeAnualPreparacion,
  movimientoJustificacion,
  outbox,
  propietario,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaLinea,
  salidaImportada,
  siwebMovimiento,
} from '@mmx/db';
import { fixedClock } from '@mmx/domain';
import { InformeAnual, type LineaInforme } from '@mmx/shared';
import type { LineaInventario } from '@mmx/siweb';
import { CLOCK, api, entorno, type Entorno } from './entorno';

/** Informe anual de existencias (specs/030). 2023 es solo de estas pruebas; todo es inventado. */
let E: Entorno;
const URL = '/api/informe-anual';
const pedir = (
  metodo: 'GET' | 'PATCH' | 'PUT' | 'POST' | 'DELETE',
  ruta: string,
  body?: unknown,
  u: Parameters<typeof api>[1] = 'dev-veterinaria',
  e = E,
) => api(e.app, u, metodo, `${URL}/${ruta}`, body);
const ver = async (anio: number, e = E) =>
  InformeAnual.parse((await pedir('GET', String(anio), undefined, 'dev-veterinaria', e)).json);
const auditoria = (accion: string) =>
  E.h.db.select().from(auditEvent).where(eq(auditEvent.accion, accion)).orderBy(desc(auditEvent.seq));
const ESTABLECIMIENTO = {
  nombre: 'Tienda Inventada',
  nif: 'X0000000T',
  direccion: 'Calle Falsa 1',
  poblacion: 'Villa Inventada',
};

const dia = (d: string) => new Date(`2023-${d}T10:00:00Z`);

beforeAll(async () => {
  E = await entorno({ config: { ENTRY_CUTOVER_DATE: '2023-03-01' } });
  const { db } = E.h;
  const [dist] = await db.select().from(distribuidor).limit(1);
  const [rec] = await db
    .insert(recepcion)
    .values({ distribuidorId: dist!.id, fechaCompra: '2023-02-01', empleado: 'e' })
    .returning();
  await db.insert(recepcionLinea).values({
    recepcionId: rec!.id,
    numero: 1,
    cn: '570016',
    nombreFarmaco: 'X',
    lote: 'L1',
    caducidad: '2025-01-31',
    unidades: 150,
    origenDatos: 'manual',
    empleado: 'e',
  });
  await db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, rec!.id));
  const [p] = await db
    .insert(propietario)
    .values({ nombreEnc: E.deps.cipher.encrypt('ZZTITULAR'), movilEnc: E.deps.cipher.encrypt('699887766') })
    .returning();
  const [venta] = await db
    .insert(dispensacion)
    .values({
      canal: 'presencial',
      conReceta: false,
      cn: '570016',
      nombreFarmaco: 'X',
      lote: 'L1',
      unidades: 40,
      metodoCaptura: 'manual',
      empleado: 'e',
      fechaVenta: dia('04-01'),
      propietarioId: p!.id,
    })
    .returning();
  const [ret] = await db
    .insert(retirada)
    .values({
      anio: 2023,
      secuencia: 1,
      numero: 'RET-2023-0001',
      fecha: '2023-05-01',
      creadaPor: 'e',
      confirmadaAt: dia('05-01'),
    })
    .returning();
  await db.insert(retiradaLinea).values(
    (
      [
        ['CADUCADO', 3],
        ['ROTURA', 2],
        ['ALERTA_SANITARIA', 1],
        ['DEVOLUCION_PROVEEDOR', 4],
      ] as const
    ).map(([motivo, unidades], i) => ({
      retiradaId: ret!.id,
      numero: i + 1,
      cn: '570016',
      nombre: 'X',
      lote: 'L1',
      caducidad: '2025-01-31',
      unidades,
      motivo,
      referenciaAlerta: 'ALERTA-1',
      proveedorTexto: 'Proveedor',
      origenDatos: 'manual',
      actualizarStock: false,
    })),
  );
  const mov = {
    variantId: 1,
    cn: '570016',
    reason: 'manual',
    batchNumber: 'L1',
    createdAtSiweb: dia('06-01'),
    leidoAt: dia('06-01'),
  };
  await db.insert(siwebMovimiento).values([
    { ...mov, id: 970001, quantity: 1 },
    { ...mov, id: 970002, quantity: -1 },
  ]);
  await db.insert(movimientoJustificacion).values({
    movimientoId: 970001,
    tipo: 'MOTIVO',
    motivo: 'DEVOLUCION_CLIENTE',
    nota: 'nota de prueba',
    dispensacionId: venta!.id,
    actor: 'e',
    at: dia('06-02'),
  });
});

describe('informe anual (specs/030)', () => {
  it.each([
    ['GET', '2023', undefined],
    ['PATCH', '2023', { explicacion: 'x', explicacionDiferencia: 1 }],
    ['PUT', 'establecimiento', ESTABLECIMIENTO],
    ['GET', '2023/versiones/1', undefined],
    ['POST', '2023/lista', {}],
    ['GET', '2023/lineas', undefined],
    [
      'POST',
      '2023/lineas',
      { cn: '570016', lote: 'A', caducidad: '2027-01-31', unidades: 1, motivo: 'ROTURA' },
    ],
    [
      'POST',
      '2023/lineas/00000000-0000-4000-8000-000000000001/confirmar',
      { lote: 'A', caducidad: '2027-01-31', unidades: 1 },
    ],
    ['DELETE', '2023/lineas/00000000-0000-4000-8000-000000000001', undefined],
    ['POST', '2023/terminar', {}],
    ['POST', '2023/reabrir', { motivo: 'Falta un lote' }],
    ['POST', '2023/definitivo', { huella: 'a'.repeat(64) }],
  ] as const)('%s %s: 401 sin usuario y 403 para empleado', async (metodo, ruta, body) => {
    expect((await pedir(metodo, ruta, body, null)).status).toBe(401);
    expect((await pedir(metodo, ruta, body, 'dev-empleado')).status).toBe(403);
  });

  it.each(['2027', '0999', '23', '20233', 'abcd'])('año no válido: %s → 400', async (anio) => {
    expect((await pedir('GET', anio)).status).toBe(400);
    expect((await pedir('PATCH', anio, { explicacion: 'x', explicacionDiferencia: 1 })).status).toBe(400);
  });

  it('cifras de la historia 1, sin guardar nada, sin caché y sin datos del titular', async () => {
    const r = await pedir('GET', '2023');
    expect(r.status).toBe(200);
    expect(r.res.headers['cache-control']).toBe('no-store');
    expect(r.json).toMatchObject({
      anio: 2023,
      anioTerminado: true,
      establecimiento: null,
      iniciales: { valor: 0, origen: 'primer_informe', motivo: null },
      calculo: {
        balance: { iniciales: 0, entradas: 150, salidas: 50, total: 100 },
        noConformes: {
          caducados: 3,
          rotos: 2,
          retiradosMercado: 1,
          devolucionesProveedor: 4,
          errorDispensacion: 1,
          total: 11,
        },
      },
      confirmacion: { listaEstado: 'sin_lista', existencias: null },
      diferencia: null,
      faltaParaDefinitivo: ['ESTABLECIMIENTO', 'CONFIRMACION'],
    });
    expect(r.res.body).not.toMatch(/ZZTITULAR|699887766/);
    expect(await E.h.db.select().from(informeAnualPreparacion)).toEqual([]);
  });

  it('avisa de registros incompletos y de los movimientos sin confirmar o no leídos', async () => {
    const i = await ver(2023);
    expect(i.calculo.avisos).toEqual([
      { codigo: 'REGISTROS_INCOMPLETOS', fecha: '2023-02-01' },
      { codigo: 'MOVIMIENTOS_SIN_CONFIRMAR', cantidad: 1 },
      { codigo: 'MOVIMIENTOS_NO_LEIDOS', fecha: '2023-03-01' },
    ]);
    expect(i.movimientosSinConfirmar).toEqual([
      expect.objectContaining({ id: 970002, fecha: '2023-06-01', cn: '570016', lote: 'L1', unidades: -1 }),
    ]);
    // Vinculado a una salida importada deja de avisar; al anular la importación vuelve a avisar (specs/035).
    const [imp] = await E.h.db
      .insert(importacion)
      .values({ tipo: 'salidas', fichero: 'x.csv', sha256: '035', filas: 1, creadaPor: 'e' })
      .returning();
    const [s] = await E.h.db
      .insert(salidaImportada)
      .values({
        importacionId: imp!.id,
        fila: 2,
        fecha: '2023-06-01',
        plantilla: 'A',
        nombreFarmaco: 'X',
        cn: '570016',
        unidades: 1,
      })
      .returning();
    const conImportada = await ver(2023);
    const v = await api(E.app, 'dev-veterinaria', 'POST', '/api/movimientos-siweb/970002/justificar', {
      tipo: 'VINCULO_SALIDA_IMPORTADA',
      salidaImportadaId: s!.id,
      nota: 'Venta importada',
    });
    expect(v.status).toBe(200);
    const vinculado = await ver(2023);
    expect(vinculado.movimientosSinConfirmar).toEqual([]);
    expect(vinculado.calculo.avisos).not.toContainEqual(
      expect.objectContaining({ codigo: 'MOVIMIENTOS_SIN_CONFIRMAR' }),
    );
    expect(vinculado.calculo.balance).toEqual(conImportada.calculo.balance);
    await E.h.db
      .update(importacion)
      .set({ anuladaAt: dia('07-01') })
      .where(eq(importacion.id, imp!.id));
    expect((await ver(2023)).calculo.avisos).toContainEqual({
      codigo: 'MOVIMIENTOS_SIN_CONFIRMAR',
      cantidad: 1,
    });
    // Al confirmarlo cuenta y deja de avisar (historia 1, escenario 6).
    const j = await api(E.app, 'dev-veterinaria', 'POST', '/api/movimientos-siweb/970002/justificar', {
      tipo: 'MOTIVO',
      motivo: 'ROTURA',
      nota: 'Caja rota',
    });
    expect(j.status).toBe(200);
    const despues = await ver(2023);
    expect(despues.calculo.balance.salidas).toBe(51);
    expect(despues.calculo.noConformes.rotos).toBe(3);
    expect(despues.movimientosSinConfirmar).toEqual([]);
    expect(despues.huella).not.toBe(i.huella);
  });

  it('sin fecha de corte avisa de que no se leen los movimientos; el año en curso no ha terminado', async () => {
    const i = await ver(2026, await entorno());
    expect(i.calculo.avisos).toContainEqual({ codigo: 'MOVIMIENTOS_NO_LEIDOS' });
    expect(i.anioTerminado).toBe(false);
    expect(i.faltaParaDefinitivo).toContain('ANIO_SIN_TERMINAR');
  });

  it('las existencias iniciales solo cambian con motivo, y queda en la auditoría', async () => {
    for (const body of [
      { iniciales: 5 },
      { iniciales: 5, inicialesMotivo: null },
      { inicialesMotivo: 'solo' },
      {},
    ])
      expect((await pedir('PATCH', '2022', body)).status).toBe(400);
    const r = await pedir('PATCH', '2022', { iniciales: 5, inicialesMotivo: 'Recuento anterior' });
    expect(r.status).toBe(200);
    expect(r.json.iniciales).toEqual({ valor: 5, origen: 'manual', motivo: 'Recuento anterior' });
    expect(r.json.calculo.balance).toMatchObject({ iniciales: 5, total: 5 });
    // La explicación se guarda aparte y no toca lo anterior.
    const e = await pedir('PATCH', '2022', { explicacion: ' Faltan dos ', explicacionDiferencia: -2 });
    expect(e.json).toMatchObject({ explicacion: 'Faltan dos', iniciales: { valor: 5 } });
    const v = await pedir('PATCH', '2022', { iniciales: null, inicialesMotivo: null });
    expect(v.json).toMatchObject({
      explicacion: 'Faltan dos',
      iniciales: { valor: 0, origen: 'primer_informe' },
    });
    // Un DNI escrito por error se tapa antes de guardarlo (specs/023, FR-012).
    const dni = await pedir('PATCH', '2022', {
      iniciales: 5,
      inicialesMotivo: 'Lo dijo 12345678Z',
      explicacion: 'Lo tiene 12345678Z',
      explicacionDiferencia: -2,
    });
    expect(dni.json).toMatchObject({ explicacion: 'Lo tiene ****', iniciales: { motivo: 'Lo dijo ****' } });
    await pedir('PATCH', '2022', { iniciales: null, inicialesMotivo: null });
    // 2022 está empezado y no es definitivo: 2023 lo avisa.
    expect((await ver(2023)).calculo.avisos).toContainEqual({ codigo: 'ANIO_ANTERIOR_SIN_CERRAR' });
    const a = await auditoria('informe_anual_iniciales');
    expect(a.map((x) => [x.entidadId, x.antes, x.despues])).toEqual([
      ['2022', { iniciales: 5 }, { iniciales: null, motivo: null }],
      ['2022', { iniciales: null }, { iniciales: 5, motivo: 'Lo dijo ****' }],
      ['2022', { iniciales: 5 }, { iniciales: null, motivo: null }],
      ['2022', { iniciales: null }, { iniciales: 5, motivo: 'Recuento anterior' }],
    ]);
  });

  it('el establecimiento se guarda una vez y la auditoría no lleva sus valores', async () => {
    expect((await pedir('PUT', 'establecimiento', { ...ESTABLECIMIENTO, nif: ' ' })).status).toBe(400);
    expect((await pedir('PUT', 'establecimiento', ESTABLECIMIENTO)).status).toBe(204);
    expect((await pedir('PUT', 'establecimiento', { ...ESTABLECIMIENTO, nif: 'X1111111T' })).status).toBe(
      204,
    );
    const i = await ver(2023);
    expect(i.establecimiento).toEqual({ ...ESTABLECIMIENTO, nif: 'X1111111T' });
    expect(i.faltaParaDefinitivo).toEqual(['CONFIRMACION']);
    expect(await E.h.db.select().from(establecimiento)).toHaveLength(1);
    const a = await auditoria('establecimiento_modificar');
    expect(a.map((x) => x.despues)).toEqual([{ campos: ['nif'] }, { campos: Object.keys(ESTABLECIMIENTO) }]);
    const todo = JSON.stringify(
      await E.h.db
        .select()
        .from(auditEvent)
        .where(inArray(auditEvent.accion, ['establecimiento_modificar'])),
    );
    expect(todo).not.toMatch(/0000000T|1111111T|Inventad|Falsa/);
  });
});

const lote = (o: Partial<LineaInventario>): LineaInventario => ({
  variantId: 1,
  cn: '570016',
  nombre: 'Siweb',
  lote: 'A',
  caducidad: '2027-01-31',
  unidades: 5,
  ...o,
});
const lineas = async (anio: number): Promise<LineaInforme[]> =>
  (await pedir('GET', `${anio}/lineas`)).json.lineas;
const de = async (anio: number, l: string) =>
  (await lineas(anio)).filter((x) => (x.loteSiweb ?? x.lote) === l);
/** Trae la lista y espera a que acabe. */
async function traer(anio: number, inv: LineaInventario[] | (() => Promise<never>), omitidos = 0) {
  E.deps.inventario = typeof inv === 'function' ? inv : async () => ({ lineas: inv, omitidos });
  const r = await pedir('POST', `${anio}/lista`);
  expect(r.status).toBe(202);
  await vi.waitFor(async () => expect((await ver(anio)).confirmacion.listaEstado).not.toBe('leyendo'));
  return (await ver(anio)).confirmacion;
}
const confirmar = (anio: number, l: LineaInforme, cambios: object = {}) =>
  pedir('POST', `${anio}/lineas/${l.id}/confirmar`, {
    lote: l.lote ?? l.loteSiweb,
    caducidad: l.caducidad ?? l.caducidadSiweb ?? '2027-01-31',
    unidades: l.unidadesSiweb,
    ...cambios,
  });
const codigo = (r: { json: { error?: { code: string } } }) => r.json.error?.code;
const vender = (l: string, unidades: number, dia: string) =>
  E.h.db.insert(dispensacion).values({
    canal: 'presencial',
    conReceta: false,
    cn: '570016',
    nombreFarmaco: 'X',
    lote: l,
    unidades,
    metodoCaptura: 'manual',
    empleado: 'e',
    fechaVenta: new Date(`${dia}T10:00:00Z`),
  });

describe('confirmación de existencias (specs/030, historia 2)', () => {
  const A = lote({});
  const B = lote({ lote: 'B', unidades: 10 });
  const L1 = lote({ lote: 'L1', caducidad: '2025-01-31', unidades: 99 });
  afterEach(() => {
    E.deps.clock = CLOCK;
  });

  it('trae la lista en segundo plano, una sola vez a la vez, y un fallo no la borra', async () => {
    let soltar = () => {};
    let veces = 0;
    E.deps.inventario = () =>
      new Promise((r) => {
        veces++;
        soltar = () => r({ lineas: [A, B], omitidos: 12 });
      });
    for (let i = 0; i < 2; i++) {
      const r = await pedir('POST', '2025/lista');
      expect([r.status, r.json]).toEqual([202, { listaEstado: 'leyendo' }]);
    }
    expect((await ver(2025)).confirmacion.listaEstado).toBe('leyendo');
    expect(veces).toBe(1);
    soltar();
    await vi.waitFor(async () => expect((await ver(2025)).confirmacion.listaEstado).toBe('completa'));
    expect((await ver(2025)).confirmacion).toMatchObject({ total: 3, confirmadas: 0, listaOmitidos: 12 });

    const c = await traer(2025, async () => Promise.reject(new Error('Siweb360 no responde')));
    expect(c).toMatchObject({ listaEstado: 'error', total: 3 });
    expect(codigo(await pedir('POST', '2025/terminar'))).toBe('INFORME_LISTA_SIN_ACTUALIZAR');
  });

  it('una lectura de más de 15 minutos se da por perdida y su resultado no se guarda', async () => {
    let tarde = () => {};
    E.deps.inventario = () =>
      new Promise((r) => {
        tarde = () => r({ lineas: [lote({ lote: 'TARDE' })], omitidos: 0 });
      });
    await pedir('POST', '2025/lista');
    E.deps.clock = fixedClock('2026-10-14T10:16:00Z');
    expect((await ver(2025)).confirmacion.listaEstado).toBe('error');
    await traer(2025, [A, B]);
    tarde();
    await new Promise((r) => setTimeout(r, 50));
    expect(await de(2025, 'TARDE')).toEqual([]);
  });

  it('un lote con saldo que no está en Siweb360 sale con 0, con la caducidad de su entrada', async () => {
    expect(await de(2025, 'L1')).toEqual([
      expect.objectContaining({
        origen: 'registro',
        unidadesSiweb: 0,
        saldoRegistro: 99,
        saldoIncompleto: false,
        caducidad: '2025-01-31',
        estado: 'sin_confirmar',
      }),
    ]);
  });

  it('una cantidad distinta exige motivo, y «Otro», una nota; la que coincide, no', async () => {
    const [a] = await de(2025, 'A');
    const [b] = await de(2025, 'B');
    const ok = await confirmar(2025, b!, { motivo: 'OTRO' });
    expect(ok.json).toMatchObject({ estado: 'confirmada', unidadesCierre: 10, motivo: null });
    expect(codigo(await confirmar(2025, a!, { unidades: 3 }))).toBe('INFORME_JUSTIFICACION_OBLIGATORIA');
    expect(codigo(await confirmar(2025, a!, { unidades: 3, motivo: 'OTRO', nota: ' ' }))).toBe(
      'INFORME_JUSTIFICACION_OBLIGATORIA',
    );
    expect((await confirmar(2025, a!, { cn: '570017' })).status).toBe(400);
    // Un código de barras leído en el campo de las unidades.
    expect((await confirmar(2025, a!, { unidades: 8413000065504, motivo: 'CADUCADO' })).status).toBe(400);
    const conDni = await confirmar(2025, a!, { unidades: 3, motivo: 'OTRO', nota: 'La tiene 12345678Z' });
    expect(conDni.json.nota).toBe('La tiene ****');
    const r = await confirmar(2025, a!, { unidades: 3, motivo: 'CADUCADO' });
    expect(r.json).toMatchObject({
      unidadesCierre: 3,
      motivo: 'CADUCADO',
      confirmadaPor: expect.any(String),
    });
    const [l1] = await de(2025, 'L1');
    expect((await confirmar(2025, l1!, { lote: 'OTRO-LOTE' })).status).toBe(400);
    expect((await confirmar(2025, l1!)).status).toBe(200);
    // Justificar no cambia las cifras del informe (FR-019).
    expect((await ver(2025)).calculo.noConformes.caducados).toBe(0);
  });

  it('actualizar la lista no toca lo confirmado: una venta registrada no obliga a revisar, una bajada sin registro sí', async () => {
    await vender('B', 2, '2026-01-02');
    await traer(2025, [A, { ...B, unidades: 8 }]);
    const [b] = await de(2025, 'B');
    expect(b).toMatchObject({ estado: 'confirmada', unidades: 10, unidadesSiweb: 8, ajusteLista: 2 });
    expect(
      (
        await traer(2025, [
          { ...A, unidades: 4 },
          { ...B, unidades: 8 },
        ])
      ).porRevisar,
    ).toBe(1);
    const [a] = await de(2025, 'A');
    expect(a).toMatchObject({ estado: 'por_revisar', unidades: 3, motivo: 'CADUCADO', unidadesCierre: 3 });
    await traer(2025, [A, { ...B, unidades: 8 }]);
    expect((await de(2025, 'A'))[0]!.estado).toBe('confirmada');
    // Contadas 8 en enero, eran 10 a 31 de diciembre.
    expect((await confirmar(2025, b!, { unidades: 8 })).json).toMatchObject({
      ajuste: 2,
      unidadesCierre: 10,
      motivo: null,
    });
  });

  it('un lote vendido entero en enero sigue saliendo: estaba el 31 de diciembre', async () => {
    const { db } = E.h;
    const [r] = await db.select().from(recepcion).limit(1);
    const [otra] = await db
      .insert(recepcion)
      .values({ distribuidorId: r!.distribuidorId, fechaCompra: '2025-12-01', empleado: 'e' })
      .returning();
    await db.insert(recepcionLinea).values({
      recepcionId: otra!.id,
      numero: 1,
      cn: '570016',
      nombreFarmaco: 'X',
      lote: 'V',
      caducidad: '2028-01-31',
      unidades: 4,
      origenDatos: 'manual',
      empleado: 'e',
    });
    await db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, otra!.id));
    await vender('V', 4, '2026-01-05');
    await traer(2025, [A, { ...B, unidades: 8 }]);
    const [v] = await de(2025, 'V');
    expect(v).toMatchObject({ unidadesSiweb: 0, saldoRegistro: 0, ajusteLista: 4 });
    expect((await confirmar(2025, v!)).json).toMatchObject({ unidades: 0, unidadesCierre: 4, motivo: null });
  });

  it('el ajuste de un lote con dos caducidades cuenta una sola vez', async () => {
    const doble = [A, { ...B, unidades: 7 }, { ...B, caducidad: '2027-02-28', unidades: 1 }];
    await traer(2025, doble);
    expect((await de(2025, 'B')).reduce((n, l) => n + l.ajusteLista, 0)).toBe(2);
    await traer(2025, [A, { ...B, unidades: 8 }]);
    expect(await de(2025, 'B')).toHaveLength(1);
  });

  it('un lote añadido a mano que aparece después en Siweb360 es la misma línea', async () => {
    const nuevo = {
      cn: '570017',
      lote: 'M',
      caducidad: '2027-03-31',
      unidades: 2,
      motivo: 'REVISION_INVENTARIO',
      nota: 'Lo contó 12345678Z',
    };
    expect((await pedir('POST', '2025/lineas', { ...nuevo, cn: '000000' })).status).toBe(400);
    const r = await pedir('POST', '2025/lineas', nuevo);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ origen: 'manual', estado: 'confirmada', unidadesCierre: 2 });
    expect(r.json.nota).toBe('Lo contó ****');
    expect((await pedir('POST', '2025/lineas', { ...nuevo, lote: ' m ' })).status).toBe(409);
    await traer(2025, [
      A,
      { ...B, unidades: 8 },
      lote({ cn: '570017', lote: 'M', caducidad: '2027-03-31', unidades: 2 }),
    ]);
    expect(await de(2025, 'M')).toEqual([
      expect.objectContaining({ id: r.json.id, unidadesSiweb: 2, estado: 'por_revisar', unidades: 2 }),
    ]);
    // Ya no se puede quitar; al desaparecer de Siweb360, sí. Los demás, nunca.
    expect((await pedir('DELETE', `2025/lineas/${r.json.id}`)).status).toBe(409);
    await traer(2025, [A, { ...B, unidades: 8 }]);
    expect((await pedir('DELETE', `2025/lineas/${(await de(2025, 'A'))[0]!.id}`)).status).toBe(409);
    expect((await pedir('DELETE', `2025/lineas/${r.json.id}`)).status).toBe(204);
  });

  it('un producto sin relacionar pide el código nacional o decir que no es un medicamento, que no suma', async () => {
    const x = lote({ variantId: 7, cn: null, lote: 'B', caducidad: null, unidades: 3 });
    const pienso = lote({ variantId: 8, cn: null, lote: null, caducidad: null, unidades: 50 });
    await traer(2025, [A, { ...B, unidades: 8 }, x, pienso]);
    const [sinCn] = (await lineas(2025)).filter((l) => l.unidadesSiweb === 3);
    expect(sinCn).toMatchObject({ aviso: 'SIN_RELACIONAR', cn: null });
    expect((await confirmar(2025, sinCn!, { caducidad: '2027-05-31' })).status).toBe(400);
    const r = await confirmar(2025, sinCn!, {
      cn: '5700178',
      lote: 'P',
      caducidad: '2027-05-31',
      motivo: 'REVISION_LOTE',
    });
    expect(r.json).toMatchObject({ cn: '570017', unidadesCierre: 3, estado: 'confirmada' });
    const [p] = (await lineas(2025)).filter((l) => l.unidadesSiweb === 50);
    const no = await pedir('POST', `2025/lineas/${p!.id}/confirmar`, { noEsMedicamento: true });
    expect(no.json).toMatchObject({ noEsMedicamento: true, estado: 'confirmada', unidadesCierre: null });
    const [l1] = await de(2025, 'L1');
    expect((await pedir('POST', `2025/lineas/${l1!.id}/confirmar`, { noEsMedicamento: true })).status).toBe(
      400,
    );
    // Ni un producto que ya está relacionado: su existencia hay que contarla o justificarla (FR-018).
    const [a] = await de(2025, 'A');
    expect((await pedir('POST', `2025/lineas/${a!.id}/confirmar`, { noEsMedicamento: true })).status).toBe(
      400,
    );
    expect((await de(2025, 'A'))[0]).toEqual(a);
    // Si después se relaciona, hay que revisarlo; si desaparece de Siweb360, no.
    await traer(2025, [A, { ...B, unidades: 8 }, x, { ...pienso, cn: '570017' }]);
    const delPienso = async () => (await lineas(2025)).find((l) => l.id === p!.id);
    expect(await delPienso()).toMatchObject({ cn: '570017', noEsMedicamento: true, estado: 'por_revisar' });
    expect(codigo(await pedir('POST', '2025/terminar'))).toBe('INFORME_LINEAS_SIN_CONFIRMAR');
    const contado = await confirmar(2025, (await delPienso())!, { lote: 'PP', motivo: 'REVISION_LOTE' });
    expect(contado.json).toMatchObject({ noEsMedicamento: false, estado: 'confirmada', unidadesCierre: 50 });
    await traer(2025, [A, { ...B, unidades: 8 }, x, { ...pienso, variantId: 9 }]);
    const [q] = (await lineas(2025)).filter((l) => l.unidadesSiweb === 50);
    await confirmar(2025, q!, { cn: '570017', lote: 'Q', motivo: 'REVISION_LOTE' });
    await pedir('POST', `2025/lineas/${q!.id}/confirmar`, { noEsMedicamento: true });
    await traer(2025, [A, { ...B, unidades: 8 }, x]);
    expect((await lineas(2025)).find((l) => l.id === q!.id)).toMatchObject({
      cn: null,
      estado: 'confirmada',
    });
    // Se relaciona en la app: sigue siendo la misma línea, confirmada.
    await traer(2025, [A, { ...B, unidades: 8 }, { ...x, cn: '570017' }, pienso]);
    expect((await lineas(2025)).filter((l) => l.unidadesSiweb === 3)).toEqual([
      expect.objectContaining({ id: sinCn!.id, estado: 'confirmada', aviso: 'SIN_CADUCIDAD' }),
    ]);
  });

  it('terminar exige el año acabado, la lista posterior y todo confirmado; después no admite cambios', async () => {
    const { db } = E.h;
    const contar = async () =>
      (await db.execute(sql`select (select count(*) from ${outbox}) || '-' || (select count(*) from ${dispensacion})
          || '-' || (select count(*) from ${recepcionLinea}) || '-' || (select count(*) from ${retiradaLinea})
          || '-' || (select count(*) from ${movimientoJustificacion}) as n`)) as unknown;
    const antes = JSON.stringify(await contar());
    await traer(2026, [A]);
    expect(codigo(await pedir('POST', '2026/terminar'))).toBe('INFORME_ANIO_SIN_TERMINAR');
    // La lista se trajo el 31 de diciembre por la noche, hora de Madrid.
    const listaAt = (
      await db.select().from(informeAnualPreparacion).where(eq(informeAnualPreparacion.anio, 2025))
    )[0]!.listaAt;
    const ponerLista = (d: Date) =>
      db.update(informeAnualPreparacion).set({ listaAt: d }).where(eq(informeAnualPreparacion.anio, 2025));
    await ponerLista(new Date('2025-12-31T22:59:00Z'));
    expect(codigo(await pedir('POST', '2025/terminar'))).toBe('INFORME_LISTA_SIN_ACTUALIZAR');
    await ponerLista(listaAt!);

    await traer(2025, [{ ...A, unidades: 4 }, { ...B, unidades: 8 }, lote({ lote: 'N' })]);
    const r = await pedir('POST', '2025/terminar');
    expect(codigo(r)).toBe('INFORME_LINEAS_SIN_CONFIRMAR');
    const mal = (await lineas(2025)).filter((l) => l.estado !== 'confirmada');
    expect(new Set(r.json.error.detalles.lineas)).toEqual(new Set(mal.map((l) => l.id)));
    await traer(2025, [A, { ...B, unidades: 8 }]);
    for (const l of (await lineas(2025)).filter((x) => x.estado !== 'confirmada'))
      expect((await confirmar(2025, l, { unidades: 0, motivo: 'REVISION_INVENTARIO' })).status).toBe(200);

    const t = await pedir('POST', '2025/terminar');
    expect(t.status).toBe(200);
    // A 3, B 10, V 4 y nada más; los registros dicen 4 entradas en el año.
    expect(t.json).toMatchObject({
      confirmacion: { existencias: 17, terminadaAt: expect.any(String) },
      calculo: { balance: { total: 4 } },
      diferencia: 13,
    });
    expect(t.json.faltaParaDefinitivo).toEqual(['EXPLICACION']);
    expect(t.json.explicacionPropuesta).toMatch(
      /^Sobran 13 unidades\.\n.*lote A: 2 menos que en Siweb360 \(Caducado\)/s,
    );
    const [a] = await de(2025, 'A');
    for (const [metodo, ruta, body] of [
      ['POST', 'lista', {}],
      ['POST', 'terminar', {}],
      ['DELETE', `lineas/${a!.id}`, undefined],
      ['POST', `lineas/${a!.id}/confirmar`, { noEsMedicamento: true }],
      ['POST', 'lineas', { cn: '570017', lote: 'Z', caducidad: '2027-01-31', unidades: 1, motivo: 'ROTURA' }],
    ] as const)
      expect(codigo(await pedir(metodo, `2025/${ruta}`, body))).toBe('INFORME_CONFIRMACION_TERMINADA');

    // Una explicación solo vale para la diferencia con la que se guardó (FR-024).
    const explicada = await pedir('PATCH', '2025', { explicacion: 'Sobran 13', explicacionDiferencia: 13 });
    expect(explicada.json).toMatchObject({ diferencia: 13, faltaParaDefinitivo: [] });
    const otra = await pedir('PATCH', '2025', { iniciales: 10, inicialesMotivo: 'Recuento anterior' });
    expect(otra.json).toMatchObject({
      diferencia: 3,
      explicacion: 'Sobran 13',
      faltaParaDefinitivo: ['EXPLICACION'],
    });
    expect(codigo(await pedir('POST', '2025/definitivo', { huella: otra.json.huella }))).toBe(
      'INFORME_INCOMPLETO',
    );
    // Vale la diferencia que veía la persona: si otra la cambia mientras escribe, sigue faltando.
    const tarde = await pedir('PATCH', '2025', { explicacion: 'Sobran 13', explicacionDiferencia: 13 });
    expect(tarde.json.faltaParaDefinitivo).toEqual(['EXPLICACION']);
    expect((await pedir('PATCH', '2025', { explicacion: 'Sobran 3' })).status).toBe(400);
    const revisada = await pedir('PATCH', '2025', { explicacion: 'Sobran 3', explicacionDiferencia: 3 });
    expect(revisada.json.faltaParaDefinitivo).toEqual([]);

    // Con el total igual a lo contado no hay diferencias.
    const igual = await pedir('PATCH', '2025', { iniciales: 13, inicialesMotivo: 'Recuento anterior' });
    expect(igual.json).toMatchObject({ diferencia: 0, explicacionPropuesta: null, faltaParaDefinitivo: [] });

    expect((await pedir('POST', '2025/reabrir', { motivo: 'x' })).status).toBe(400);
    expect(
      (await pedir('POST', '2025/reabrir', { motivo: 'Falta un lote' })).json.confirmacion,
    ).toMatchObject({
      terminadaAt: null,
      existencias: null,
    });
    expect((await pedir('POST', '2025/reabrir', { motivo: 'Falta un lote' })).status).toBe(409);
    expect((await auditoria('informe_anual_terminar')).map((x) => x.despues)).toEqual([
      { lineas: (await lineas(2025)).length, existencias: 17 },
    ]);
    expect((await auditoria('informe_anual_reabrir')).map((x) => x.despues)).toEqual([
      { motivo: 'Falta un lote' },
    ]);
    // Nada de esto escribe en los registros ni en la cola de envíos a Siweb360 (FR-032).
    expect(JSON.stringify(await contar())).toBe(antes);
  });

  it('versión definitiva: completa, con la huella vista, una sola vez y sin cambios posteriores (historia 3)', async () => {
    const { db } = E.h;
    const definitivo = (body: object, anio = 2022) => pedir('POST', `${anio}/definitivo`, body);
    const incompleto = await definitivo({ huella: (await ver(2022)).huella });
    expect(incompleto.json.error).toMatchObject({
      code: 'INFORME_INCOMPLETO',
      detalles: { falta: ['CONFIRMACION'] },
    });
    // Lo de 2023 en adelante no estaba a 31 de diciembre de 2022: 99 menos 99.
    await traer(2022, [L1]);
    for (const l of await lineas(2022)) expect((await confirmar(2022, l)).status).toBe(200);
    await pedir('POST', '2022/lineas', {
      cn: '570017',
      lote: 'M',
      caducidad: '2027-03-31',
      unidades: 2,
      motivo: 'REVISION_INVENTARIO',
    });
    expect((await pedir('POST', '2022/terminar')).status).toBe(200);
    await pedir('PATCH', '2022', { explicacion: null });
    let i = await ver(2022);
    expect(i.diferencia).toBe(i.confirmacion.existencias);
    expect(codigo(await definitivo({ huella: i.huella }))).toBe('INFORME_INCOMPLETO');
    await pedir('PATCH', '2022', { explicacion: 'Lote sin registrar', explicacionDiferencia: i.diferencia });
    expect(codigo(await definitivo({ huella: i.huella }))).toBe('INFORME_CIFRAS_CAMBIADAS');
    i = await ver(2022);
    const dos = await Promise.all([definitivo({ huella: i.huella }), definitivo({ huella: i.huella })]);
    expect(dos.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.select().from(informeAnual)).toHaveLength(1);

    const v1 = (await pedir('GET', '2022/versiones/1')).json;
    expect(v1).toMatchObject({
      version: 1,
      motivoCorreccion: null,
      existencias: i.confirmacion.existencias,
      explicacion: 'Lote sin registrar',
      establecimiento: { nif: 'X1111111T' },
    });
    expect(v1.lineas).toHaveLength(i.confirmacion.total);
    expect((await pedir('GET', '2022/versiones/2')).status).toBe(404);
    // El año siguiente parte de lo confirmado; el otro no tiene de dónde.
    expect((await ver(2023)).iniciales).toEqual({
      valor: i.confirmacion.existencias,
      origen: 'anio_anterior',
      motivo: null,
    });
    expect((await ver(2023)).calculo.avisos.map((a) => a.codigo)).not.toContain('ANIO_ANTERIOR_SIN_CERRAR');
    const hueco = await ver(2024);
    expect(hueco.iniciales).toEqual({ valor: null, origen: 'falta', motivo: null });
    expect(hueco.calculo.balance.total).toBeNull();
    expect(hueco.faltaParaDefinitivo).toContain('INICIALES');

    // Un movimiento posterior de ese año no cambia la copia, pero se avisa.
    expect((await ver(2022)).cambiosDesdeDefinitivo).toEqual([]);
    await vender('L1', 1, '2022-12-01');
    i = await ver(2022);
    expect(i.cambiosDesdeDefinitivo).toEqual([
      { cifra: 'balance.salidas', guardada: 0, actual: 1 },
      { cifra: 'balance.total', guardada: 0, actual: -1 },
    ]);
    expect((await pedir('GET', '2022/versiones/1')).json).toEqual(v1);

    // Esa venta cambia la diferencia: primero hay que revisar la explicación.
    expect(i.faltaParaDefinitivo).toEqual(['EXPLICACION']);
    await pedir('PATCH', '2022', { explicacion: 'Lote sin registrar', explicacionDiferencia: i.diferencia });
    i = await ver(2022);
    expect(codigo(await definitivo({ huella: i.huella }))).toBe('INFORME_MOTIVO_CORRECCION');
    const r2 = await definitivo({ huella: i.huella, motivoCorreccion: 'Faltaba la de 12345678Z' });
    expect([r2.status, r2.json]).toEqual([201, { version: 2 }]);
    i = await ver(2022);
    expect(i.versiones.map((v) => [v.version, v.motivoCorreccion])).toEqual([
      [2, 'Faltaba la de ****'],
      [1, null],
    ]);
    expect(i.cambiosDesdeDefinitivo).toEqual([]);
    expect((await pedir('GET', '2022/versiones/1')).json).toEqual(v1);
    const a = await auditoria('informe_anual_definitivo');
    expect(a.map((x) => x.despues)).toEqual([
      expect.objectContaining({ version: 2, motivoCorreccion: 'Faltaba la de ****' }),
      expect.objectContaining({ version: 1, motivoCorreccion: null }),
    ]);
    expect(JSON.stringify(a)).not.toMatch(/1111111T|Inventad|Falsa/);

    // Avisa si el siguiente ya es definitivo, y deja de comparar desde el quinto año.
    expect(i.siguienteDefinitivo).toBe(false);
    const [guardada] = await db.select().from(informeAnual).limit(1);
    await db
      .insert(informeAnual)
      .values({ ...guardada!, id: undefined, anio: 2023, version: 1, motivoCorreccion: null });
    expect((await ver(2022)).siguienteDefinitivo).toBe(true);
    E.deps.clock = fixedClock('2026-12-31T22:59:00Z');
    expect((await ver(2022)).cambiosDesdeDefinitivo).toEqual([]);
    E.deps.clock = fixedClock('2026-12-31T23:00:00Z');
    expect((await ver(2022)).cambiosDesdeDefinitivo).toBeNull();
  });
});
