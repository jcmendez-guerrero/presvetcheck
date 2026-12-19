import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { auditEvent, outbox, recepcionLinea, siwebTarea } from '@mmx/db';
import { BandejaSiweb, OutboxService, SiwebClient, VariantResolver } from '@mmx/siweb';
import { api, entorno, type Entorno } from './entorno';

/** «Otros productos» de una recepción: SKU, código de barras, stock, costes e IVA (specs/019). */
const BASE = 'https://siweb.test/api/public/';
const fx = (f: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../fixtures/siweb', f), 'utf8'));
const EAN = '8412345678905';
const PIENSO = 'PIENSO-TEST-5KG';
const COLLAR = 'COLLAR-TEST-8412345678905-B';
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
let E: Entorno;
/** Catálogo falso con la búsqueda parcial de Siweb360 (SKU, nombre y códigos). */
let catalogo: Record<string, unknown>[] = [];

function montar(modo: 'off' | 'entries_only') {
  const r = new VariantResolver(E.h.db, client, E.deps.config.SIWEB_SKU_CN_REGEX);
  E.deps.siweb = {
    client,
    resolver: r,
    bandeja: new BandejaSiweb(E.h.db, client, r),
    catalogo: null as never,
    outbox: new OutboxService(
      E.h.db,
      client,
      // Sin prueba de escritura vigente no se envía nada: los tests miran lo encolado.
      { modo, almacenId: async () => 21, pruebaVigente: async () => null },
      { log: () => {} },
    ),
    stockActual: async () => ({}),
    proveedores: async () => [],
  };
}
beforeAll(async () => {
  E = await entorno();
});
beforeEach(async () => {
  await E.h.db.delete(outbox);
  await E.h.db.delete(siwebTarea);
  montar('entries_only');
  const iva = { price_tax_rate: 10, cost_tax_rate: null };
  catalogo = fx('variants-busqueda-ean.json').data.map((v: object) => ({ ...v, ...iva }));
  server.use(
    http.get(`${BASE}inventory/variants`, ({ request }) => {
      const t = (new URL(request.url).searchParams.get('search') ?? '').toUpperCase();
      const data = catalogo.filter((v) => JSON.stringify(v).toUpperCase().includes(t));
      return HttpResponse.json({
        success: true,
        data,
        pagination: { page: 1, limit: 200, total: data.length, pages: 1 },
      });
    }),
    http.get(`${BASE}inventory/variants/:id`, ({ params }) => {
      const data = catalogo.find((v) => v.id === Number(params.id));
      return data
        ? HttpResponse.json({ success: true, data })
        : HttpResponse.json({ success: false }, { status: 404 });
    }),
  );
});
const siwebCaido = () =>
  server.use(
    http.get(`${BASE}inventory/variants`, () => HttpResponse.error()),
    http.get(`${BASE}inventory/variants/:id`, () => HttpResponse.error()),
  );

let n = 0;
const pedir = (m: 'GET' | 'POST' | 'PUT', ruta: string, body?: unknown) =>
  api(E.app, 'dev-empleado', m, `/api/recepciones${ruta}`, body as never);
async function nueva() {
  const r = await pedir('POST', '', { distribuidor: 'Distribuidora Test', albaran: `ALB-OP-${++n}` });
  return (r.json as { id: string }).id;
}
async function linea(rid: string, b: Record<string, unknown> = {}) {
  const r = await pedir('POST', `/${rid}/lineas`, {
    tipo: 'producto',
    nombre: 'Pienso de prueba',
    unidades: 2,
    ...b,
  });
  expect(r.status).toBe(201);
  return r.json as { linea: { id: string; ivaPct: string; ivaOrigen: string }; aviso?: { code: string } };
}
const ver = async (rid: string) => (await pedir('GET', `/${rid}`)).json;
const sku = (rid: string, lid: string, s: string) => pedir('PUT', `/${rid}/lineas/${lid}/sku`, { sku: s });
const tareas = () => E.h.db.select().from(siwebTarea);
const operaciones = async () => (await E.h.db.select().from(outbox)).map((f) => f.operation).sort();

describe('US1: enlazar con el SKU y verlo', () => {
  it('por el código de barras: se enlaza solo y el SKU se ve al recargar', async () => {
    const rid = await nueva();
    await linea(rid, { gtin: `0${EAN}` });
    expect((await ver(rid)).lineas[0]).toMatchObject({ siwebSku: PIENSO, siwebVariantId: 9101 });
  });

  it('a mano por SKU, con auditoría; un SKU que no existe no cambia nada', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid);
    const mal = await sku(rid, l.id, 'NO-EXISTE');
    expect(mal.status).toBe(404);
    expect(mal.json.error.code).toBe('SKU_NO_ENCONTRADO');
    expect((await ver(rid)).lineas[0].siwebSku).toBeNull();
    expect((await sku(rid, l.id, PIENSO.toLowerCase())).status).toBe(200);
    expect((await ver(rid)).lineas[0].siwebSku).toBe(PIENSO);
    const audit = await E.h.db
      .select()
      .from(auditEvent)
      .where(and(eq(auditEvent.entidadId, rid), eq(auditEvent.accion, 'recepcion_linea_vincular_sku')));
    expect(audit).toHaveLength(1);
  });

  it('avisa si el código de barras es de otro producto, y no lo añade al finalizar', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, { gtin: EAN });
    const r = await sku(rid, l.id, COLLAR);
    expect(r.json.aviso).toEqual({ code: 'EAN_DE_OTRA_VARIANTE', sku: PIENSO });
    await pedir('POST', `/${rid}/finalizar`);
    expect(await operaciones()).not.toContain('siweb_anadir_codigo_barras');
    expect(await tareas()).toEqual([]);
  });

  it('código en varios productos: aviso y sin enlazar', async () => {
    catalogo[1] = { ...catalogo[1], barcodes: [EAN] };
    const rid = await nueva();
    expect((await linea(rid, { gtin: EAN })).aviso).toEqual({ code: 'EAN_VARIAS_VARIANTES' });
    expect((await ver(rid)).lineas[0].siwebVariantId).toBeNull();
  });

  it('con Siweb360 caído la línea se añade sin enlazar y elegir el SKU da un error claro', async () => {
    siwebCaido();
    const rid = await nueva();
    const { linea: l, aviso } = await linea(rid, { gtin: EAN });
    expect(aviso).toEqual({ code: 'SIWEB_NO_DISPONIBLE' });
    expect((await ver(rid)).lineas[0].siwebVariantId).toBeNull();
    expect((await sku(rid, l.id, PIENSO)).json.error.code).toBe('SIWEB_NO_DISPONIBLE');
  });

  it('si Siweb360 tarda, añadir la línea espera como mucho 5 segundos y avisa', async () => {
    server.use(http.get(`${BASE}inventory/variants`, () => delay('infinite')));
    const rid = await nueva();
    const inicio = performance.now();
    expect((await linea(rid, { gtin: EAN })).aviso).toEqual({ code: 'SIWEB_NO_DISPONIBLE' });
    expect(performance.now() - inicio).toBeLessThan(8000);
  }, 15_000);

  it('cambiar el nombre conserva el SKU; cambiar el código de barras lo vuelve a buscar', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, { gtin: EAN });
    await pedir('PUT', `/${rid}/lineas/${l.id}`, { nombre: 'Otro nombre' });
    expect((await ver(rid)).lineas[0]).toMatchObject({ nombreFarmaco: 'Otro nombre', siwebSku: PIENSO });
    await pedir('PUT', `/${rid}/lineas/${l.id}`, { gtin: '1234567890128' });
    expect((await ver(rid)).lineas[0]).toMatchObject({ gtin: '1234567890128', siwebSku: null });
  });

  it('un medicamento no se enlaza por aquí', async () => {
    const rid = await nueva();
    const r = await pedir('POST', `/${rid}/lineas`, { cn: '570016', lote: 'A', caducidad: '2027-12-31' });
    expect((await sku(rid, r.json.linea.id, PIENSO)).status).toBe(400);
  });

  it('al finalizar se añade el código que le falta al producto elegido a mano', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, { gtin: '01234567890128' });
    await sku(rid, l.id, PIENSO);
    expect((await pedir('POST', `/${rid}/finalizar`)).status).toBe(200);
    const [f] = await E.h.db.select().from(outbox).where(eq(outbox.operation, 'siweb_anadir_codigo_barras'));
    expect(f!.payload).toMatchObject({ variant_id: 9101, barcode: '1234567890128', is_primary: false });
  });

  it('con dos códigos nuevos para un producto sin ninguno, solo uno es el principal', async () => {
    const rid = await nueva();
    for (const gtin of ['1234567890128', '2234567890125']) {
      const { linea: l } = await linea(rid, { gtin });
      await sku(rid, l.id, COLLAR);
    }
    await pedir('POST', `/${rid}/finalizar`);
    const f = await E.h.db.select().from(outbox).where(eq(outbox.operation, 'siweb_anadir_codigo_barras'));
    expect(f.map((x) => (x.payload as { is_primary: boolean }).is_primary).sort()).toEqual([false, true]);
  });

  it('con la escritura apagada queda como tarea manual', async () => {
    montar('off');
    const rid = await nueva();
    const { linea: l } = await linea(rid, { gtin: '1234567890128' });
    await sku(rid, l.id, PIENSO);
    expect((await pedir('POST', `/${rid}/finalizar`)).json).toMatchObject({ escrituraDesactivada: true });
    expect(await operaciones()).toEqual([]);
    expect(await tareas()).toMatchObject([{ tipo: 'codigo_barras', variantId: 9101 }]);
  });

  it('Siweb360 caído al finalizar no bloquea: la comprobación queda como tarea', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, { gtin: '1234567890128' });
    await sku(rid, l.id, PIENSO);
    siwebCaido();
    expect((await pedir('POST', `/${rid}/finalizar`)).status).toBe(200);
    expect(await tareas()).toMatchObject([{ tipo: 'codigo_barras' }]);
    expect(await operaciones()).toContain('stock_adjustment_entry');
  });
});

