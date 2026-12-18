import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import {
  auditEvent,
  distribuidor,
  importacion,
  lineasRetiradaPendientes,
  outbox,
  retirada,
  retiradaLinea,
  siwebVariantMap,
} from '@mmx/db';
import { RegistrosService, generarReporteSemanal } from '@mmx/reports';
import { RetiradasService } from '../src/servicios/retiradas';
import { OutboxService, SiwebClient } from '@mmx/siweb';
import { api, entorno, type Entorno } from './entorno';

/** Retiradas con albarán (specs/018): rutas, roles, validación, numeración, anulación y escritura en Siweb360. */
const CN = '570016';
const linea = (o: Record<string, unknown> = {}) => ({
  cn: CN,
  lote: 'CLV-2611',
  caducidad: '2026-11-30',
  unidades: 1,
  motivo: 'CADUCADO',
  actualizarStock: false,
  proveedor: null,
  ...o,
});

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

/** Entorno con outbox de Siweb360 (sin enviar nada: sin prueba de escritura vigente no se despacha). */
async function conSiweb(modo: 'entries_only' | 'entries_and_withdrawals'): Promise<Entorno> {
  const e = await entorno({ config: { ENTRY_CUTOVER_DATE: '2026-10-01', SIWEB_STOCK_WRITE_MODE: modo } });
  e.deps.siweb = {
    client,
    resolver: null as never,
    bandeja: null as never,
    catalogo: null as never,
    outbox: new OutboxService(e.h.db, client, {
      modo,
      almacenId: async () => 21,
      pruebaVigente: async () => null,
      pruebaSalidaVigente: async () => null,
    }),
    stockActual: async () => ({}),
    proveedores: async () => [],
  };
  return e;
}

describe('retiradas: relleno de una línea', () => {
  it('nombre CIMAVet y stock por lote; CN desconocido → 404', async () => {
    const { app } = await entorno();
    const r = await api(app, 'dev-empleado', 'GET', `/api/retiradas/lotes?cn=${CN}`);
    expect(r.status).toBe(200);
    expect(r.json.nombre).toMatch(/CLAVUBAY/i);
    expect(r.json.stock).toEqual(expect.arrayContaining([{ lote: 'clv-2611', unidades: 2 }]));
    const x = await api(app, 'dev-empleado', 'GET', '/api/retiradas/lotes?cn=000001');
    expect(x.status).toBe(404);
    expect(x.json.error.code).toBe('RETIRADA_CN_DESCONOCIDO');
  });
});

