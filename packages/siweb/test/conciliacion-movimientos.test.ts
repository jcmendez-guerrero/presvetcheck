import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { eq } from 'drizzle-orm';
import {
  conciliacion,
  dispensacion,
  distribuidor,
  importacion,
  movimientoJustificacion,
  outbox,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  salidaImportada,
  siwebMovimiento,
  siwebVariantMap,
  type DbHandle,
} from '@mmx/db';
import { conRolApp, createTestDb } from '@mmx/db/testing';
import { SiwebClient } from '../src/client';
import { OutboxService } from '../src/outbox';
import {
  candidatosVinculo,
  conciliarMovimientosDia,
  dispensacionesDevolucion,
  justificarMovimiento as justificar,
  listarMovimientos,
} from '../src/conciliacion-movimientos';

const BASE = 'https://siweb.test/api/public/';
const fx = (f: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../fixtures/siweb', f), 'utf8'));
const server = setupServer();
const client = new SiwebClient({ baseUrl: BASE, token: 't', rps: 1000, sleep: async () => {}, pageLimit: 3 });
const AHORA = new Date('2026-11-04T20:00:00Z');
const CORTE = '2026-11-01';

let h: DbHandle;
/** Siempre con los permisos de producción (specs/029). */
const justificarMovimiento: typeof justificar = (...a) => conRolApp(h, () => justificar(...a));
let lineaId = '';
let dispId = '';
let clave = '';
let consultas: URLSearchParams[] = [];

/** Historial derivado de fixtures/siweb/movements-conciliacion.json, servido en páginas de 3. */
function historial() {
  const doc = fx('movements-conciliacion.json');
  // Siweb360 devuelve la nota con el token que hizo el ajuste; la rotura viene de otra integración (#85).
  const data = doc.data.map((m: { id: number; notes: string | null }) =>
    m.notes?.startsWith('MMX-REC-')
      ? { ...m, notes: `${clave} — [API pública, token #71]` }
      : m.id === 80003
        ? { ...m, notes: `${m.notes} — [API pública, token #85]` }
        : m,
  );
  return http.get(`${BASE}inventory/movements`, ({ request }) => {
    const u = new URL(request.url);
    consultas.push(u.searchParams);
    const page = Number(u.searchParams.get('page') ?? 1);
    return HttpResponse.json({
      success: true,
      data: data.slice((page - 1) * 3, page * 3),
      pagination: { page, limit: 3, total: data.length, pages: Math.ceil(data.length / 3) },
    });
  });
}

beforeAll(async () => {
  server.listen({ onUnhandledRequest: 'error' });
  h = await createTestDb({ seed: true });
  await h.db.insert(siwebVariantMap).values({ cn: '570016', variantId: 9001, metodo: 'manual' });
  const [d] = await h.db.select().from(distribuidor).limit(1);
  const [r] = await h.db
    .insert(recepcion)
    .values({ distribuidorId: d!.id, fechaCompra: '2026-11-03', empleado: 'dev-empleado' })
    .returning();
  const [l] = await h.db
    .insert(recepcionLinea)
    .values({
      recepcionId: r!.id,
      numero: 1,
      cn: '570016',
      nombreFarmaco: 'CLAVUBAY',
      lote: 'B2026',
      caducidad: '2027-06-30',
      unidades: 5,
      origenDatos: 'cimavet',
      siwebVariantId: 9001,
      empleado: 'dev-empleado',
    })
    .returning();
  lineaId = l!.id;
  clave = `MMX-REC-${r!.id}-L1`;
  const [disp] = await h.db
    .insert(dispensacion)
    .values({
      canal: 'presencial',
      conReceta: true,
      cn: '570016',
      nombreFarmaco: 'CLAVUBAY',
      lote: 'B2026',
      unidades: 1,
      metodoCaptura: 'manual',
      empleado: 'dev-empleado',
      fechaVenta: new Date('2026-11-03T11:30:00Z'),
    })
    .returning();
  dispId = disp!.id;
  await h.db.insert(conciliacion).values({
    dispensacionId: dispId,
    movimientoId: '7001:1',
    ticket: 'T-2026-000101',
    loteVerificado: false,
    origen: 'sales-reconciliation',
    at: AHORA,
  });
}, 60_000);
afterEach(() => server.resetHandlers());
afterAll(async () => {
  server.close();
  await h.close();
});

describe('conciliación nocturna de movimientos de Siweb360 (specs/011, US3)', () => {
  it('sin fecha de corte no hace nada', async () => {
    expect(
      await conciliarMovimientosDia(h.db, client, { corte: undefined, almacenId: 21, ahora: AHORA }),
    ).toEqual({
      inactivo: 'sin fecha de corte (ENTRY_CUTOVER_DATE)',
    });
  });

  it('lee todas las páginas, guarda, vincula entrada y venta y deja en la bandeja la rotura y la entrada manual', async () => {
    consultas = [];
    server.use(historial());
    const r = await conciliarMovimientosDia(h.db, client, { corte: CORTE, almacenId: 21, ahora: AHORA });
    expect(r).toEqual({ leidos: 6, nuevos: 6, vinculados: 2, sinJustificar: 2 });
    expect(consultas.map((q) => q.get('page'))).toEqual(['1', '2']);
    expect(consultas[0]?.get('warehouse_id')).toBe('21');
    expect(consultas[0]?.get('date_from')).toBe(CORTE);
    expect(consultas[0]?.get('date_to')).toBe('2026-11-04');

    const j = await h.db.select().from(movimientoJustificacion);
    expect(
      j.map((x) => [x.movimientoId, x.tipo, x.recepcionLineaId ?? x.dispensacionId, x.actor]).sort(),
    ).toEqual([
      [80001, 'AUTO_RECEPCION', lineaId, 'sales-reconciliation'],
      [80002, 'AUTO_VENTA', dispId, 'sales-reconciliation'],
    ]);
    const bandeja = await listarMovimientos(h.db, { corte: CORTE, estado: 'sin_justificar' });
    // 80005 es de una variante no mapeada y 80006 es anterior al corte: no aparecen.
    expect(bandeja.map((b) => [b.id, b.unidades, b.motivoSiweb, b.lote])).toEqual([
      [80003, -1, 'damage', 'A2026'],
      [80004, 3, 'purchase_receipt', 'C2026'],
    ]);
    // La hora sin zona de Siweb360 se interpreta en Madrid (10:15 CET = 09:15 UTC).
    const [m] = await h.db.select().from(siwebMovimiento).where(eq(siwebMovimiento.id, 80001));
    expect(m?.createdAtSiweb.toISOString()).toBe('2026-11-03T09:15:00.000Z');
    // Solo se quita el token de las notas de la app; en las demás se guarda tal cual.
    expect(m?.notes).toBe(clave);
    const [rotura] = await h.db.select().from(siwebMovimiento).where(eq(siwebMovimiento.id, 80003));
    expect(rotura?.notes).toBe('Caja rota en el almacén — [API pública, token #85]');
  });

  it('la entrada de un «otro producto» nunca llega a «Movimientos sin justificar» (specs/019)', async () => {
    const [m] = fx('movements-conciliacion.json').data;
    server.use(
      http.get(`${BASE}inventory/movements`, () =>
        HttpResponse.json({
          success: true,
          // Variante sin código nacional relacionado, con la nota que pone la app.
          data: [
            { ...m, id: 80099, variant_id: 9102, notes: 'MMX-REC-00000000-0000-4000-8000-000000000001-L1' },
          ],
          pagination: { page: 1, limit: 3, total: 1, pages: 1 },
        }),
      ),
    );
    await conciliarMovimientosDia(h.db, client, { corte: CORTE, almacenId: 21, ahora: AHORA });
    const bandeja = await listarMovimientos(h.db, { corte: CORTE, estado: 'sin_justificar' });
    expect(bandeja.map((b) => b.id)).toEqual([80003, 80004]);
  });

  it('releer la misma noche no duplica movimientos ni vínculos', async () => {
    consultas = [];
    server.use(historial());
    const r = await conciliarMovimientosDia(h.db, client, { corte: CORTE, almacenId: 21, ahora: AHORA });
    expect(r).toEqual({ leidos: 6, nuevos: 0, vinculados: 0, sinJustificar: 2 });
    // Relee desde el día anterior al último guardado.
    expect(consultas[0]?.get('date_from')).toBe('2026-11-03');
    expect(await h.db.select().from(movimientoJustificacion)).toHaveLength(2);
  });

  it('justificar una rotura la saca de la bandeja; sustituirla deja las dos filas y no edita', async () => {
    const j1 = await justificarMovimiento(
      h.db,
      80003,
      { tipo: 'MOTIVO', motivo: 'ROTURA', nota: 'Caja rota en el almacén' },
      'dev-empleado',
      AHORA,
    );
    let bandeja = await listarMovimientos(h.db, { corte: CORTE, estado: 'sin_justificar' });
    expect(bandeja.map((b) => b.id)).toEqual([80004]);
    const j2 = await justificarMovimiento(
      h.db,
      80003,
      { tipo: 'MOTIVO', motivo: 'CADUCADO', nota: 'En realidad estaba caducado' },
      'dev-empleado',
      AHORA,
    );
    expect(j2.sustituyeA).toBe(j1.id);
    const justificados = await listarMovimientos(h.db, { corte: CORTE, estado: 'justificados' });
    expect(justificados.find((b) => b.id === 80003)?.justificacion?.motivo).toBe('CADUCADO');
    bandeja = await listarMovimientos(h.db, { corte: CORTE, estado: 'sin_justificar' });
    expect(bandeja.map((b) => b.id)).toEqual([80004]);
  });

  it('valida el motivo con el sentido del movimiento y que exista el registro vinculado', async () => {
    await expect(
      justificarMovimiento(
        h.db,
        80004,
        { tipo: 'MOTIVO', motivo: 'ROTURA', nota: 'No es una salida' },
        'u',
        AHORA,
      ),
    ).rejects.toMatchObject({ code: 'MOTIVO_INCOMPATIBLE' });
    const vincular = (recepcionLineaId: string) =>
      justificarMovimiento(
        h.db,
        80004,
        { tipo: 'VINCULO_RECEPCION', recepcionLineaId, nota: 'Dada de alta a mano por error' },
        'dev-empleado',
        AHORA,
      );
    await expect(vincular('00000000-0000-4000-8000-00000000abcd')).rejects.toMatchObject({
      code: 'CONFLICTO',
    });
    // La recepción sigue abierta y es del día anterior al movimiento: no se puede vincular (FR-009b).
    await expect(vincular(lineaId)).rejects.toMatchObject({ code: 'CONFLICTO' });
    await expect(
      justificarMovimiento(h.db, 123, { tipo: 'MOTIVO', motivo: 'OTRO', nota: 'No existe' }, 'u', AHORA),
    ).rejects.toMatchObject({ code: 'NO_ENCONTRADO' });
    // Finalizada y del mismo día, la entrada manual se vincula a mano a la línea de recepción.
    const [l] = await h.db.select().from(recepcionLinea).where(eq(recepcionLinea.id, lineaId));
    await h.db
      .update(recepcion)
      .set({ estado: 'FINALIZADA', fechaRecepcion: '2026-11-04' })
      .where(eq(recepcion.id, l!.recepcionId));
    await vincular(lineaId);
    expect(await listarMovimientos(h.db, { corte: CORTE, estado: 'sin_justificar' })).toEqual([]);
  });
});

describe('devolución de cliente (specs/030)', () => {
  const CN = '999930';
  const dev = (id: number, o: Record<string, unknown> = {}, motivo = 'DEVOLUCION_CLIENTE') =>
    justificarMovimiento(
      h.db,
      id,
      { tipo: 'MOTIVO', motivo, nota: 'Se entregó otro medicamento', ...o } as Parameters<
        typeof justificarMovimiento
      >[2],
      'dev-empleado',
      AHORA,
    );
  const vale = { errorDispensacion: true };
  const d: Record<string, string> = {};

  beforeAll(async () => {
    const disp = {
      canal: 'presencial',
      conReceta: false,
      cn: CN,
      nombreFarmaco: 'X',
      lote: 'DV-1',
      unidades: 2,
      metodoCaptura: 'manual',
      empleado: 'dev-empleado',
      fechaVenta: new Date('2026-05-10T10:00:00Z'),
    };
    const poner = async (clave: string, o: Partial<typeof dispensacion.$inferInsert> = {}) => {
      const [x] = await h.db
        .insert(dispensacion)
        .values({ ...disp, ...o })
        .returning();
      d[clave] = x!.id;
    };
    await poner('dos');
    await poner('fraccion', { unidades: 0, unidadesForma: 10 });
    await poner('anulada', { unidades: 1 });
    await poner('anulacion', { unidades: 1, anulaDispensacionId: d.anulada! });
    await poner('otroCn', { cn: '999931' });
    await poner('otroLote', { lote: 'DV-2' });
    await poner('posterior', { fechaVenta: new Date('2026-05-21T10:00:00Z') });
    const mov = {
      variantId: 1,
      cn: CN,
      quantity: 1,
      reason: 'manual',
      batchNumber: ' dv-1',
      createdAtSiweb: new Date('2026-05-20T10:00:00Z'),
      leidoAt: AHORA,
    };
    await h.db.insert(siwebMovimiento).values([
      { ...mov, id: 81001 },
      { ...mov, id: 81002, quantity: 2 },
      { ...mov, id: 81003 },
      { ...mov, id: 81004, batchNumber: null },
      { ...mov, id: 81005 },
    ]);
  });

  it('exige confirmar el error y una dispensación o su fecha, solo una', async () => {
    for (const o of [
      {},
      vale,
      { dispensacionId: d.dos },
      { ...vale, dispensacionId: d.dos, dispensadaEl: '2026-05-01' },
    ])
      await expect(dev(81001, o)).rejects.toMatchObject({ code: 'DEVOLUCION_CLIENTE_SIN_DISPENSACION' });
  });

  it('ofrece las del medicamento y lote anteriores a la devolución, también anuladas, sin datos del titular', async () => {
    const lista = await dispensacionesDevolucion(h.db, 81001);
    expect(new Map(lista.map((x) => [x.id, [x.unidades, x.anulada]]))).toEqual(
      new Map([
        [d.dos, [2, false]],
        [d.fraccion, [1, false]],
        [d.anulada, [1, true]],
      ]),
    );
    expect(Object.keys(lista[0]!).sort()).toEqual(['anulada', 'fecha', 'id', 'lote', 'unidades']);
    // Sin lote en Siweb360, las de cualquier lote.
    expect((await dispensacionesDevolucion(h.db, 81004)).map((x) => x.id)).toContain(d.otroLote);
  });

  it.each(['otroCn', 'otroLote', 'posterior', 'anulacion'])('rechaza la dispensación «%s»', async (clave) => {
    await expect(dev(81001, { ...vale, dispensacionId: d[clave] })).rejects.toMatchObject({
      code: 'CONFLICTO',
    });
  });

  it('rechaza una fecha posterior a la devolución', async () => {
    await expect(dev(81001, { ...vale, dispensadaEl: '2026-05-21' })).rejects.toMatchObject({
      code: 'VALIDACION',
    });
  });

  it('no se devuelve más de lo entregado, sumando lo ya devuelto', async () => {
    const j = await dev(81001, { ...vale, dispensacionId: d.dos });
    expect(j).toMatchObject({ dispensacionId: d.dos, dispensadaEl: null });
    await expect(dev(81002, { ...vale, dispensacionId: d.dos })).rejects.toMatchObject({ code: 'CONFLICTO' });
    await dev(81003, { ...vale, dispensacionId: d.dos });
    await expect(dev(81005, { ...vale, dispensacionId: d.dos })).rejects.toMatchObject({ code: 'CONFLICTO' });
    // Volver a confirmar la misma devolución no la suma dos veces; sustituirla libera su unidad.
    await dev(81003, { ...vale, dispensacionId: d.dos });
    await dev(81003, {}, 'OTRO');
    await dev(81005, { ...vale, dispensacionId: d.dos });
  });

  it('una fracción admite una caja, y se guarda la fecha si es anterior a la app', async () => {
    await expect(dev(81002, { ...vale, dispensacionId: d.fraccion })).rejects.toMatchObject({
      code: 'CONFLICTO',
    });
    expect(await dev(81002, { ...vale, dispensadaEl: '2025-12-31' })).toMatchObject({
      dispensacionId: null,
      dispensadaEl: '2025-12-31',
    });
  });
});

describe('conciliación de salidas con retiradas (specs/018)', () => {
  it('vincula por la clave MMX-RET y, sin clave, por CN, lote y unidades; nunca una retirada anulada', async () => {
    const nueva = async (secuencia: number) => {
      const [r] = await h.db
        .insert(retirada)
        .values({
          anio: 2026,
          secuencia,
          numero: `RET-2026-${String(secuencia).padStart(4, '0')}`,
          fecha: '2026-11-04',
          creadaPor: 'dev-empleado',
          confirmadaAt: new Date('2026-11-04T09:00:00Z'),
        })
        .returning();
      const [l] = await h.db
        .insert(retiradaLinea)
        .values({
          retiradaId: r!.id,
          numero: 1,
          cn: '570016',
          nombre: 'CLAVUBAY',
          lote: 'R-1',
          caducidad: '2026-11-30',
          unidades: 2,
          motivo: 'CADUCADO',
          origenDatos: 'manual',
          actualizarStock: true,
        })
        .returning();
      return { r: r!, l: l! };
    };
    const enviada = await nueva(1);
    const manual = await nueva(2);
    const anulada = await nueva(3);
    const fallida = await nueva(4);
    const claveRet = `MMX-RET-${enviada.r.id}-L1`;
    await h.db.insert(outbox).values({
      operation: 'stock_adjustment_withdrawal',
      payload: {},
      idempotencyKey: claveRet,
      entidad: 'retirada_linea',
      entidadId: enviada.l.id,
      status: 'sent',
    });
    // Envío fallido: la salida se dio a mano, sin clave.
    await h.db.insert(outbox).values({
      operation: 'stock_adjustment_withdrawal',
      payload: {},
      idempotencyKey: `MMX-RET-${fallida.r.id}-L1`,
      entidad: 'retirada_linea',
      entidadId: fallida.l.id,
      status: 'failed',
    });
    // Cerrado como «Revisado» porque el stock ya está bien: la baja a mano se tiene que vincular igual.
    const [f] = await h.db.select().from(outbox).where(eq(outbox.entidadId, fallida.l.id));
    await new OutboxService(h.db, client, {
      modo: 'entries_and_withdrawals',
      almacenId: async () => 21,
      pruebaVigente: async () => null,
    }).cerrar(f!.id, 'revisado', 'dev-empleado', 'El stock está bien');
    await h.db
      .insert(retiradaAnulacion)
      .values({ retiradaId: anulada.r.id, motivo: 'Error', actor: 'dev-empleado', at: AHORA });
    const salida = (id: number, notes: string | null) => ({
      id,
      variant_id: 9001,
      warehouse_id: 21,
      quantity: -2,
      reason: 'expiry',
      reference_id: null,
      batch_number: ' r-1',
      notes,
      created_at: '2026-11-04 12:00:00',
    });
    server.use(
      http.get(`${BASE}inventory/movements`, () =>
        HttpResponse.json({
          success: true,
          data: [salida(80020, claveRet), salida(80021, null), salida(80022, null), salida(80023, null)],
          pagination: { page: 1, limit: 4, total: 4, pages: 1 },
        }),
      ),
    );
    await conciliarMovimientosDia(h.db, client, {
      corte: CORTE,
      almacenId: 21,
      ahora: AHORA,
      ventanaDias: 7,
    });
    const j = await h.db
      .select()
      .from(movimientoJustificacion)
      .where(eq(movimientoJustificacion.tipo, 'AUTO_RETIRADA'));
    expect(j).toHaveLength(3);
    expect(j.find((x) => x.movimientoId === 80020)!.retiradaLineaId).toBe(enviada.l.id);
    expect(
      j
        .filter((x) => x.movimientoId !== 80020)
        .map((x) => x.retiradaLineaId)
        .sort(),
    ).toEqual([manual.l.id, fallida.l.id].sort());
  });
});

describe('salidas importadas (specs/035)', () => {
  const CN = '999940';
  const s: Record<string, string> = {};
  let anulable = '';

  const vincular = (id: number, salidaImportadaId: string) =>
    justificarMovimiento(
      h.db,
      id,
      { tipo: 'VINCULO_SALIDA_IMPORTADA', salidaImportadaId, nota: 'Venta importada' },
      'dev-empleado',
      AHORA,
    );
  const ofrecidas = async (id: number) =>
    (await candidatosVinculo(h.db, id)).filter((c) => c.tipo === 'VINCULO_SALIDA_IMPORTADA');
  const ids = async (id: number) => (await ofrecidas(id)).map((c) => c.id);
  const estado = async (id: number) =>
    (await listarMovimientos(h.db, { corte: CORTE, estado: 'sin_justificar' })).some((m) => m.id === id)
      ? 'sin_justificar'
      : 'justificado';
  const importar = async (
    sha256: string,
    filas: Record<string, Partial<typeof salidaImportada.$inferInsert>>,
  ) => {
    const [imp] = await h.db
      .insert(importacion)
      .values({ tipo: 'salidas', fichero: 'x.csv', sha256, filas: 1, creadaPor: 'dev-admin' })
      .returning();
    for (const [clave, o] of Object.entries(filas)) {
      const [x] = await h.db
        .insert(salidaImportada)
        .values({
          importacionId: imp!.id,
          fila: 2,
          fecha: '2026-11-02',
          plantilla: 'A',
          nombreFarmaco: 'IMPORTADO',
          cn: CN,
          lote: 'I-1',
          unidades: 1,
          unidadesTexto: '1',
          propietarioNombreEnc: 'ZZTITULAR',
          veterinario: 'ZZVETERINARIO',
          ...o,
        })
        .returning();
      s[clave] = x!.id;
    }
    return imp!.id;
  };
  const anular = (id: string) =>
    h.db.update(importacion).set({ anuladaAt: AHORA, anuladaPor: 'x' }).where(eq(importacion.id, id));
  const mov = {
    variantId: 1,
    cn: CN,
    warehouseId: 21,
    quantity: -1,
    reason: 'sale_shipment',
    // 00:30 del día 2 en Madrid: en UTC aún es día 1.
    createdAtSiweb: new Date('2026-11-01T23:30:00Z'),
    leidoAt: AHORA,
  };

  beforeAll(async () => {
    await importar('035-a', {
      dos: { unidades: 2, unidadesTexto: '2' },
      texto: { cn: '999941', unidades: 20, unidadesTexto: '20 comprimidos' },
      vacia: { cn: '999942', unidades: null, unidadesTexto: null },
      diaUtc: { fecha: '2026-11-01' },
      otroCn: { cn: '999949' },
      sinCn: { cn: null },
    });
    await anular(await importar('035-b', { deAnulada: {} }));
    anulable = await importar('035-c', { anulable: { cn: '999943' } });
    await h.db.insert(siwebMovimiento).values([
      { ...mov, id: 82001 },
      // Siweb360 con el dígito de control.
      { ...mov, id: 82002, cn: `${CN}7` },
      { ...mov, id: 82003 },
      { ...mov, id: 82004, quantity: -3 },
      { ...mov, id: 82005, quantity: 1, reason: 'manual' },
      { ...mov, id: 82011, cn: '999941' },
      { ...mov, id: 82012, cn: '999941' },
      { ...mov, id: 82021, cn: '999942' },
      { ...mov, id: 82022, cn: '999942' },
      { ...mov, id: 82031, cn: '999943', reason: 'expiry', batchNumber: 'I-1' },
    ]);
  });

  it('ofrece las del mismo medicamento y día, sin datos del propietario ni de la receta', async () => {
    expect(await ofrecidas(82001)).toEqual([
      {
        tipo: 'VINCULO_SALIDA_IMPORTADA',
        id: s.dos,
        fecha: '2026-11-02',
        nombre: 'IMPORTADO',
        lote: 'I-1',
        unidades: 2,
      },
    ]);
    expect(await ids(82002)).toEqual([s.dos]);
    // Más unidades de las que tiene, o una entrada: no se ofrece.
    expect(await ids(82004)).toEqual([]);
    expect(await ids(82005)).toEqual([]);
  });

  it.each(['diaUtc', 'otroCn', 'sinCn', 'deAnulada', 'texto'])('rechaza la salida «%s»', async (clave) => {
    await expect(vincular(82001, s[clave]!)).rejects.toMatchObject({ code: 'CONFLICTO' });
  });

  it('dos unidades cubren dos movimientos y no un tercero; repetir un vínculo no se cuenta dos veces', async () => {
    await vincular(82001, s.dos!);
    expect(await estado(82001)).toBe('justificado');
    expect(await ofrecidas(82002)).toEqual([expect.objectContaining({ id: s.dos, unidades: 1 })]);
    await vincular(82002, s.dos!);
    expect(await ids(82003)).toEqual([]);
    await expect(vincular(82003, s.dos!)).rejects.toMatchObject({ code: 'CONFLICTO' });
    await vincular(82002, s.dos!);
    // Sustituir el vínculo libera su unidad.
    await justificarMovimiento(
      h.db,
      82002,
      { tipo: 'MOTIVO', motivo: 'ROTURA', nota: 'Era una rotura' },
      'dev-empleado',
      AHORA,
    );
    expect(await ids(82003)).toEqual([s.dos]);
  });

  it.each([
    ['en texto', 'texto', 82011, 82012, '20 comprimidos'],
    ['vacía', 'vacia', 82021, 82022, null],
  ] as const)('una cantidad %s admite un solo movimiento', async (_, clave, uno, otro, unidadesTexto) => {
    expect(await ofrecidas(uno)).toEqual([
      expect.objectContaining({ id: s[clave], unidades: null, unidadesTexto }),
    ]);
    await vincular(uno, s[clave]!);
    expect(await ids(otro)).toEqual([]);
  });

  it('al anular la importación vuelve a pendientes, y el vínculo siguiente sustituye al anterior', async () => {
    const primero = await vincular(82031, s.anulable!);
    expect(await estado(82031)).toBe('justificado');
    await anular(anulable);
    expect(await estado(82031)).toBe('sin_justificar');

    // También el trabajo nocturno, que lo empareja con una retirada.
    const [r] = await h.db
      .insert(retirada)
      .values({
        anio: 2026,
        secuencia: 35,
        numero: 'RET-2026-0035',
        fecha: '2026-11-02',
        creadaPor: 'dev-empleado',
        confirmadaAt: new Date('2026-11-02T09:00:00Z'),
      })
      .returning();
    await h.db.insert(retiradaLinea).values({
      retiradaId: r!.id,
      numero: 1,
      cn: '999943',
      nombre: 'X',
      lote: 'I-1',
      caducidad: '2026-11-30',
      unidades: 1,
      motivo: 'CADUCADO',
      origenDatos: 'manual',
      actualizarStock: false,
    });
    server.use(
      http.get(`${BASE}inventory/movements`, () =>
        HttpResponse.json({
          success: true,
          data: [],
          pagination: { page: 1, limit: 3, total: 0, pages: 1 },
        }),
      ),
    );
    await conciliarMovimientosDia(h.db, client, { corte: CORTE, almacenId: 21, ahora: AHORA });
    const filas = () =>
      h.db.select().from(movimientoJustificacion).where(eq(movimientoJustificacion.movimientoId, 82031));
    const auto = (await filas()).find((j) => j.tipo === 'AUTO_RETIRADA');
    expect(auto?.sustituyeA).toBe(primero.id);

    // Y una persona, con la salida del fichero corregido.
    await importar('035-d', { corregida: { cn: '999943' } });
    expect((await vincular(82031, s.corregida!)).sustituyeA).toBe(auto!.id);
    expect(await filas()).toHaveLength(3);
    expect(await estado(82031)).toBe('justificado');
  });

  it('el vínculo hecho a mano tras anular sustituye al anulado', async () => {
    const imp = await importar('035-e', { otra: { cn: '999944' } });
    await h.db.insert(siwebMovimiento).values({ ...mov, id: 82041, cn: '999944' });
    const primero = await vincular(82041, s.otra!);
    await anular(imp);
    await importar('035-f', { otraBien: { cn: '999944' } });
    expect((await vincular(82041, s.otraBien!)).sustituyeA).toBe(primero.id);
  });
});