describe('un producto borrado en Siweb360 (FR-003a, FR-006b)', () => {
  it('no crea tareas falsas para los demás productos de la recepción', async () => {
    const base = catalogo[0]!;
    const ean = (i: number) => `841234567000${i}`;
    catalogo = Array.from({ length: 8 }, (_, i) => ({
      ...base,
      id: 9200 + i,
      sku: `P-${i}`,
      barcode: ean(i),
      barcodes: [ean(i)],
    }));
    const rid = await nueva();
    for (let i = 0; i < 8; i++) await linea(rid, { gtin: ean(i), ivaPct: 10, ivaOrigen: 'documento' });
    catalogo.shift();
    expect((await pedir('POST', `/${rid}/finalizar`)).status).toBe(200);
    expect(new Set((await tareas()).map((t) => t.variantId))).toEqual(new Set([9200]));
  });
});

describe('línea sin SKU y con «Actualizar stock» desmarcado (FR-002, FR-006)', () => {
  const lista = async () =>
    ((await api(E.app, 'dev-admin', 'GET', '/api/admin/productos-sin-sku')).json as { id: string }[]).map(
      (x) => x.id,
    );
  it('con precio: se enlaza una vez y envía solo el coste del proveedor', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, {
      precioBruto: '10',
      actualizarStock: false,
      actualizarPrecio: true,
    });
    await pedir('POST', `/${rid}/finalizar`);
    expect((await ver(rid)).lineas[0]).toMatchObject({ estado: 'SIN_ACTUALIZAR_STOCK', esperaSku: true });
    expect(await lista()).toContain(l.id);
    expect((await sku(rid, l.id, PIENSO)).status).toBe(200);
    expect(await operaciones()).toEqual(['siweb_actualizar_coste_proveedor']);
    expect((await ver(rid)).lineas[0]).toMatchObject({
      estado: 'SIN_ACTUALIZAR_STOCK',
      siwebSku: PIENSO,
      esperaSku: false,
    });
    expect(await lista()).not.toContain(l.id);
    expect((await sku(rid, l.id, COLLAR)).json.error.code).toBe('RECEPCION_NO_EDITABLE');
  });

  it('sin precio no hay nada que enviar: no se enlaza ni se lista', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, { actualizarStock: false });
    await pedir('POST', `/${rid}/finalizar`);
    expect(await lista()).not.toContain(l.id);
    expect((await sku(rid, l.id, PIENSO)).json.error.code).toBe('RECEPCION_NO_EDITABLE');
  });
});