describe('retiradas: confirmar', () => {
  it('sin sesión → 401; confirma, numera sin huecos y audita', async () => {
    const { app, h } = await entorno();
    expect((await api(app, null, 'POST', '/api/retiradas', { lineas: [linea()] })).status).toBe(401);
    const a = await api(app, 'dev-empleado', 'POST', '/api/retiradas', { lineas: [linea()] });
    const b = await api(app, 'dev-veterinaria', 'POST', '/api/retiradas', { lineas: [linea()] });
    expect(a.status).toBe(201);
    expect(a.json.numero).toMatch(/^RET-2026-\d{4}$/);
    const n = (s: string) => Number(s.slice(-4));
    expect(n(b.json.numero)).toBe(n(a.json.numero) + 1);
    // Sin marcar: no se escribe nada y se recuerda dar la salida a mano.
    expect(a.json.escrituraStock).toBe('no_marcada');
    expect(a.json.recordatorios).toEqual([{ cn: CN, lote: 'CLV-2611', unidades: 1 }]);
    const aud = await h.db.select().from(auditEvent).where(eq(auditEvent.entidadId, a.json.id));
    expect(aud.map((x) => x.accion)).toContain('retirada_confirmar');
  });

  it.each([
    ['alerta sin referencia', { motivo: 'ALERTA_SANITARIA' }, 'RETIRADA_REFERENCIA_ALERTA'],
    ['otro sin nota', { motivo: 'OTRO' }, 'RETIRADA_NOTA_OBLIGATORIA'],
    ['devolución sin proveedor', { motivo: 'DEVOLUCION_PROVEEDOR' }, 'RETIRADA_PROVEEDOR_OBLIGATORIO'],
  ])('rechaza %s', async (_, o, code) => {
    const { app } = await entorno();
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', { lineas: [linea(o)] });
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe(code);
  });

  it('rechaza unidades 0 y una devolución con dos proveedores', async () => {
    const { app } = await entorno();
    expect(
      (await api(app, 'dev-empleado', 'POST', '/api/retiradas', { lineas: [linea({ unidades: 0 })] })).status,
    ).toBe(400);
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [
        linea({ motivo: 'DEVOLUCION_PROVEEDOR', proveedor: { texto: 'Proveedor A' } }),
        linea({ motivo: 'DEVOLUCION_PROVEEDOR', proveedor: { texto: 'Proveedor B' } }),
      ],
    });
    expect(r.json.error.code).toBe('RETIRADA_PROVEEDOR_MIXTO');
  });

  it('avisa del stock insuficiente o no consultado sin bloquear', async () => {
    const { app, stock } = await entorno();
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', { lineas: [linea({ unidades: 9 })] });
    expect(r.status).toBe(201);
    const d = await api(app, 'dev-empleado', 'GET', `/api/retiradas/${r.json.id}`);
    expect(d.json.lineas[0]).toMatchObject({ avisoStock: 'STOCK_INSUFICIENTE', stockLeido: 2 });
    stock.noDisponible.add(CN);
    const r2 = await api(app, 'dev-empleado', 'POST', '/api/retiradas', { lineas: [linea()] });
    const d2 = await api(app, 'dev-empleado', 'GET', `/api/retiradas/${r2.json.id}`);
    expect(d2.json.lineas[0]).toMatchObject({ avisoStock: 'STOCK_NO_CONSULTADO', stockLeido: null });
  });

  it('todos los proveedores de la app para elegir; un nombre escrito que ya existe se guarda como ese proveedor (FR-005)', async () => {
    const { app, h } = await entorno();
    const dists = await h.db.select().from(distribuidor);
    const lista = await api(app, 'dev-empleado', 'GET', '/api/retiradas/proveedores');
    expect(lista.status).toBe(200);
    expect(lista.json.map((x: { id: string }) => x.id).sort()).toEqual(dists.map((d) => d.id).sort());
    const d = dists[0]!;
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ lote: 'NOMBRE-1', proveedor: { texto: `  ${d.nombre.toUpperCase()} ` } })],
    });
    expect(r.status).toBe(201);
    const det = await api(app, 'dev-admin', 'GET', `/api/retiradas/${r.json.id}`);
    expect(det.json.lineas[0].proveedor).toBe(d.nombre);
    const [fila] = await h.db.select().from(retiradaLinea).where(eq(retiradaLinea.retiradaId, r.json.id));
    expect(fila).toMatchObject({ distribuidorId: d.id, proveedorTexto: null });
  });

  it('caducidad mes/año → último día; proveedor de la app; filtro por lote', async () => {
    const { app, h } = await entorno();
    const [dist] = await h.db.select().from(distribuidor).limit(1);
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [
        linea({
          lote: 'ZZ-UNICO',
          caducidad: '2027-02',
          motivo: 'DEVOLUCION_PROVEEDOR',
          proveedor: { distribuidorId: dist!.id },
        }),
      ],
    });
    expect(r.status).toBe(201);
    const d = await api(app, 'dev-admin', 'GET', `/api/retiradas/${r.json.id}`);
    expect(d.json.lineas[0]).toMatchObject({
      caducidad: '2027-02-28',
      proveedor: dist!.nombre,
      origenDatos: 'manual',
    });
    const l = await api(app, 'dev-empleado', 'GET', '/api/retiradas?lote=zz-unico');
    expect(l.json.map((x: { id: string }) => x.id)).toEqual([r.json.id]);
  });
});

