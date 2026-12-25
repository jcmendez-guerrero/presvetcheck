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
  movimientoJustificacion,
  outbox,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  siwebMovimiento,
  siwebVariantMap,
  type DbHandle,
} from '@mmx/db';
import { conRolApp, createTestDb } from '@mmx/db/testing';
import { SiwebClient } from '../src/client';
import { OutboxService } from '../src/outbox';
import {
  conciliarMovimientosDia,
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