describe('auditoría del enlace por código de barras (FR-009)', () => {
  it('queda registrado al añadir, cambiar y quitar el SKU, con la versión de las reglas de IVA', async () => {
    catalogo[1] = { ...catalogo[1], barcodes: ['2234567890125'] };
    const rid = await nueva();
    const { linea: l } = await linea(rid, { gtin: EAN });
    for (const gtin of ['2234567890125', '1234567890128'])
      await pedir('PUT', `/${rid}/lineas/${l.id}`, { gtin });
    const eventos = await E.h.db
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.entidadId, rid))
      .orderBy(auditEvent.id);
    const de = (a: string) => eventos.filter((e) => e.accion === a);
    const enlaces = de('recepcion_linea_vincular_sku').map((e) => [
      (e.antes as { sku: string | null }).sku,
      (e.despues as { sku: string | null }).sku,
      (e.despues as { origen: string }).origen,
    ]);
    expect(enlaces).toHaveLength(3);
    expect(enlaces).toEqual(
      expect.arrayContaining([
        [null, PIENSO, 'ean'],
        [PIENSO, COLLAR, 'ean'],
        [COLLAR, null, 'ean'],
      ]),
    );
    const reglaVersion = E.deps.rules.bundle.precios.version;
    expect(de('recepcion_linea_anadir')).toMatchObject([
      { despues: { ivaPct: 10, ivaOrigen: 'siweb', reglaVersion } },
    ]);
    for (const e of de('recepcion_linea_editar')) expect(e.despues).toMatchObject({ reglaVersion });
  });
});

