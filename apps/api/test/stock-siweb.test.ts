import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { eq, like } from 'drizzle-orm';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import {
  auditEvent,
  cimavetMedicamento,
  cimavetPresentacion,
  dispensacion,
  distribuidor,
  importacion,
  outbox,
  recepcion,
  recepcionLinea,
  salidaImportada,
  siwebMovimiento,
} from '@mmx/db';
import { conRolApp } from '@mmx/db/testing';
import { OutboxService, SiwebClient, StockService, VariantResolver } from '@mmx/siweb';
import { SiwebStockPort } from '../src/puertos/stock';
import { politica } from '../src/deps';
import { api, entorno, type Entorno } from './entorno';

/** Escritura de stock en Siweb360 y conciliación de movimientos (specs/011): rutas, roles y errores. */
const BASE = 'https://siweb.test/api/public/';
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const client = new SiwebClient({
  baseUrl: BASE,
  token: 't',
  rps: 1000,
  sleep: async () => {},
  maxRetries: 0,
});

async function conSiweb(config: Record<string, string> = {}): Promise<Entorno> {
  const e = await entorno({ config: { ENTRY_CUTOVER_DATE: '2026-10-01', ...config } });
  e.deps.siweb = {
    client,
    resolver: null as never,
    bandeja: null as never,
    catalogo: null as never,
    outbox: new OutboxService(e.h.db, client, {
      modo: 'entries_only',
      almacenId: async () => 21,
      pruebaVigente: async () => null,
    }),
    stockActual: async () => ({ total_on_hand: 3 }),
    proveedores: async () => [],
  };
  return e;
}

describe('prueba de escritura y estado del stock (US4)', () => {
  it('solo administración; SKU sin TEST- → 400 y queda auditado', async () => {
    const { app, h } = await conSiweb();
    const body = { sku: 'TEST-0000-CN000000', confirmacion: 'SI' };
    expect((await api(app, 'dev-empleado', 'POST', '/api/admin/siweb/prueba-escritura', body)).status).toBe(
      403,
    );
    expect(
      (
        await api(app, 'dev-admin', 'POST', '/api/admin/siweb/prueba-escritura', {
          ...body,
          confirmacion: 'si',
        })
      ).status,
    ).toBe(400);
    const r = await api(app, 'dev-admin', 'POST', '/api/admin/siweb/prueba-escritura', {
      sku: 'ZOETIS-0001-CN570016',
      confirmacion: 'SI',
    });
    expect(r.status).toBe(400);
    expect((r.json as { error: { code: string } }).error.code).toBe('SKU_NO_TEST');
    const audit = await h.db
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.entidadId, 'ZOETIS-0001-CN570016'));
    expect(audit[0]?.despues).toMatchObject({ ok: false, motivo: 'SKU_NO_TEST' });
  });

  it('una prueba superada queda auditada y el estado del stock la muestra vigente', async () => {
    const { app } = await conSiweb();
    const ajustes: Array<{ notes?: string; quantity: number }> = [];
    server.use(
      http.get(`${BASE}inventory/warehouses`, () =>
        HttpResponse.json({ success: true, data: [{ id: 21, name: 'Farmacia' }] }),
      ),
      http.get(`${BASE}inventory/variants`, () =>
        HttpResponse.json({ success: true, data: [{ id: 5, sku: 'TEST-0000-CN000000' }] }),
      ),
      http.get(`${BASE}inventory/variants/:id/lots`, () =>
        HttpResponse.json({
          success: true,
          data: [{ id: 1, lot_code: 'TEST-20261014', expiry_date: '2027-10-14' }],
        }),
      ),
      http.get(`${BASE}inventory/variants/:id`, () =>
        HttpResponse.json({
          success: true,
          data: {
            id: 5,
            sku: 'TEST-0000-CN000000',
            is_infinite_stock: false,
            stock_levels: [
              { warehouse_id: 21, batch_number: 'TEST-20261014', expiry_date: '2027-10-14', available: 1 },
            ],
          },
        }),
      ),
      http.post(`${BASE}inventory/stock/adjustments`, async ({ request }) => {
        ajustes.push((await request.json()) as { notes?: string; quantity: number });
        return HttpResponse.json({
          success: true,
          data: { variant_id: 5, movement: { id: ajustes.length } },
        });
      }),
      http.get(`${BASE}inventory/movements`, () =>
        HttpResponse.json({
          success: true,
          data: ajustes.map((a, i) => ({
            id: i + 1,
            variant_id: 5,
            quantity: a.quantity,
            reason: 'x',
            notes: a.notes,
          })),
        }),
      ),
    );
    const antes = await api(app, 'dev-admin', 'GET', '/api/admin/estado-stock');
    expect(antes.json).toMatchObject({
      escrituraStock: 'off',
      fechaCorte: '2026-10-01',
      almacenStock: 'Farmacia',
    });
    const r = await api(app, 'dev-admin', 'POST', '/api/admin/siweb/prueba-escritura', {
      sku: 'TEST-0000-CN000000',
      confirmacion: 'SI',
    });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: true, coherente: true, historialOk: true, variantId: 5 });
    const estado = await api(app, 'dev-admin', 'GET', '/api/admin/estado-stock');
    expect(estado.json).toMatchObject({ pruebaEscrituraVigente: true });
    expect((await api(app, 'dev-empleado', 'GET', '/api/admin/estado-stock')).status).toBe(403);
  });
});