describe('retiradas: listado y filtros (US3)', () => {
  it.each<[string, (fecha: string) => string, ('A' | 'B')[]]>([
    ['sin filtros', () => '', ['A', 'B']],
    ['desde/hasta del día', (f) => `desde=${f}&hasta=${f}`, ['A', 'B']],
    ['desde mañana', (f) => `desde=${f.slice(0, 8)}${String(Number(f.slice(8)) + 1).padStart(2, '0')}`, []],
    ['motivo', () => 'motivo=ALERTA_SANITARIA', ['B']],
    ['proveedor (texto parcial, sin mayúsculas)', () => 'proveedor=farmavet', ['B']],
    ['código nacional', () => `cn=${CN}`, ['A', 'B']],
    ['lote', () => 'lote=fil-a', ['A']],
  ])('%s', async (_n, filtro, esperadas) => {
    const { app } = await entorno();
    const a = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ lote: 'FIL-A' })],
    });
    const b = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [
        linea({
          lote: 'FIL-B',
          motivo: 'ALERTA_SANITARIA',
          referenciaAlerta: 'AEMPS 01/2026',
          proveedor: { texto: 'FarmaVet Norte' },
        }),
      ],
    });
    const fecha = (await api(app, 'dev-admin', 'GET', `/api/retiradas/${a.json.id}`)).json.fecha as string;
    const ids = { [a.json.id]: 'A', [b.json.id]: 'B' } as Record<string, 'A' | 'B'>;
    const l = await api(app, 'dev-admin', 'GET', `/api/retiradas?${filtro(fecha)}`);
    expect(l.status).toBe(200);
    expect(
      l.json
        .map((x: { id: string }) => ids[x.id])
        .filter(Boolean)
        .sort(),
    ).toEqual(esperadas);
  });

  it('estado, pendienteSiweb e importada derivados', async () => {
    const { app, deps } = await entorno();
    const a = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ lote: 'EST-A' })],
    });
    await api(app, 'dev-empleado', 'POST', `/api/retiradas/${a.json.id}/anular`, {
      motivo: 'Lote equivocado',
    });
    const b = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ lote: 'EST-B' })],
    });
    const ver = async () =>
      Object.fromEntries(
        (await api(app, 'dev-admin', 'GET', '/api/retiradas')).json
          .filter((x: { id: string }) => [a.json.id, b.json.id].includes(x.id))
          .map((x: { id: string; estado: string; pendienteSiweb: boolean; importada: boolean }) => [
            x.id === a.json.id ? 'A' : 'B',
            [x.estado, x.pendienteSiweb, x.importada],
          ]),
      );
    expect(await ver()).toEqual({ A: ['anulada', false, false], B: ['vigente', false, false] });
    // Pasado el plazo sin vínculo, la vigente queda pendiente en Siweb360; la anulada nunca.
    const reloj = deps.clock;
    deps.clock = {
      now: () => ({ epochMilliseconds: reloj.now().epochMilliseconds + 30 * 86_400_000 }),
    } as never;
    expect(await ver()).toEqual({ A: ['anulada', false, false], B: ['vigente', true, false] });
  });
});

describe('retiradas: numeración en paralelo', () => {
  it('10 confirmaciones a la vez: números consecutivos, sin duplicados ni huecos', async () => {
    const { app } = await entorno();
    const rs = await Promise.all(
      Array.from({ length: 10 }, () =>
        api(app, 'dev-empleado', 'POST', '/api/retiradas', { lineas: [linea()] }),
      ),
    );
    expect(rs.every((r) => r.status === 201)).toBe(true);
    const nums = rs.map((r) => Number(r.json.numero.slice(-4))).sort((a, b) => a - b);
    expect(nums).toEqual(Array.from({ length: 10 }, (_, i) => nums[0]! + i));
  });
});