describe('US2: enlazar una línea pendiente de una recepción finalizada', () => {
  it('se encola una vez, sin tocar IVA ni costes, y deja de salir en la lista de pendientes', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, { precioBruto: '10', nombre: 'Sin enlazar' });
    await pedir('POST', `/${rid}/finalizar`);
    const antes = (await ver(rid)).lineas[0];
    expect(antes).toMatchObject({ estado: 'PENDIENTE_ALTA_SIWEB', ivaPct: '21.00' });
    const lista = async () =>
      (await api(E.app, 'dev-admin', 'GET', '/api/admin/productos-sin-sku')).json as { id: string }[];
    expect((await lista()).map((x) => x.id)).toContain(l.id);

    expect((await sku(rid, l.id, PIENSO)).status).toBe(200);
    const despues = (await ver(rid)).lineas[0];
    for (const k of ['ivaPct', 'ivaOrigen', 'rePct', 'precioCoste', 'precioNetoCompra'])
      expect(despues[k]).toBe(antes[k]);
    expect(despues).toMatchObject({ siwebSku: PIENSO, estado: 'ENCOLADA' });
    expect(await operaciones()).toHaveLength(3);
    expect((await lista()).map((x) => x.id)).not.toContain(l.id);
    expect((await sku(rid, l.id, COLLAR)).json.error.code).toBe('RECEPCION_NO_EDITABLE');
  });
});