describe('envíos a Siweb360 en revisión (US2)', () => {
  it('cualquier usuario cierra; reenviar sigue siendo de administración', async () => {
    const { app, h } = await conSiweb();
    const [f] = await h.db
      .insert(outbox)
      .values({
        operation: 'stock_adjustment_entry',
        payload: { variant_id: 9001, warehouse_id: 21, quantity: 1, reason: 'purchase_receipt' },
        idempotencyKey: 'MMX-REC-api-test-L1', // gitleaks:allow (clave de prueba, no es un secreto)
        status: 'needs_reconciliation',
        lastError: 'No consta en Siweb360 a 2026-10-14T10:00:00.000Z',
      })
      .returning();
    const id = f!.id;
    const lista = await api(app, 'dev-empleado', 'GET', '/api/outbox/revision');
    expect(lista.status).toBe(200);
    expect(lista.json).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id, evidencia: expect.stringMatching(/No consta/) }),
      ]),
    );
    const reenviar = await api(app, 'dev-empleado', 'POST', `/api/admin/outbox/${id}/resolver`, {
      accion: 'reenviar',
      nota: 'No aplicado',
    });
    expect(reenviar.status).toBe(403);
    const corta = await api(app, 'dev-empleado', 'POST', `/api/outbox/${id}/cerrar`, {
      accion: 'revisado',
      nota: 'x',
    });
    expect(corta.status).toBe(400);
    const ok = await api(app, 'dev-empleado', 'POST', `/api/outbox/${id}/cerrar`, {
      accion: 'resuelto_a_mano',
      nota: 'Dado de alta a mano',
    });
    expect(ok.status).toBe(200);
    const [g] = await h.db.select().from(outbox).where(eq(outbox.id, id));
    expect(g).toMatchObject({ status: 'resolved_manually', resolvedBy: 'dev-empleado' });
    const otra = await api(app, 'dev-empleado', 'POST', `/api/outbox/${id}/cerrar`, {
      accion: 'revisado',
      nota: 'Otra vez',
    });
    expect(otra.status).toBe(409);
  });
});

describe('recepción finalizada con la escritura apagada (FR-013)', () => {
  it('solo administración la envía, una vez, sin precios y queda auditada', async () => {
    const { app, h } = await conSiweb();
    const [dist] = await h.db.select().from(distribuidor).limit(1);
    const [r] = await h.db
      .insert(recepcion)
      .values({ distribuidorId: dist!.id, fechaCompra: '2026-10-20', empleado: 'dev-empleado' })
      .returning();
    await h.db.insert(recepcionLinea).values({
      recepcionId: r!.id,
      numero: 1,
      cn: '570016',
      nombreFarmaco: 'CLAVUBAY',
      lote: 'D1',
      caducidad: '2028-12-31',
      unidades: 2,
      origenDatos: 'cimavet',
      empleado: 'x',
      siwebVariantId: 9001,
      actualizarPrecio: true,
      precioCoste: '3.10',
    });
    await h.db
      .update(recepcion)
      .set({ estado: 'FINALIZADA', syncEstado: 'ESCRITURA_DESACTIVADA' })
      .where(eq(recepcion.id, r!.id));
    const url = `/api/admin/recepciones/${r!.id}/enviar-siweb`;
    expect((await api(app, 'dev-empleado', 'POST', url, { nota: 'Se olvidó' })).status).toBe(403);
    const ok = await api(app, 'dev-admin', 'POST', url, { nota: 'No se dio de alta a mano' });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ encoladas: 1 });
    const filas = await h.db
      .select()
      .from(outbox)
      .where(eq(outbox.idempotencyKey, `MMX-REC-${r!.id}-L1`));
    expect(filas).toHaveLength(1);
    // Sin precio: el de entonces podría pisar uno más reciente.
    const todas = await h.db
      .select()
      .from(outbox)
      .where(like(outbox.idempotencyKey, `%${r!.id}%`));
    expect(todas).toHaveLength(1);
    const audit = await h.db.select().from(auditEvent).where(eq(auditEvent.entidadId, r!.id));
    expect(audit.map((x) => x.accion)).toContain('recepcion_enviar_siweb_manual');
    expect((await api(app, 'dev-admin', 'POST', url, { nota: 'Otra vez más' })).status).toBe(409);
  });
});