describe('retiradas: pendientes en Siweb360', () => {
  it('pasado el plazo sale la vigente; nunca una anulada ni una importada', async () => {
    const { app, deps, h } = await entorno();
    const vigente = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ lote: 'PEND-1' })],
    });
    const anulada = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ lote: 'PEND-2' })],
    });
    await api(app, 'dev-empleado', 'POST', `/api/retiradas/${anulada.json.id}/anular`, {
      motivo: 'Error de lote',
    });
    const svc = new RetiradasService(deps);
    const lineas = await svc.prepararLineas([linea({ lote: 'PEND-3' }) as never], { conStock: false });
    const [imp] = await h.db
      .insert(importacion)
      .values({ tipo: 'retiradas', fichero: 'x.xlsx', sha256: 'abc', filas: 1, creadaPor: 'dev-admin' })
      .returning();
    await h.db.transaction((tx) =>
      svc.insertar(tx, {
        fecha: '2026-10-01',
        nota: null,
        importacionId: imp!.id,
        actor: 'dev-admin',
        ahora: new Date(),
        lineas,
      }),
    );
    const lotes = async (dias: number) =>
      (
        await lineasRetiradaPendientes(
          h.db,
          new Date(Date.parse('2026-10-14T10:00:00Z') + dias * 86_400_000),
          7,
        )
      )
        .map((l) => l.lote)
        .filter((l) => l.startsWith('PEND-'));
    expect(await lotes(3)).toEqual([]);
    expect(await lotes(30)).toEqual(['PEND-1']);
    expect(vigente.status).toBe(201);
    const p = await api(app, 'dev-empleado', 'GET', '/api/pendientes');
    expect(p.json.retiradasSiweb).toEqual([]);
    const hojas = await generarReporteSemanal(
      { db: h.db, cipher: deps.cipher, lotesProximos: null, producto_no_valido: [] },
      { desde: '2026-11-02', hasta: '2026-11-08' },
      '2026-11-10',
    );
    const hoja = hojas.find((t) => t.nombre === '5d Retiradas sin baja Siweb')!;
    expect(hoja.filas.map((f) => f[4]).filter((l) => String(l).startsWith('PEND-'))).toEqual(['PEND-1']);
  });
});

describe('retiradas en los registros (bajas y psicótropos)', () => {
  it('BAJA por línea; la anulación añade ANULACIÓN BAJA; un psicótropo baja el saldo de su lote', async () => {
    const { app, deps } = await entorno({ stock: {} });
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ cn: '570681', lote: 'PSI-1', unidades: 2, motivo: 'ROTURA' })],
    });
    expect(r.status).toBe(201);
    await api(app, 'dev-empleado', 'POST', `/api/retiradas/${r.json.id}/anular`, {
      motivo: 'Me equivoqué de lote',
    });
    const reg = new RegistrosService(deps);
    const bajas = (await reg.bajas('2026-10-01', '2026-10-31')).filter((b) => b.referencia === r.json.numero);
    expect(bajas.map((b) => [b.tipo, b.lote, b.unidades, b.motivo, b.origen])).toEqual([
      ['BAJA', 'PSI-1', 2, 'Rotura', 'app'],
      ['ANULACIÓN BAJA', 'PSI-1', 2, 'Rotura', 'app'],
    ]);
    const psico = (await reg.psicotropos('2026-10-01', '2026-10-31')).filter((m) => m.lote === 'PSI-1');
    expect(psico.map((m) => m.tipo).sort()).toEqual(['ANULACIÓN BAJA', 'BAJA']);
  });
});