describe('US3: IVA y costes', () => {
  const fila = async (id: string) =>
    (await E.h.db.select().from(recepcionLinea).where(eq(recepcionLinea.id, id)))[0]!;

  it.each<[string, Record<string, unknown>, string, string]>([
    ['documento', { gtin: EAN, ivaPct: 21, ivaOrigen: 'documento' }, '21.00', 'documento'],
    ['producto en Siweb360', { gtin: EAN }, '10.00', 'siweb'],
    ['por defecto, 21 %', {}, '21.00', 'defecto'],
    ['a mano', { gtin: EAN, ivaPct: 4 }, '4.00', 'manual'],
  ])('IVA %s', async (_n, b, ivaPct, ivaOrigen) => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, { precioBruto: '10', ...b });
    const f = await fila(l.id);
    expect(f).toMatchObject({ ivaPct, ivaOrigen, ivaRevisar: false });
    expect(Number(f.precioCoste)).toBeGreaterThan(10);
  });

  it('enlazar el SKU actualiza un IVA por defecto, pero no pisa el del documento', async () => {
    const rid = await nueva();
    const a = (await linea(rid)).linea.id;
    const b = (await linea(rid, { nombre: 'B', ivaPct: 21, ivaOrigen: 'documento' })).linea.id;
    await sku(rid, a, PIENSO);
    await sku(rid, b, PIENSO);
    expect(await fila(a)).toMatchObject({ ivaPct: '10.00', ivaOrigen: 'siweb' });
    expect(await fila(b)).toMatchObject({ ivaPct: '21.00', ivaOrigen: 'documento' });
  });

  it('guardar la línea sin cambiar el IVA conserva su origen', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, { gtin: EAN });
    await pedir('PUT', `/${rid}/lineas/${l.id}`, { ivaPct: 10, unidades: 5 });
    expect(await fila(l.id)).toMatchObject({ unidades: 5, ivaOrigen: 'siweb' });
    await pedir('PUT', `/${rid}/lineas/${l.id}`, { ivaPct: 4 });
    expect(await fila(l.id)).toMatchObject({ ivaPct: '4.00', ivaOrigen: 'manual' });
  });

  it('un IVA leído no válido con precio impide finalizar hasta elegir uno, que cuenta como del documento', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, {
      gtin: EAN,
      precioBruto: '10',
      ivaPct: 12,
      ivaOrigen: 'documento',
    });
    expect(await fila(l.id)).toMatchObject({ ivaRevisar: true, rePct: null, precioCoste: null });
    const fin = await pedir('POST', `/${rid}/finalizar`);
    expect(fin.json.error).toMatchObject({
      code: 'RECEPCION_INCOMPLETA',
      detalles: { lineas: [{ numero: 1, faltan: ['iva'] }] },
    });
    await pedir('PUT', `/${rid}/lineas/${l.id}`, { ivaPct: 21 });
    expect(await fila(l.id)).toMatchObject({ ivaPct: '21.00', ivaOrigen: 'documento', ivaRevisar: false });
    expect((await pedir('POST', `/${rid}/finalizar`)).status).toBe(200);
  });

  it('a mano solo se admiten los tipos configurados', async () => {
    const rid = await nueva();
    const r = await pedir('POST', `/${rid}/lineas`, { tipo: 'producto', nombre: 'X', ivaPct: 12 });
    expect(r.status).toBe(400);
  });

  it('el IVA del documento distinto del de Siweb360 crea una tarea; igual, no', async () => {
    const doc = { gtin: EAN, ivaOrigen: 'documento' };
    const igual = await nueva();
    await linea(igual, { ...doc, ivaPct: 10 });
    await pedir('POST', `/${igual}/finalizar`);
    expect(await tareas()).toEqual([]);
    for (let i = 0; i < 2; i++) {
      const rid = await nueva();
      await linea(rid, { ...doc, ivaPct: 21 });
      await pedir('POST', `/${rid}/finalizar`);
    }
    expect(await tareas()).toMatchObject([
      { tipo: 'iva', variantId: 9101, propuesta: { sku: PIENSO, ivaPct: 21, ivaSiweb: 10 } },
    ]);
  });

  it('dos líneas del mismo producto con IVA distinto: se avisa y no se crea la tarea', async () => {
    const rid = await nueva();
    await linea(rid, { gtin: EAN, ivaPct: 21, ivaOrigen: 'documento' });
    await linea(rid, { nombre: 'B', gtin: EAN, ivaPct: 4, ivaOrigen: 'documento' });
    expect((await pedir('POST', `/${rid}/finalizar`)).json.ivaEnConflicto).toEqual([PIENSO]);
    expect(await tareas()).toEqual([]);
  });

  it('enlazar después otra línea del mismo producto con otro IVA retira la tarea y avisa', async () => {
    const rid = await nueva();
    await linea(rid, { gtin: EAN, ivaPct: 21, ivaOrigen: 'documento' });
    const { linea: b } = await linea(rid, { nombre: 'B', ivaPct: 4, ivaOrigen: 'documento' });
    await pedir('POST', `/${rid}/finalizar`);
    const [t] = await tareas();
    expect(t).toMatchObject({ estado: 'pendiente', propuesta: { ivaPct: 21 } });
    expect((await sku(rid, b.id, PIENSO)).json.ivaEnConflicto).toEqual([PIENSO]);
    expect(await tareas()).toMatchObject([{ estado: 'descartada', propuesta: { ivaPct: 21 } }]);
    const audit = await E.h.db.select().from(auditEvent).where(eq(auditEvent.entidadId, t!.id));
    const reglaVersion = E.deps.rules.bundle.precios.version;
    expect(audit).toHaveLength(2);
    for (const e of audit) expect(e.despues).toMatchObject({ reglaVersion });
  });

  it('enlazar después otra línea con el mismo IVA mantiene la tarea, sin avisar', async () => {
    const rid = await nueva();
    await linea(rid, { gtin: EAN, ivaPct: 21, ivaOrigen: 'documento' });
    const { linea: b } = await linea(rid, { nombre: 'B', ivaPct: 21, ivaOrigen: 'documento' });
    await pedir('POST', `/${rid}/finalizar`);
    expect((await sku(rid, b.id, PIENSO)).json.ivaEnConflicto).toEqual([]);
    expect(await tareas()).toMatchObject([{ estado: 'pendiente', propuesta: { ivaPct: 21 } }]);
  });

  it('cambiar el régimen conserva el IVA y su origen', async () => {
    const rid = await nueva();
    const { linea: l } = await linea(rid, { precioBruto: '10' });
    await pedir('PUT', `/${rid}`, { regimen: 'nacional' });
    const f = await fila(l.id);
    expect(f).toMatchObject({ ivaPct: '21.00', ivaOrigen: 'defecto' });
    expect(Number(f.precioCoste)).toBe(10);
  });
});