describe('movimientos de Siweb360 sin justificar (US3)', () => {
  it('lista, justifica, sustituye y valida', async () => {
    const { app, h } = await conSiweb();
    const base = {
      variantId: 9001,
      cn: '570016',
      warehouseId: 21,
      reason: 'damage',
      createdAtSiweb: new Date('2026-10-12T09:00:00Z'),
      leidoAt: new Date('2026-10-13T19:00:00Z'),
    };
    await h.db.insert(siwebMovimiento).values([
      { ...base, id: 910001, quantity: -1, batchNumber: 'A2026' },
      { ...base, id: 910002, quantity: 2, reason: 'purchase_receipt' },
      { ...base, id: 910003, quantity: -1, createdAtSiweb: new Date('2026-09-20T09:00:00Z') },
    ]);
    const l = await api(app, 'dev-empleado', 'GET', '/api/movimientos-siweb?estado=sin_justificar');
    expect(l.status).toBe(200);
    const ids = (l.json as { movimientos: Array<{ id: number }> }).movimientos.map((m) => m.id);
    expect(ids).toEqual(expect.arrayContaining([910001, 910002]));
    expect(ids).not.toContain(910003); // anterior al corte

    const justificar = (id: number, b: unknown) =>
      conRolApp(h, () => api(app, 'dev-empleado', 'POST', `/api/movimientos-siweb/${id}/justificar`, b));
    const mal = await justificar(910001, { tipo: 'MOTIVO', motivo: 'DEVOLUCION_CLIENTE', nota: 'No encaja' });
    expect(mal.status).toBe(422);
    expect((mal.json as { error: { code: string } }).error.code).toBe('MOTIVO_INCOMPATIBLE');
    expect((await justificar(910001, { tipo: 'MOTIVO', motivo: 'OTRO', nota: '' })).status).toBe(400);
    const ok = await justificar(910001, {
      tipo: 'MOTIVO',
      motivo: 'ROTURA',
      nota: 'Caja rota en el almacén',
    });
    expect(ok.status).toBe(200);
    const sust = await justificar(910001, {
      tipo: 'MOTIVO',
      motivo: 'CADUCADO',
      nota: 'Era un envase caducado',
    });
    expect((sust.json as { sustituyeA: string }).sustituyeA).toBe((ok.json as { id: string }).id);
    const despues = await api(app, 'dev-empleado', 'GET', '/api/movimientos-siweb?estado=sin_justificar');
    expect(
      (despues.json as { movimientos: Array<{ id: number }> }).movimientos.map((m) => m.id),
    ).not.toContain(910001);
    expect((await justificar(1, { tipo: 'MOTIVO', motivo: 'OTRO', nota: 'No existe' })).status).toBe(404);

    // Registro de bajas (FR-009d): la rotura sustituida queda como baja y anulación, y la vigente como baja.
    const reg = await api(
      app,
      'dev-empleado',
      'GET',
      '/api/registros/bajas?desde=2026-10-01&hasta=2026-10-31',
    );
    expect(reg.status).toBe(200);
    const filas = (reg.json as { tablas: Array<{ filas: unknown[][] }> }).tablas[0]!.filas;
    expect(filas.map((f) => [f[1], f[2], f[4], f[6], f[7]])).toEqual([
      ['BAJA', '570016', 'A2026', 1, 'Rotura'],
      ['ANULACIÓN BAJA', '570016', 'A2026', 1, 'Rotura'],
      ['BAJA', '570016', 'A2026', 1, 'Caducado'],
    ]);
  });

  it('candidatas para vincular: mismo código nacional y mismo día (T052)', async () => {
    const { app, h } = await conSiweb();
    const [dist] = await h.db.select().from(distribuidor).limit(1);
    const [r] = await h.db
      .insert(recepcion)
      .values({ distribuidorId: dist!.id, fechaCompra: '2026-10-22', empleado: 'dev-empleado' })
      .returning();
    const linea = {
      recepcionId: r!.id,
      nombreFarmaco: 'CLAVUBAY',
      unidades: 3,
      origenDatos: 'cimavet',
      empleado: 'x',
    };
    const [l1, l2] = await h.db
      .insert(recepcionLinea)
      .values([
        { ...linea, numero: 1, cn: '570016', lote: 'C1' },
        { ...linea, numero: 2, cn: '999901', lote: 'C2' },
      ])
      .returning();
    await h.db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, r!.id));
    const disp = {
      canal: 'presencial',
      conReceta: true,
      metodoCaptura: 'manual',
      cn: '570016',
      nombreFarmaco: 'CLAVUBAY',
      lote: 'C1',
      unidades: 1,
      empleado: 'dev-empleado',
    };
    const [mismoDia, otroDia] = await h.db
      .insert(dispensacion)
      .values([
        { ...disp, fechaVenta: new Date('2026-10-22T21:30:00Z') }, // 23:30 en Madrid
        { ...disp, fechaVenta: new Date('2026-10-22T22:30:00Z') }, // ya es día 23 en Madrid
      ])
      .returning();
    const base = {
      variantId: 9001,
      cn: '570016',
      warehouseId: 21,
      leidoAt: new Date('2026-10-23T19:00:00Z'),
    };
    await h.db.insert(siwebMovimiento).values([
      {
        ...base,
        id: 920001,
        quantity: 3,
        reason: 'manual',
        createdAtSiweb: new Date('2026-10-22T08:00:00Z'),
      },
      { ...base, id: 920002, quantity: -1, reason: 'sale', createdAtSiweb: new Date('2026-10-22T12:00:00Z') },
    ]);
    const cand = async (id: number) =>
      (
        (await api(app, 'dev-empleado', 'GET', `/api/movimientos-siweb/${id}/candidatos`)).json as {
          candidatos: Array<{ tipo: string; id: string }>;
        }
      ).candidatos;
    expect(await cand(920001)).toEqual([expect.objectContaining({ tipo: 'VINCULO_RECEPCION', id: l1!.id })]);
    const ventas = (await cand(920002)).map((c) => c.id);
    expect(ventas).toContain(mismoDia!.id);
    expect(ventas).not.toContain(otroDia!.id);
    expect((await api(app, 'dev-empleado', 'GET', '/api/movimientos-siweb/1/candidatos')).status).toBe(404);
    // La API no acepta un vínculo fuera de la lista: otra venta de otro día, o una línea de otro código nacional.
    for (const [mov, body] of [
      [920002, { tipo: 'VINCULO_DISPENSACION', dispensacionId: otroDia!.id }],
      [920001, { tipo: 'VINCULO_RECEPCION', recepcionLineaId: l2!.id }],
      [920001, { tipo: 'VINCULO_DISPENSACION', dispensacionId: mismoDia!.id }],
    ] as const) {
      const r409 = await api(app, 'dev-empleado', 'POST', `/api/movimientos-siweb/${mov}/justificar`, {
        ...body,
        nota: 'Vínculo que no corresponde',
      });
      expect(r409.status).toBe(409);
    }
    // Con los permisos de producción (specs/029).
    for (const [mov, body] of [
      [920001, { tipo: 'VINCULO_RECEPCION', recepcionLineaId: l1!.id }],
      [920002, { tipo: 'VINCULO_DISPENSACION', dispensacionId: mismoDia!.id }],
    ] as const) {
      const v = await conRolApp(h, () =>
        api(app, 'dev-empleado', 'POST', `/api/movimientos-siweb/${mov}/justificar`, {
          ...body,
          nota: 'Vinculado a mano',
        }),
      );
      expect(v.status).toBe(200);
    }
  });

  it('vincula una salida importada sin crear una baja ni cambiar el registro de salidas (specs/035)', async () => {
    const { app, h } = await conSiweb();
    const [imp] = await h.db
      .insert(importacion)
      .values({ tipo: 'salidas', fichero: 'x.csv', sha256: '035', filas: 1, creadaPor: 'dev-admin' })
      .returning();
    const [s] = await h.db
      .insert(salidaImportada)
      .values({
        importacionId: imp!.id,
        fila: 2,
        fecha: '2026-10-20',
        plantilla: 'A',
        nombreFarmaco: 'CLAVUBAY',
        cn: '570016',
        lote: 'IMP-1',
        unidades: 1,
        unidadesTexto: '1',
      })
      .returning();
    await h.db.insert(siwebMovimiento).values(
      [925001, 925002].map((id) => ({
        id,
        variantId: 9001,
        cn: '570016',
        warehouseId: 21,
        quantity: -1,
        reason: 'sale_shipment',
        createdAtSiweb: new Date('2026-10-20T13:22:00Z'),
        leidoAt: new Date('2026-10-20T19:00:00Z'),
      })),
    );
    const registros = async () => {
      const r = await Promise.all(
        ['bajas?', 'salidas?plantilla=A&'].map((x) =>
          api(app, 'dev-empleado', 'GET', `/api/registros/${x}desde=2026-10-20&hasta=2026-10-20`),
        ),
      );
      expect(r.map((x) => x.status)).toEqual([200, 200]);
      return r.map((x) => (x.json as { tablas: Array<{ filas: unknown[][] }> }).tablas.map((t) => t.filas));
    };
    const antes = await registros();
    expect(JSON.stringify(antes)).toContain('IMP-1');
    const c = await api(app, 'dev-empleado', 'GET', '/api/movimientos-siweb/925001/candidatos');
    expect(c.json).toEqual({
      candidatos: [
        {
          tipo: 'VINCULO_SALIDA_IMPORTADA',
          id: s!.id,
          fecha: '2026-10-20',
          nombre: 'CLAVUBAY',
          lote: 'IMP-1',
          unidades: 1,
        },
      ],
    });
    const vincular = (id: number, body: object) =>
      conRolApp(h, () =>
        api(app, 'dev-empleado', 'POST', `/api/movimientos-siweb/${id}/justificar`, {
          tipo: 'VINCULO_SALIDA_IMPORTADA',
          nota: 'Venta importada',
          ...body,
        }),
      );
    expect((await vincular(925001, {})).status).toBe(400);
    expect((await vincular(925001, { salidaImportadaId: s!.id, nota: 'x' })).status).toBe(400);
    expect((await vincular(925001, { salidaImportadaId: s!.id })).status).toBe(200);
    const repetida = await vincular(925002, { salidaImportadaId: s!.id });
    expect(repetida.status).toBe(409);
    expect((repetida.json as { error: { mensaje: string } }).error.mensaje).toMatch(/unidades/);
    expect(await registros()).toEqual(antes);
    const audit = await h.db.select().from(auditEvent).where(eq(auditEvent.entidadId, '925001'));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor: 'dev-empleado',
      accion: 'movimiento_justificar',
      despues: { tipo: 'VINCULO_SALIDA_IMPORTADA', salidaImportadaId: s!.id, nota: 'Venta importada' },
    });
  });

  it('una entrega registrada después se vincula por su día de entrega (specs/035)', async () => {
    const { app, h } = await conSiweb();
    const [d] = await h.db
      .insert(dispensacion)
      .values({
        canal: 'presencial',
        conReceta: true,
        metodoCaptura: 'manual',
        cn: '570016',
        nombreFarmaco: 'CLAVUBAY',
        lote: 'C1',
        unidades: 1,
        empleado: 'dev-veterinaria',
        fechaVenta: new Date('2026-10-22T10:00:00Z'),
        fechaOriginal: '2026-10-14',
      })
      .returning();
    const mov = {
      variantId: 9001,
      cn: '570016',
      warehouseId: 21,
      quantity: -1,
      reason: 'sale_shipment',
      leidoAt: new Date('2026-10-22T19:00:00Z'),
    };
    await h.db.insert(siwebMovimiento).values([
      // El día 14 en Madrid, con el dígito de control.
      { ...mov, id: 926001, cn: '5700167', createdAtSiweb: new Date('2026-10-13T22:30:00Z') },
      { ...mov, id: 926002, createdAtSiweb: new Date('2026-10-22T12:00:00Z') },
    ]);
    const cand = async (id: number) =>
      (
        (await api(app, 'dev-empleado', 'GET', `/api/movimientos-siweb/${id}/candidatos`)).json as {
          candidatos: Array<{ id: string }>;
        }
      ).candidatos.filter((c) => c.id === d!.id);
    expect(await cand(926001)).toEqual([expect.objectContaining({ fecha: '2026-10-14' })]);
    expect(await cand(926002)).toEqual([]);
    const v = await conRolApp(h, () =>
      api(app, 'dev-empleado', 'POST', '/api/movimientos-siweb/926001/justificar', {
        tipo: 'VINCULO_DISPENSACION',
        dispensacionId: d!.id,
        nota: 'Entregada el 14',
      }),
    );
    expect(v.status).toBe(200);
  });

  it('entradas justificadas: solo las de psicótropos van al registro, como ALTA (FR-009e)', async () => {
    const { app, h } = await conSiweb();
    const [psico] = await h.db
      .select({ cn: cimavetPresentacion.cn })
      .from(cimavetPresentacion)
      .innerJoin(cimavetMedicamento, eq(cimavetMedicamento.nregistro, cimavetPresentacion.nregistro))
      .where(eq(cimavetMedicamento.psicotropo, true))
      .limit(1);
    const base = {
      variantId: 9002,
      warehouseId: 21,
      quantity: 2,
      reason: 'manual',
      batchNumber: 'P1',
      createdAtSiweb: new Date('2026-11-03T09:00:00Z'),
      leidoAt: new Date('2026-11-03T19:00:00Z'),
    };
    await h.db.insert(siwebMovimiento).values([
      { ...base, id: 930001, cn: psico!.cn },
      { ...base, id: 930002, cn: '570016' },
    ]);
    for (const id of [930001, 930002])
      expect(
        (
          await api(app, 'dev-empleado', 'POST', `/api/movimientos-siweb/${id}/justificar`, {
            tipo: 'MOTIVO',
            motivo: 'REVISION_INVENTARIO',
            nota: 'Recuento al alza',
          })
        ).status,
      ).toBe(200);
    const filas = async (registro: string) =>
      (
        (
          await api(
            app,
            'dev-empleado',
            'GET',
            `/api/registros/${registro}?desde=2026-11-03&hasta=2026-11-03`,
          )
        ).json as { tablas: Array<{ filas: unknown[][] }> }
      ).tablas[0]!.filas;
    const p = await filas('psicotropos');
    expect(p.map((f) => [f[0], f[4], f[5]])).toEqual([[psico!.cn, 'ALTA', 2]]);
    expect(await filas('bajas')).toEqual([]);
  });

  it('devolución de cliente: pide la dispensación y ofrece las suyas (specs/030)', async () => {
    const { app, h } = await conSiweb();
    const at = new Date('2026-10-20T09:00:00Z');
    const [disp] = await h.db
      .insert(dispensacion)
      .values({
        canal: 'presencial',
        conReceta: false,
        metodoCaptura: 'manual',
        cn: '999930',
        nombreFarmaco: 'X',
        lote: 'DV-1',
        unidades: 1,
        empleado: 'dev-empleado',
        fechaVenta: new Date('2026-10-19T09:00:00Z'),
      })
      .returning();
    await h.db.insert(siwebMovimiento).values({
      id: 935001,
      variantId: 1,
      cn: '999930',
      quantity: 1,
      reason: 'manual',
      createdAtSiweb: at,
      leidoAt: at,
    });
    const url = '/api/movimientos-siweb/935001';
    expect((await api(app, null, 'GET', `${url}/dispensaciones`)).status).toBe(401);
    const l = await api(app, 'dev-empleado', 'GET', `${url}/dispensaciones`);
    expect(l.json).toEqual({
      dispensaciones: [{ id: disp!.id, fecha: '2026-10-19', lote: 'DV-1', unidades: 1, anulada: false }],
    });
    const body = { tipo: 'MOTIVO', motivo: 'DEVOLUCION_CLIENTE', nota: 'Se entregó otro' };
    const mal = await api(app, 'dev-empleado', 'POST', `${url}/justificar`, body);
    expect([mal.status, mal.json.error.code]).toEqual([422, 'DEVOLUCION_CLIENTE_SIN_DISPENSACION']);
    const ok = await api(app, 'dev-empleado', 'POST', `${url}/justificar`, {
      ...body,
      errorDispensacion: true,
      dispensacionId: disp!.id,
    });
    expect(ok.status).toBe(200);
  });

  it('sin fecha de corte la bandeja está vacía', async () => {
    const { app } = await conSiweb({ ENTRY_CUTOVER_DATE: '' });
    const r = await api(app, 'dev-empleado', 'GET', '/api/movimientos-siweb');
    expect(r.json).toEqual({ corte: null, movimientos: [] });
  });
});