describe('retiradas: anular', () => {
  it('anula una vez con motivo; la segunda → 409; motivo corto → 400', async () => {
    const { app } = await entorno();
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', { lineas: [linea()] });
    const url = `/api/retiradas/${r.json.id}/anular`;
    expect((await api(app, 'dev-empleado', 'POST', url, { motivo: 'no' })).status).toBe(400);
    const a = await api(app, 'dev-empleado', 'POST', url, { motivo: 'Error de lote' });
    expect(a.status).toBe(200);
    expect(a.json.recordatorios).toEqual([]);
    const b = await api(app, 'dev-empleado', 'POST', url, { motivo: 'Error de lote' });
    expect(b.status).toBe(409);
    expect(b.json.error.code).toBe('RETIRADA_YA_ANULADA');
    const d = await api(app, 'dev-empleado', 'GET', `/api/retiradas/${r.json.id}`);
    expect(d.json.estado).toBe('anulada');
  });
});

describe('retiradas: escritura en Siweb360 (constitución 1.2.0)', () => {
  it('con entries_only la línea marcada no se encola y se recuerda', async () => {
    const { app, h } = await conSiweb('entries_only');
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ actualizarStock: true })],
    });
    expect(r.json.escrituraStock).toBe('desactivada');
    expect(r.json.recordatorios).toHaveLength(1);
    const [cab] = await h.db.select().from(retirada).where(eq(retirada.id, r.json.id));
    expect(
      await h.db
        .select()
        .from(outbox)
        .where(eq(outbox.idempotencyKey, `MMX-RET-${cab!.id}-L1`)),
    ).toEqual([]);
  });

  it('con entries_and_withdrawals encola −unidades con la clave MMX-RET; anular descarta la cola o recuerda lo enviado', async () => {
    const { app, h } = await conSiweb('entries_and_withdrawals');
    await h.db
      .insert(siwebVariantMap)
      .values({ cn: CN, variantId: 4242, metodo: 'manual' })
      .onConflictDoNothing();
    server.use(http.all(`${BASE}*`, () => HttpResponse.json({}, { status: 500 })));
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ actualizarStock: true, unidades: 2, motivo: 'ROTURA' }), linea({ lote: 'CLV-2705' })],
    });
    expect(r.json.escrituraStock).toBe('encolada');
    expect(r.json.recordatorios).toEqual([{ cn: CN, lote: 'CLV-2705', unidades: 1 }]);
    const [o] = await h.db
      .select()
      .from(outbox)
      .where(eq(outbox.idempotencyKey, `MMX-RET-${r.json.id}-L1`));
    expect(o).toMatchObject({ operation: 'stock_adjustment_withdrawal', status: 'pending' });
    expect(o!.payload).toMatchObject({
      variant_id: 4242,
      warehouse_id: 21,
      quantity: -2,
      mode: 'delta',
      reason: 'damage',
      batch_number: 'CLV-2611',
      notes: `MMX-RET-${r.json.id}-L1`,
    });
    // Aún en cola: anular la descarta y no pide dar la entrada a mano.
    const a = await api(app, 'dev-empleado', 'POST', `/api/retiradas/${r.json.id}/anular`, {
      motivo: 'Me equivoqué',
    });
    expect(a.json.recordatorios).toEqual([]);
    const [o2] = await h.db.select().from(outbox).where(eq(outbox.id, o!.id));
    expect(o2!.status).toBe('superseded');
    // Ya enviada: anular la recuerda y no toca la fila.
    const r2 = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ actualizarStock: true, unidades: 3 })],
    });
    const clave2 = `MMX-RET-${r2.json.id}-L1`;
    await h.db.update(outbox).set({ status: 'sent' }).where(eq(outbox.idempotencyKey, clave2));
    const a2 = await api(app, 'dev-empleado', 'POST', `/api/retiradas/${r2.json.id}/anular`, {
      motivo: 'Me equivoqué',
    });
    expect(a2.json.recordatorios).toEqual([{ cn: CN, lote: 'CLV-2611', unidades: 3 }]);
    const [o3] = await h.db.select().from(outbox).where(eq(outbox.idempotencyKey, clave2));
    expect(o3!.status).toBe('sent');
  });
});
