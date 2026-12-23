import { beforeAll, describe, expect, it } from 'vitest';
import { desc, eq, inArray } from 'drizzle-orm';
import {
  auditEvent,
  dispensacion,
  distribuidor,
  establecimiento,
  informeAnualPreparacion,
  movimientoJustificacion,
  propietario,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaLinea,
  siwebMovimiento,
} from '@mmx/db';
import { InformeAnual } from '@mmx/shared';
import { api, entorno, type Entorno } from './entorno';

/** Informe anual de existencias (specs/030). 2023 es solo de estas pruebas; todo es inventado. */
let E: Entorno;
const URL = '/api/informe-anual';
const pedir = (
  metodo: 'GET' | 'PATCH' | 'PUT',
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

beforeAll(async () => {
  E = await entorno({ config: { ENTRY_CUTOVER_DATE: '2023-03-01' } });
  const { db } = E.h;
  const dia = (d: string) => new Date(`2023-${d}T10:00:00Z`);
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
    ['PATCH', '2023', { explicacion: 'x' }],
    ['PUT', 'establecimiento', ESTABLECIMIENTO],
  ] as const)('%s %s: 401 sin usuario y 403 para empleado', async (metodo, ruta, body) => {
    expect((await pedir(metodo, ruta, body, null)).status).toBe(401);
    expect((await pedir(metodo, ruta, body, 'dev-empleado')).status).toBe(403);
  });

  it.each(['2027', '0999', '23', '20233', 'abcd'])('año no válido: %s → 400', async (anio) => {
    expect((await pedir('GET', anio)).status).toBe(400);
    expect((await pedir('PATCH', anio, { explicacion: 'x' })).status).toBe(400);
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
    const e = await pedir('PATCH', '2022', { explicacion: ' Faltan dos ' });
    expect(e.json).toMatchObject({ explicacion: 'Faltan dos', iniciales: { valor: 5 } });
    const v = await pedir('PATCH', '2022', { iniciales: null, inicialesMotivo: null });
    expect(v.json).toMatchObject({
      explicacion: 'Faltan dos',
      iniciales: { valor: 0, origen: 'primer_informe' },
    });
    // 2022 está empezado y no es definitivo: 2023 lo avisa.
    expect((await ver(2023)).calculo.avisos).toContainEqual({ codigo: 'ANIO_ANTERIOR_SIN_CERRAR' });
    const a = await auditoria('informe_anual_iniciales');
    expect(a.map((x) => [x.entidadId, x.antes, x.despues])).toEqual([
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