describe('existencias de las fracciones (specs/031)', () => {
  const variante = (id: number, o: Record<string, unknown> = {}) => ({
    id,
    sku: `P-V${id}`,
    is_infinite_stock: false,
    stock_levels: [
      { warehouse_id: 21, batch_number: `L${id}`, expiry_date: '2027-10-14', available: id },
      { warehouse_id: 22, batch_number: 'OTRO-ALMACEN', expiry_date: '2027-10-14', available: 9 },
    ],
    ...o,
  });
  async function puerto(variantes: Record<number, unknown>, r: Record<string, unknown> = {}) {
    const { deps } = await entorno();
    const leidas: number[] = [];
    server.use(
      http.get(`${BASE}inventory/variants/:id/lots`, () => HttpResponse.json({ success: true, data: [] })),
      http.get(`${BASE}inventory/variants/:id`, ({ params }) => {
        const id = Number(params.id);
        leidas.push(id);
        return variantes[id]
          ? HttpResponse.json({ success: true, data: variantes[id] })
          : HttpResponse.json({ error: 'caído' }, { status: 503 });
      }),
    );
    const resolver = {
      resolver: async () => ({
        estado: 'MAPEADO',
        variantes: [{ variantId: 1, sku: 'P', metodo: 'manual' }],
      }),
      fracciones: async () => ({
        fracciones: [
          { variantId: 2, sku: 'P-V2', formato: 'comprimido', contenido: 1 },
          { variantId: 3, sku: 'P-V3', formato: 'blíster 10 comprimidos', contenido: 10 },
        ],
        porClasificar: 1,
        comprobado: true,
      }),
      ...r,
    } as unknown as VariantResolver;
    const p = new SiwebStockPort(resolver, new StockService(client, async () => 21), () => politica(deps));
    return { p, leidas };
  }
  const TODAS = { 1: variante(1), 2: variante(2), 3: variante(3) };

  it('cada formato con sus lotes; las cajas no suman fracciones ni comparten caché', async () => {
    const { p, leidas } = await puerto(TODAS);
    const cajas = await p.lotes('599970', null);
    expect(cajas.lotes.map((l) => [l.lote, l.disponible])).toEqual([['L1', 1]]);
    const f = await p.fracciones('599970');
    expect(f.formatos.map((x) => [x.formato, x.contenido, x.lotes.map((l) => l.lote)])).toEqual([
      ['comprimido', 1, ['L2']],
      ['blíster 10 comprimidos', 10, ['L3']],
    ]);
    expect(f.porClasificar).toBe(1);
    expect((await p.lotes('599970', null)).lotes).toEqual(cajas.lotes);
    expect(leidas.sort()).toEqual([1, 2, 3]);
  });

  it('existencias ilimitadas: fuera, con aviso', async () => {
    const { p } = await puerto({ ...TODAS, 2: variante(2, { is_infinite_stock: true }) });
    const f = await p.fracciones('599970');
    expect(f.formatos.map((x) => x.variantId)).toEqual([3]);
    expect(f.avisos.map((a) => a.code)).toEqual(['STOCK_ILIMITADO_CONFIGURACION']);
  });

  it('error de lectura, o sin saber si las hay → NO_DISPONIBLE', async () => {
    const { p } = await puerto({ 1: variante(1), 2: variante(2) });
    const f = await p.fracciones('599970');
    expect(f.estado).toBe('NO_DISPONIBLE');
    expect(f.formatos.every((x) => x.lotes.length === 0)).toBe(true);
    const sinDatos = { fracciones: [], porClasificar: 0, comprobado: false };
    const { p: q } = await puerto(TODAS, { fracciones: async () => sinDatos });
    expect((await q.fracciones('599970')).estado).toBe('NO_DISPONIBLE');
    const { p: r } = await puerto(TODAS, { fracciones: async () => Promise.reject(new Error('bd')) });
    expect((await r.fracciones('599970')).estado).toBe('NO_DISPONIBLE');
  });

  it('solo hay productos de fracción → 0 cajas, no «sin relacionar»', async () => {
    const { p } = await puerto(TODAS, {
      resolver: async () => ({ estado: 'NO_ENCONTRADO', candidatos: [], soloFracciones: true }),
    });
    expect(await p.lotes('599970', null)).toEqual({ estado: 'OK', lotes: [], avisos: [] });
  });
});

