import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import {
  auditEvent,
  distribuidor,
  entradaImportada,
  importacion,
  lineasRetiradaPendientes,
  movimientoJustificacion,
  outbox,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  siwebMovimiento,
  siwebVariantMap,
} from '@mmx/db';
import { RegistrosService, generarReporteSemanal, tablaPsicotropos } from '@mmx/reports';
import { RetiradasService } from '../src/servicios/retiradas';
import { OutboxService, SiwebClient, conciliarMovimientosDia } from '@mmx/siweb';
import { conRolApp } from '@mmx/db/testing';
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
    // Con el dígito de control (7 cifras) es el mismo medicamento.
    const r7 = await api(app, 'dev-empleado', 'GET', `/api/retiradas/lotes?cn=${CN}3`);
    expect(r7.json).toMatchObject({ cn: CN, nombre: r.json.nombre });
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

  it('un proveedor importado con y sin tildes cuenta una sola vez', async () => {
    const { app, h } = await entorno();
    const [imp] = await h.db
      .insert(importacion)
      .values({ tipo: 'entradas', fichero: 'e.xlsx', sha256: 'tildes', filas: 2, creadaPor: 'dev-admin' })
      .returning();
    await h.db.insert(entradaImportada).values(
      ['Distribución Súr', 'DISTRIBUCION SUR'].map((nombre, i) => ({
        importacionId: imp!.id,
        fila: i + 1,
        fecha: '2026-10-01',
        distribuidor: nombre,
        cn: CN,
        nombreFarmaco: 'CLAVUBAY',
        lote: 'TILDES-1',
        caducidad: '2027-01-31',
        unidades: 1,
      })),
    );
    const r = await api(app, 'dev-empleado', 'GET', `/api/retiradas/lotes?cn=${CN}`);
    const lote = r.json.lotes.find((l: { lote: string }) => l.lote === 'TILDES-1');
    expect(lote.proveedores).toHaveLength(1);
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

  it('devolución: el mismo proveedor elegido en una línea y escrito en otra se admite; 7 cifras se guardan como 6', async () => {
    const { app, h } = await entorno();
    const [d] = await h.db.select().from(distribuidor).limit(1);
    const dev = { motivo: 'DEVOLUCION_PROVEEDOR' };
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [
        linea({ ...dev, cn: `${CN}3`, proveedor: { distribuidorId: d!.id } }),
        linea({ ...dev, proveedor: { texto: d!.nombre.toUpperCase() } }),
      ],
    });
    expect(r.status).toBe(201);
    const filas = await h.db.select().from(retiradaLinea).where(eq(retiradaLinea.retiradaId, r.json.id));
    expect(filas.map((f) => [f.cn, f.distribuidorId])).toEqual([
      [CN, d!.id],
      [CN, d!.id],
    ]);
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

describe('retiradas: lo devolvió un cliente (specs/030)', () => {
  it('solo cubre las unidades devueltas de ese medicamento y lote que no se hayan retirado', async () => {
    const { app, h } = await entorno();
    const at = new Date('2026-10-20T09:00:00Z');
    const retirar = (...ls: Record<string, unknown>[]) =>
      api(app, 'dev-empleado', 'POST', '/api/retiradas', { lineas: ls.map((l) => linea(l)) });
    const devuelto = { lote: 'DV-9', devueltoPorCliente: true };

    const sin = await retirar(devuelto);
    expect([sin.status, sin.json.error.code]).toEqual([409, 'DEVOLUCION_CLIENTE_NO_ENCONTRADA']);

    await h.db.insert(siwebMovimiento).values({
      id: 940001,
      variantId: 1,
      cn: CN,
      quantity: 2,
      reason: 'manual',
      batchNumber: 'dv-9',
      createdAtSiweb: at,
      leidoAt: at,
    });
    await h.db.insert(movimientoJustificacion).values({
      movimientoId: 940001,
      tipo: 'MOTIVO',
      motivo: 'DEVOLUCION_CLIENTE',
      nota: 'nota de prueba',
      dispensadaEl: '2026-10-01',
      actor: 'e',
      at,
    });
    // Dos líneas de la misma retirada suman; otro lote no vale.
    expect((await retirar({ ...devuelto, unidades: 2 }, devuelto)).status).toBe(409);
    expect((await retirar({ ...devuelto, lote: 'OTRO' })).status).toBe(409);
    const ok = await retirar(devuelto, { lote: 'DV-9' });
    expect(ok.status).toBe(201);
    const guardadas = await h.db
      .select()
      .from(retiradaLinea)
      .where(eq(retiradaLinea.retiradaId, ok.json.id))
      .orderBy(retiradaLinea.numero);
    expect(guardadas.map((l) => l.devueltoPorCliente)).toEqual([true, false]);
    expect((await retirar({ ...devuelto, unidades: 2 })).status).toBe(409);
    // Al anular la retirada, la unidad devuelta vuelve a estar pendiente.
    await api(app, 'dev-empleado', 'POST', `/api/retiradas/${ok.json.id}/anular`, {
      motivo: 'error al registrar',
    });
    expect((await retirar({ ...devuelto, unidades: 2 })).status).toBe(201);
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
    const [pend] = await h.db
      .select()
      .from(retiradaLinea)
      .where(eq(retiradaLinea.retiradaId, vigente.json.id));
    await h.db.insert(outbox).values({
      operation: 'stock_adjustment_withdrawal',
      payload: {},
      idempotencyKey: `MMX-RET-${vigente.json.id}-L1`,
      entidad: 'retirada_linea',
      entidadId: pend!.id,
      status: 'pending',
    });
    const hojas = await generarReporteSemanal(
      {
        db: h.db,
        cipher: deps.cipher,
        rules: deps.rules.bundle,
        lotesProximos: null,
        producto_no_valido: [],
      },
      { desde: '2026-11-02', hasta: '2026-11-08' },
      '2026-11-10',
    );
    const hoja = hojas.find((t) => t.nombre === '5d Retiradas sin baja Siweb')!;
    expect(hoja.filas.map((f) => f[4]).filter((l) => String(l).startsWith('PEND-'))).toEqual(['PEND-1']);
    expect(hoja.filas.find((f) => f[4] === 'PEND-1')![6]).toMatch(/En cola.*no dar de baja a mano/);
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
    const reg = new RegistrosService({ ...deps, rules: deps.rules.bundle });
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

  it('una anulada nunca pide dar la baja, dentro o fuera del plazo; si la salida se dio, lo dice', async () => {
    const { app, deps, h } = await entorno();
    const svc = new RetiradasService(deps);
    const lineas = await svc.prepararLineas([linea() as never]);
    const crear = async (ahora: string) =>
      await h.db.transaction((tx) =>
        svc.insertar(tx, {
          fecha: ahora.slice(0, 10),
          nota: null,
          importacionId: null,
          actor: 'dev-empleado',
          ahora: new Date(ahora),
          lineas,
        }),
      );
    const estado = async (id: string) =>
      (await api(app, 'dev-empleado', 'GET', `/api/retiradas/${id}`)).json.lineas[0].estado as string;
    const anular = (id: string) =>
      api(app, 'dev-empleado', 'POST', `/api/retiradas/${id}/anular`, { motivo: 'Error de lote' });
    const ahora = deps.clock.now().toString();
    for (const [cuando, antes] of [
      ['2026-09-01T10:00:00Z', 'pendiente'],
      [ahora, 'en_plazo'],
    ] as const) {
      const { id } = await crear(cuando);
      expect(await estado(id)).toBe(antes);
      await anular(id);
      expect(await estado(id)).toBe('anulada');
    }
    const enviada = await crear('2026-09-01T10:00:00Z');
    await h.db.insert(outbox).values({
      operation: 'stock_adjustment_withdrawal',
      payload: {},
      idempotencyKey: `MMX-RET-${enviada.id}-L1`,
      entidad: 'retirada_linea',
      entidadId: enviada.lineaIds[0]!,
      status: 'sent',
    });
    await anular(enviada.id);
    expect(await estado(enviada.id)).toBe('enviada');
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

describe('retiradas: salidas fallidas y anuladas (specs/018, Phase 11)', () => {
  it('una salida fallida llega a la bandeja común y se cierra a mano; la de una anulada solo si es dudosa; la ya vinculada no', async () => {
    const { app, deps, h } = await conSiweb('entries_and_withdrawals');
    await h.db
      .insert(siwebVariantMap)
      .values({ cn: CN, variantId: 4242, metodo: 'manual' })
      .onConflictDoNothing();
    server.use(http.all(`${BASE}*`, () => HttpResponse.json({}, { status: 500 })));
    const crear = async (lote: string) => {
      const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
        lineas: [linea({ actualizarStock: true, unidades: 2, lote })],
      });
      const [o] = await h.db
        .update(outbox)
        .set({ status: 'failed', lastError: 'SIWEB_STOCK_ILIMITADO' })
        .where(eq(outbox.idempotencyKey, `MMX-RET-${r.json.id}-L1`))
        .returning();
      return { id: r.json.id as string, envio: o!.id };
    };
    const vigente = await crear('FALLA-1');
    const anulada = await crear('FALLA-2');
    await api(app, 'dev-empleado', 'POST', `/api/retiradas/${anulada.id}/anular`, {
      motivo: 'Error de lote',
    });
    const revision = async () =>
      (await api(app, 'dev-empleado', 'GET', '/api/outbox/revision')).json as { id: string }[];
    const filas = await revision();
    expect(filas.find((f) => f.id === vigente.envio)).toMatchObject({
      esRetirada: true,
      cn: CN,
      nombre: expect.stringMatching(/CLAVUBAY/),
      lote: 'FALLA-1',
      unidades: 2,
      evidencia: 'SIWEB_STOCK_ILIMITADO',
    });
    expect(filas.some((f) => f.id === anulada.envio)).toBe(false);
    const incidencias = async () =>
      (await api(app, 'dev-empleado', 'GET', '/api/inicio')).json.outboxIncidencias as number;
    expect(await incidencias()).toBe(filas.length);
    // Dudosa: no se sabe si las unidades salieron, así que se comprueba aunque la retirada esté anulada.
    await h.db.update(outbox).set({ status: 'needs_reconciliation' }).where(eq(outbox.id, anulada.envio));
    expect((await revision()).find((f) => f.id === anulada.envio)).toMatchObject({ anulada: true });
    // Su salida ya consta en Siweb360: no hay nada que hacer, y pedirlo la daría dos veces.
    const hecha = await crear('FALLA-3');
    expect((await revision()).some((f) => f.id === hecha.envio)).toBe(true);
    const [lh] = await h.db.select().from(retiradaLinea).where(eq(retiradaLinea.retiradaId, hecha.id));
    await h.db.insert(siwebMovimiento).values({
      id: 91001,
      variantId: 4242,
      cn: CN,
      warehouseId: 21,
      quantity: -2,
      reason: 'expiry',
      createdAtSiweb: new Date(),
      leidoAt: new Date(),
    });
    await h.db.insert(movimientoJustificacion).values({
      movimientoId: 91001,
      tipo: 'AUTO_RETIRADA',
      retiradaLineaId: lh!.id,
      actor: 'sales-reconciliation',
      at: new Date(),
    });
    expect((await revision()).some((f) => f.id === hecha.envio)).toBe(false);
    expect(await incidencias()).toBe((await revision()).length);
    // El informe semanal cuenta los mismos envíos.
    const hojas = await generarReporteSemanal(
      {
        db: h.db,
        cipher: deps.cipher,
        rules: deps.rules.bundle,
        lotesProximos: null,
        producto_no_valido: [],
      },
      { desde: '2026-10-12', hasta: '2026-10-18' },
      '2026-10-19',
    );
    const refs = hojas
      .find((t) => t.nombre === '6 Discrepancias')!
      .filas.filter((f) => f[0] === 'outbox')
      .map((f) => f[2]);
    expect(refs).toContain(`MMX-RET-${vigente.id}-L1`);
    expect(refs).not.toContain(`MMX-RET-${hecha.id}-L1`);
    expect(refs).toHaveLength((await revision()).length);
    const ok = await api(app, 'dev-empleado', 'POST', `/api/outbox/${vigente.envio}/cerrar`, {
      accion: 'resuelto_a_mano',
      nota: 'Dada de baja a mano',
    });
    expect(ok.status).toBe(200);
    expect((await revision()).some((f) => f.id === vigente.envio)).toBe(false);
  });

  it('anulada con la salida ya dada: la entrada a mano no cambia el saldo del psicótropo', async () => {
    const { app, deps, h } = await conSiweb('entries_and_withdrawals');
    await h.db
      .insert(siwebVariantMap)
      .values({ cn: '570681', variantId: 4343, metodo: 'manual' })
      .onConflictDoNothing();
    server.use(http.all(`${BASE}*`, () => HttpResponse.json({}, { status: 500 })));
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ cn: '570681', lote: 'PSI-9', unidades: 2, motivo: 'ROTURA', actualizarStock: true })],
    });
    const clave = `MMX-RET-${r.json.id}-L1`;
    await h.db.update(outbox).set({ status: 'sent' }).where(eq(outbox.idempotencyKey, clave));
    await api(app, 'dev-empleado', 'POST', `/api/retiradas/${r.json.id}/anular`, { motivo: 'Error de lote' });
    const mov = (id: number, quantity: number, reason: string, notes: string | null, created_at: string) => ({
      id,
      variant_id: 4343,
      warehouse_id: 21,
      quantity,
      reason,
      reference_id: null,
      batch_number: 'PSI-9',
      notes,
      created_at,
    });
    server.use(
      http.get(`${BASE}inventory/movements`, () =>
        HttpResponse.json({
          success: true,
          data: [
            mov(90001, -2, 'damage', clave, '2026-10-14 11:00:00'),
            mov(90002, 2, 'adjustment_positive', null, '2026-10-15 11:00:00'),
          ],
          pagination: { page: 1, limit: 100, total: 2, pages: 1 },
        }),
      ),
    );
    const res = await conciliarMovimientosDia(h.db, client, {
      corte: '2026-10-01',
      almacenId: 21,
      ahora: new Date('2026-10-15T20:00:00Z'),
    });
    expect(res).toMatchObject({ vinculados: 2, sinJustificar: 0 });
    const psico = (
      await new RegistrosService({ ...deps, rules: deps.rules.bundle }).psicotropos(
        '2026-10-01',
        '2026-10-31',
      )
    ).filter((m) => m.lote === 'PSI-9');
    const entrada = {
      fecha: '2026-10-01',
      tipo: 'ENTRADA' as const,
      cn: '570681',
      nombre: 'X',
      lote: 'PSI-9',
      unidades: 5,
      referencia: 'REC',
    };
    const filas = tablaPsicotropos([entrada, ...psico]).filas;
    expect(filas.map((f) => f[4])).toEqual(['ENTRADA', 'BAJA', 'ANULACIÓN BAJA']);
    expect(filas.at(-1)![7]).toBe(5);
  });
});

describe('retiradas: salida dada a mano que no casa sola (specs/018, Phase 14)', () => {
  it('3 unidades dadas de baja como 2 + 1 sin lote se vinculan a mano y cuentan una sola BAJA', async () => {
    const { app, deps, h } = await entorno({ config: { ENTRY_CUTOVER_DATE: '2026-10-01' } });
    await h.db
      .insert(siwebVariantMap)
      .values({ cn: CN, variantId: 4242, metodo: 'manual' })
      .onConflictDoNothing();
    const svc = new RetiradasService(deps);
    const lineas = await svc.prepararLineas([linea({ lote: 'DOS-UNO', unidades: 3 }) as never]);
    const crear = (dia: string) =>
      h.db.transaction((tx) =>
        svc.insertar(tx, {
          fecha: dia,
          nota: null,
          importacionId: null,
          actor: 'dev-empleado',
          ahora: new Date(`${dia}T10:00:00Z`),
          lineas,
        }),
      );
    const r = await crear('2026-10-02');
    const l = r.lineaIds[0]!;
    const mov = async (
      id: number,
      quantity: number,
      reason = 'expiry',
      batchNumber: string | null = null,
    ) => {
      await h.db.insert(siwebMovimiento).values({
        id,
        variantId: 4242,
        cn: CN,
        warehouseId: 21,
        quantity,
        reason,
        batchNumber,
        createdAtSiweb: new Date('2026-10-03T10:00:00Z'),
        leidoAt: new Date('2026-10-03T20:00:00Z'),
      });
    };
    await mov(92001, -2);
    await mov(92002, -1);
    await mov(92003, -2);
    await mov(92004, -1, 'sale_shipment');
    const vincular = (id: number) =>
      api(app, 'dev-empleado', 'POST', `/api/movimientos-siweb/${id}/justificar`, {
        tipo: 'VINCULO_RETIRADA',
        retiradaLineaIds: [l],
        nota: 'Dada de baja en dos veces',
      });
    const ofrecida = async (id: number) =>
      (
        (await api(app, 'dev-empleado', 'GET', `/api/movimientos-siweb/${id}/candidatos`)).json
          .candidatos as { id: string; unidades: number }[]
      ).find((c) => c.id === l)?.unidades;
    const pendientes = async () =>
      (await lineasRetiradaPendientes(h.db, new Date('2026-10-20T10:00:00Z'), 7))
        .filter((x) => x.lineaId === l)
        .map((x) => x.unidades);

    expect(await ofrecida(92001)).toBe(3);
    expect(await ofrecida(92004)).toBeUndefined();
    expect((await vincular(92004)).status).toBe(409);
    expect((await vincular(92001)).status).toBe(200);
    // Queda 1 por dar de baja: se recuerda solo esa y no admite otra salida de 2.
    expect(await pendientes()).toEqual([1]);
    expect(await ofrecida(92003)).toBe(1);
    expect((await vincular(92003)).status).toBe(409);
    // Una salida que casaría con el total no se vincula sola a una línea ya empezada.
    await mov(92005, -3, 'expiry', 'DOS-UNO');
    server.use(
      http.get(`${BASE}inventory/movements`, () =>
        HttpResponse.json({
          success: true,
          data: [],
          pagination: { page: 1, limit: 100, total: 0, pages: 1 },
        }),
      ),
    );
    await conciliarMovimientosDia(h.db, client, {
      corte: '2026-10-01',
      almacenId: 21,
      ahora: new Date('2026-10-04T20:00:00Z'),
    });
    expect(await pendientes()).toEqual([1]);

    expect((await vincular(92002)).status).toBe(200);
    expect(await pendientes()).toEqual([]);
    const j = await h.db
      .select()
      .from(movimientoJustificacion)
      .where(eq(movimientoJustificacion.retiradaLineaId, l));
    expect(j.map((x) => [x.tipo, x.actor])).toEqual([
      ['AUTO_RETIRADA', 'dev-empleado'],
      ['AUTO_RETIRADA', 'dev-empleado'],
    ]);
    const bajas = (
      await new RegistrosService({ ...deps, rules: deps.rules.bundle }).bajas('2026-10-01', '2026-10-31')
    ).filter((b) => b.lote === 'DOS-UNO' || b.lote === '');
    expect(bajas.map((b) => [b.tipo, b.unidades])).toEqual([['BAJA', 3]]);

    // Al anular: se recuerda la que consta en Siweb360 aunque la app no la diera, y no la que nunca salió.
    const anular = async (id: string) =>
      (await api(app, 'dev-empleado', 'POST', `/api/retiradas/${id}/anular`, { motivo: 'Error de lote' }))
        .json.recordatorios;
    expect(await anular(r.id)).toEqual([{ cn: CN, lote: 'DOS-UNO', unidades: 3 }]);
    expect(await anular((await crear('2026-10-02')).id)).toEqual([]);
  });
});

describe('retiradas: un movimiento para varias líneas y vuelta al stock en partes (specs/018, Phase 15)', () => {
  const PSI = '570681';
  async function preparar() {
    const e = await entorno({ config: { ENTRY_CUTOVER_DATE: '2026-10-01' } });
    const svc = new RetiradasService(e.deps);
    const crear = async (lineas: Record<string, unknown>[]) => {
      const preparadas = await svc.prepararLineas(lineas.map((x) => linea(x)) as never);
      return e.h.db.transaction((tx) =>
        svc.insertar(tx, {
          fecha: '2026-10-02',
          nota: null,
          importacionId: null,
          actor: 'dev-empleado',
          ahora: new Date('2026-10-02T10:00:00Z'),
          lineas: preparadas,
        }),
      );
    };
    const mov = (id: number, cn: string, quantity: number, reason: string, at: string) =>
      e.h.db.insert(siwebMovimiento).values({
        id,
        variantId: 4242,
        cn,
        warehouseId: 21,
        quantity,
        reason,
        createdAtSiweb: new Date(at),
        leidoAt: new Date(at),
      });
    const justificar = async (id: number, body: Record<string, unknown>) =>
      (
        await conRolApp(e.h, () =>
          api(e.app, 'dev-empleado', 'POST', `/api/movimientos-siweb/${id}/justificar`, {
            nota: 'Comprobado en Siweb360',
            ...body,
          }),
        )
      ).status;
    const vincular = (id: number, ids: string[]) =>
      justificar(id, { tipo: 'VINCULO_RETIRADA', retiradaLineaIds: ids });
    const pendientes = async (ids: string[]) =>
      (await lineasRetiradaPendientes(e.h.db, new Date('2026-10-20T10:00:00Z'), 7))
        .filter((x) => ids.includes(x.lineaId))
        .map((x) => x.unidades);
    return { ...e, crear, mov, justificar, vincular, pendientes };
  }

  it('una salida de 5 cubre líneas de 3 y 2 sin otra BAJA; sustituirla las deja pendientes a las dos', async () => {
    const { deps, crear, mov, justificar, vincular, pendientes } = await preparar();
    const { lineaIds: ids } = await crear([
      { lote: 'VAR-3', unidades: 3 },
      { lote: 'VAR-2', unidades: 2 },
    ]);
    await mov(93001, CN, -5, 'expiry', '2026-10-03T10:00:00Z');
    expect(await vincular(93001, [ids[0]!])).toBe(409); // 3 ≠ 5
    expect(await vincular(93001, [ids[0]!, ids[0]!])).toBe(400);
    expect(await vincular(93001, ids)).toBe(200);
    expect(await pendientes(ids)).toEqual([]);
    const bajas = async () =>
      (await new RegistrosService({ ...deps, rules: deps.rules.bundle }).bajas('2026-10-01', '2026-10-31'))
        .filter((b) => b.lote.startsWith('VAR-') || b.lote === '')
        .map((b) => [b.tipo, b.unidades]);
    expect(await bajas()).toEqual([
      ['BAJA', 3],
      ['BAJA', 2],
    ]);
    // Corregir la justificación suelta las dos líneas, no solo la primera; volver a vincular las cierra otra vez.
    expect(await justificar(93001, { tipo: 'MOTIVO', motivo: 'ROTURA' })).toBe(200);
    expect(await pendientes(ids)).toEqual([3, 2]);
    expect(await vincular(93001, ids)).toBe(200);
    expect(await pendientes(ids)).toEqual([]);
    expect((await bajas()).sort()).toEqual([
      ['ANULACIÓN BAJA', 5],
      ['BAJA', 2],
      ['BAJA', 3],
      ['BAJA', 5],
    ]);
  });

  it('anulada y devuelta al stock como 2 + 1: se vincula a mano y el saldo del psicótropo no cambia', async () => {
    const { app, deps, h, crear, mov, vincular } = await preparar();
    const r = await crear([{ cn: PSI, lote: 'PSI-VUELTA', unidades: 3, motivo: 'ROTURA' }]);
    const ids = r.lineaIds;
    await mov(93010, PSI, -3, 'damage', '2026-10-03T10:00:00Z');
    expect(await vincular(93010, ids)).toBe(200);
    await h.db.insert(retiradaAnulacion).values({
      retiradaId: r.id,
      motivo: 'Error de lote',
      actor: 'dev-empleado',
      at: new Date('2026-10-04T10:00:00Z'),
    });
    await mov(93011, PSI, 2, 'adjustment_positive', '2026-10-05T10:00:00Z');
    await mov(93012, PSI, 1, 'adjustment_positive', '2026-10-05T11:00:00Z');
    await mov(93013, PSI, 2, 'adjustment_positive', '2026-10-05T12:00:00Z');
    await mov(93014, PSI, 1, 'purchase_receipt', '2026-10-05T12:00:00Z');
    await mov(93015, PSI, 1, 'adjustment_positive', '2026-10-03T12:00:00Z');
    const ofrecidas = async (id: number) =>
      (
        (await api(app, 'dev-empleado', 'GET', `/api/movimientos-siweb/${id}/candidatos`)).json
          .candidatos as { id: string; unidades: number }[]
      )
        .filter((c) => c.id === ids[0])
        .map((c) => c.unidades);
    expect(await ofrecidas(93011)).toEqual([3]);
    expect(await ofrecidas(93014)).toEqual([]); // una compra
    expect(await ofrecidas(93015)).toEqual([]); // anterior a la anulación
    expect(await vincular(93011, ids)).toBe(200);
    expect(await ofrecidas(93012)).toEqual([1]);
    expect(await vincular(93013, ids)).toBe(409); // quedan menos unidades
    expect(await vincular(93012, ids)).toBe(200);
    expect(await ofrecidas(93013)).toEqual([]);
    const psico = (
      await new RegistrosService({ ...deps, rules: deps.rules.bundle }).psicotropos(
        '2026-10-01',
        '2026-10-31',
      )
    ).filter((m) => m.cn === PSI && (m.lote === 'PSI-VUELTA' || m.lote === ''));
    expect(psico.map((m) => [m.tipo, m.unidades])).toEqual([
      ['BAJA', 3],
      ['ANULACIÓN BAJA', 3],
    ]);
  });

  it('la bandeja de envíos muestra solo las unidades que faltan por dar de baja', async () => {
    const { app, h, crear, mov, vincular } = await preparar();
    const r = await crear([{ lote: 'PARCIAL', unidades: 3, actualizarStock: true }]);
    const [o] = await h.db
      .insert(outbox)
      .values({
        operation: 'stock_adjustment_withdrawal',
        payload: {},
        idempotencyKey: `MMX-RET-${r.id}-L1`,
        entidad: 'retirada_linea',
        entidadId: r.lineaIds[0]!,
        status: 'failed',
      })
      .returning();
    const unidades = async () =>
      (
        (await api(app, 'dev-empleado', 'GET', '/api/outbox/revision')).json as {
          id: string;
          unidades: number;
        }[]
      ).find((f) => f.id === o!.id)?.unidades;
    expect(await unidades()).toBe(3);
    await mov(93020, CN, -2, 'expiry', '2026-10-03T10:00:00Z');
    expect(await vincular(93020, r.lineaIds)).toBe(200);
    expect(await unidades()).toBe(1);
  });
});

describe('retiradas: búsqueda con muchas posteriores', () => {
  it('encuentra por lote una anterior a las 500 más recientes (SC-005)', async () => {
    const { app, h } = await entorno();
    const r = await api(app, 'dev-empleado', 'POST', '/api/retiradas', {
      lineas: [linea({ lote: 'ANTIGUO-1' })],
    });
    // Año 2099: más recientes que cualquiera y sin tocar la numeración de las demás pruebas.
    await h.db.insert(retirada).values(
      Array.from({ length: 501 }, (_, i) => ({
        anio: 2099,
        secuencia: i + 1,
        numero: `RET-2099-${String(i + 1).padStart(4, '0')}`,
        fecha: '2099-01-01',
        creadaPor: 'dev-admin',
        confirmadaAt: new Date('2099-01-01T10:00:00Z'),
      })),
    );
    const l = await api(app, 'dev-admin', 'GET', '/api/retiradas?lote=antiguo-1');
    expect(l.json.map((x: { id: string }) => x.id)).toEqual([r.json.id]);
  });
});
