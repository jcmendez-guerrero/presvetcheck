import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { siwebVarianteFormato, siwebVariantMap, type DbHandle } from '@mmx/db';
import { createTestDb } from '@mmx/db/testing';
import { SiwebClient } from '../src/client';
import { leerInventario } from '../src/inventario';

/** Inventario para el informe anual (specs/030). Respuestas derivadas de fixtures/siweb. */
const BASE = 'https://siweb.test/api/public/';
const fx = (f: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../fixtures/siweb', f), 'utf8'));
const FICHA = fx('farmacia-variant-9001.json').data;
const NIVEL = FICHA.stock_levels[0];
const server = setupServer();
let h: DbHandle;
beforeAll(async () => {
  server.listen({ onUnhandledRequest: 'error' });
  h = await createTestDb();
}, 60_000);
afterEach(() => server.resetHandlers());
afterAll(async () => {
  server.close();
  await h.close();
});

const leer = (o: Partial<ConstructorParameters<typeof SiwebClient>[0]> = {}) =>
  leerInventario({
    db: h.db,
    client: new SiwebClient({
      baseUrl: BASE,
      token: 't',
      rps: 1000,
      maxRetries: 0,
      sleep: async () => {},
      random: () => 0,
      ...o,
    }),
    almacenId: async () => 21,
    patronCn: 'CN(\\d{6,7})$',
  });
/** Producto de la fixture con otros datos y niveles. */
const producto = (id: number, cambios: object = {}, niveles: object[] = [{}]) => ({
  ...FICHA,
  id,
  ...cambios,
  stock_levels: niveles.map((n) => ({ ...NIVEL, ...n })),
});
const SIN_CN = { sku: 'PIENSO-1', product_name: 'Pienso', name: 'Saco' };
function servir(productos: ReturnType<typeof producto>[], porPagina = 200) {
  const pedidos: string[] = [];
  server.use(
    http.get(`${BASE}inventory/variants`, ({ request }) => {
      const q = new URL(request.url).searchParams;
      pedidos.push(`lista almacén ${q.get('warehouse_id')}`);
      const page = Number(q.get('page'));
      const data = productos
        .slice((page - 1) * porPagina, page * porPagina)
        .map(({ stock_levels: _, ...v }) => v);
      return HttpResponse.json({
        success: true,
        data,
        pagination: {
          page,
          limit: porPagina,
          total: productos.length,
          pages: Math.ceil(productos.length / porPagina),
        },
      });
    }),
    http.get(`${BASE}inventory/variants/:id`, ({ params }) => {
      pedidos.push(String(params.id));
      return HttpResponse.json({ success: true, data: productos.find((p) => p.id === Number(params.id)) });
    }),
  );
  return pedidos;
}
const resumen = (i: Awaited<ReturnType<typeof leer>>) =>
  i.lineas.map((l) => [l.variantId, l.cn, l.lote, l.caducidad, l.unidades]);

describe('leerInventario (specs/030, R6)', () => {
  it('lee la fixture: solo el almacén de medicamentos, por lote', async () => {
    const pedidos = servir([FICHA]);
    const r = await leer();
    expect(resumen(r)).toEqual([
      [9001, '570016', 'A2026', '2026-12-31', 3],
      [9001, '570016', 'B2027', '2027-05-31', 4],
    ]);
    expect(r.lineas[0]!.nombre).toBe('CLAVUBAY 400 mg/100 mg comprimidos CN570016');
    expect(pedidos).toEqual(['lista almacén 21', '9001']);
  });

  it('no cuenta los productos de fracción: su caja ya contó entera al abrirla (specs/031)', async () => {
    await h.db.insert(siwebVarianteFormato).values(
      [
        { variantId: 703, tipo: 'fraccion' as const, formato: 'comprimido' },
        { variantId: 704, tipo: 'caja' as const, formato: null },
      ].map((f) => ({
        ...f,
        cn: '570016',
        metodo: 'manual' as const,
        verificadoPor: 'e',
        verificadoAt: new Date(),
      })),
    );
    const fraccionada = { attributes: { variant: 'Fraccionada Blister 10 comprimidos' } };
    servir([producto(701), producto(702, fraccionada), producto(703), producto(704, fraccionada)]);
    expect((await leer()).lineas.map((l) => l.variantId)).toEqual([701, 704]);
  });

  it('usa lo que hay en mano, no lo disponible, y suma las ubicaciones de un lote', async () => {
    servir([
      producto(1, {}, [
        { on_hand: 3, reserved: 2, available: 1 },
        { on_hand: 4, location_id: 5, batch_number: ' a2026 ' },
        { on_hand: 1, expiry_date: '2027-01-31' },
      ]),
    ]);
    expect(resumen(await leer())).toEqual([
      [1, '570016', 'A2026', '2026-12-31', 7],
      [1, '570016', 'A2026', '2027-01-31', 1],
    ]);
  });

  it('enseña lo que no está relacionado, sin lote, sin caducidad o en negativo; no los lotes a 0', async () => {
    servir([
      producto(1, SIN_CN),
      producto(2, { total_on_hand: 0 }, [
        { batch_number: null },
        { batch_number: 'X', expiry_date: '0000-00-00' },
        { batch_number: 'N', on_hand: -2 },
        { batch_number: 'CERO', on_hand: 0 },
      ]),
      producto(3, { total_on_hand: 6 }, []),
    ]);
    expect(resumen(await leer())).toEqual([
      [1, null, 'A2026', '2026-12-31', 3],
      [2, '570016', null, '2026-12-31', 3],
      [2, '570016', 'X', null, 3],
      [2, '570016', 'N', '2026-12-31', -2],
      [3, '570016', null, null, 6],
    ]);
  });

  it('la relación guardada en la app manda sobre el SKU', async () => {
    await h.db
      .insert(siwebVariantMap)
      .values({ cn: '570017', variantId: 77, metodo: 'manual', verificadoAt: new Date() });
    servir([producto(77, SIN_CN)]);
    expect((await leer()).lineas[0]!.cn).toBe('570017');
  });

  it('un ilimitado sale sin unidades si es un medicamento; si no, solo se cuenta. Sin stock no se pide detalle', async () => {
    const infinito = { is_infinite_stock: true, total_on_hand: null };
    const pedidos = servir([
      producto(1, infinito),
      producto(2, { ...SIN_CN, ...infinito }),
      producto(3, { ...SIN_CN, ...infinito }),
      producto(4, { ...SIN_CN, total_on_hand: 0 }),
    ]);
    const r = await leer();
    expect(resumen(r)).toEqual([[1, '570016', null, null, null]]);
    expect(r.omitidos).toBe(2);
    expect(pedidos).toEqual(['lista almacén 21']);
  });

  it('recorre todas las páginas y falla si no puede leerlas todas', async () => {
    const tres = [1, 2, 3].map((id) => producto(id));
    servir(tres, 1);
    expect((await leer()).lineas.map((l) => l.variantId)).toEqual([1, 2, 3]);
    await expect(leer({ maxPaginas: 2 })).rejects.toThrow(/páginas/);
  });

  it.each([
    ['5xx', () => new HttpResponse(null, { status: 503 })],
    [
      'tiempo agotado',
      async () => {
        await delay(400);
        return HttpResponse.json({});
      },
    ],
    ['respuesta no válida', () => HttpResponse.json({ success: true, data: { nada: 1 } })],
    [
      'sin desglose',
      () => HttpResponse.json({ success: true, data: { ...FICHA, id: 2, stock_levels: null } }),
    ],
    ['sin unidades', () => HttpResponse.json({ success: true, data: producto(2, {}, [{ on_hand: null }]) })],
  ])('%s en un producto: falla entera, sin lista parcial', async (_, respuesta) => {
    servir([producto(1), producto(2)]);
    server.use(http.get(`${BASE}inventory/variants/2`, respuesta));
    await expect(leer({ timeoutMs: 100 })).rejects.toThrow();
  });
});