describe('caja o fracción: lo indica una persona (specs/031, historia 3)', () => {
  const RUTA = '/api/admin/mapeo-siweb';
  const datos = JSON.parse(
    readFileSync(resolve(__dirname, '../../../fixtures/siweb/variants-fracciones.json'), 'utf8'),
  ).data as { id: number }[];
  async function montar() {
    const e = await conSiweb();
    e.deps.siweb!.resolver = new VariantResolver(e.h.db, client, e.deps.config.SIWEB_SKU_CN_REGEX);
    server.use(
      http.get(`${BASE}inventory/variants`, ({ request }) => {
        const s = new URL(request.url).searchParams.get('search') ?? '';
        const data = datos.filter((v) => JSON.stringify(v).includes(s));
        return HttpResponse.json({
          success: true,
          data,
          pagination: { page: 1, limit: 200, total: data.length, pages: 1 },
        });
      }),
      http.get(`${BASE}inventory/variants/:id`, ({ params }) =>
        HttpResponse.json({ success: true, data: datos.find((v) => v.id === Number(params.id)) }),
      ),
    );
    const tipos = async () =>
      (await api(e.app, 'dev-empleado', 'POST', `${RUTA}/resolver`, { cn: '599979' })).json.productos.map(
        (p: { variantId: number; tipo: string | null }) => [p.variantId, p.tipo],
      );
    return { e, tipos };
  }

  it('se ven los tres productos; clasificar el dudoso queda guardado y auditado', async () => {
    const { e, tipos } = await montar();
    expect(await tipos()).toEqual([
      [9111, 'caja'],
      [9112, null],
      [9113, 'fraccion'],
    ]);
    const cuerpo = { cn: '599979', variantId: 9112, tipo: 'fraccion' };
    const sinFormato = await api(e.app, 'dev-empleado', 'PUT', RUTA, { ...cuerpo, formato: ' ' });
    expect(sinFormato.status).toBe(400);
    expect(sinFormato.json.error.detalles.campo).toBe('formato');
    const r = await api(e.app, 'dev-empleado', 'PUT', RUTA, {
      ...cuerpo,
      formato: 'comprimido',
      contenido: 1,
    });
    expect(r.status).toBe(200);
    expect(r.json.preguntarRenombrado).toBe(false);
    expect(await tipos()).toContainEqual([9112, 'fraccion']);
    const [a] = await e.h.db.select().from(auditEvent).where(eq(auditEvent.accion, 'siweb_formato_manual'));
    expect(a).toMatchObject({ antes: { tipo: null }, despues: { tipo: 'fraccion', formato: 'comprimido' } });

    // Relacionarlo como caja sin decirlo se rechaza; diciéndolo, se cambia.
    const sinTipo = await api(e.app, 'dev-empleado', 'PUT', RUTA, { cn: '599979', variantId: 9112 });
    expect(sinTipo.status).toBe(400);
    expect(sinTipo.json.error.code).toBe('VALIDACION');
    expect((await api(e.app, 'dev-empleado', 'PUT', RUTA, { ...cuerpo, tipo: 'caja' })).status).toBe(200);
    expect(await tipos()).toContainEqual([9112, 'caja']);
  });

  it('la lista completa es solo de administración', async () => {
    const { e, tipos } = await montar();
    await tipos();
    expect((await api(e.app, 'dev-empleado', 'GET', RUTA)).status).toBe(403);
    expect((await api(e.app, 'dev-admin', 'GET', RUTA)).status).toBe(200);
  });
});
