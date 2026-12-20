import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { eq, like } from 'drizzle-orm';
import {
  auditEvent,
  distribuidor,
  outbox,
  recepcion,
  recepcionLinea,
  siwebTarea,
  siwebVariantMap,
  type DbHandle,
} from '@mmx/db';
import { createTestDb } from '@mmx/db/testing';
import { SiwebClient } from '../src/client';
import { VariantResolver, eanDeGtin } from '../src/mapeo';
import {
  ERROR_EAN_DE_OTRA_VARIANTE,
  OPERACION_ANADIR_CODIGO_BARRAS,
  OutboxService,
  type CodigoBarrasPendiente,
} from '../src/outbox';
import { BandejaSiweb, crearTareaProducto } from '../src/tareas';

/** «Otros productos» de una recepción enlazados con Siweb360 (specs/019). */
const BASE = 'https://siweb.test/api/public/';
const fx = (f: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../fixtures/siweb', f), 'utf8'));
const EAN = '8412345678905';
const server = setupServer();
const client = new SiwebClient({
  baseUrl: BASE,
  token: 'tok-test',
  rps: 1000,
  sleep: async () => {},
  random: () => 0,
  baseDelayMs: 1,
  timeoutMs: 30,
});
let h: DbHandle;
let dist = '';

beforeAll(async () => {
  server.listen({ onUnhandledRequest: 'error' });
  h = await createTestDb({ seed: true });
  const [d] = await h.db.select().from(distribuidor).limit(1);
  dist = d!.id;
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
beforeEach(async () => {
  await h.db.delete(outbox);
  await h.db.delete(siwebTarea);
});

const catalogo = (data: unknown[] = fx('variants-busqueda-ean.json').data) =>
  server.use(
    http.get(`${BASE}inventory/variants`, () =>
      HttpResponse.json({
        success: true,
        data,
        pagination: { page: 1, limit: 200, total: data.length, pages: 1 },
      }),
    ),
  );
const resolver = () => new VariantResolver(h.db, client, '^CN(\\d{6})$');
const svc = (modo: 'off' | 'entries_only' = 'entries_only', datosProducto = true) =>
  new OutboxService(
    h.db,
    client,
    { modo, almacenId: async () => 21, pruebaVigente: async () => new Date(), datosProducto },
    { log: () => {} },
  );

describe('buscar el producto en Siweb360 (US1)', () => {
  it.each([
    ['EAN-13', EAN],
    ['GTIN-14 del escáner', `0${EAN}`],
    ['un código que no es el principal', '7777777777770'],
  ])('%s: una coincidencia exacta', async (_n, gtin) => {
    catalogo();
    expect(await resolver().buscarPorEan(gtin)).toMatchObject({ estado: 'UNICA', variante: { id: 9101 } });
  });

  it('lo que solo coincide por texto (SKU) no vale', async () => {
    catalogo([fx('variants-busqueda-ean.json').data[1]]);
    expect(await resolver().buscarPorEan(EAN)).toEqual({ estado: 'NINGUNA' });
  });

  it('en varios productos; y sin los campos de códigos, ninguna', async () => {
    const [v] = fx('variants-busqueda-ean.json').data;
    catalogo([v, { ...v, id: 9109 }]);
    expect(await resolver().buscarPorEan(EAN)).toMatchObject({ estado: 'VARIAS' });
    catalogo([{ id: 1, sku: 'X' }]);
    expect(await resolver().buscarPorEan(EAN)).toEqual({ estado: 'NINGUNA' });
  });

  it('SKU exacto sin distinguir mayúsculas; uno parcial no vale', async () => {
    catalogo();
    expect(await resolver().buscarPorSku(' pienso-test-5kg ')).toMatchObject({ id: 9101 });
    expect(await resolver().buscarPorSku('PIENSO-TEST')).toBeNull();
  });

  it('a Siweb360 se envía el EAN-13 de un GTIN-14 que empieza por 0', () => {
    expect(eanDeGtin(`0${EAN}`)).toBe(EAN);
    expect(eanDeGtin(`1${EAN}`)).toBe(`1${EAN}`);
  });
});

interface L {
  tipo?: 'medicamento' | 'producto';
  variant: number | null;
  stock?: boolean;
  precio?: boolean;
  coste?: string | null;
}
let n = 0;
async function recepcionFinalizada(lineas: L[], productosSiweb = true) {
  const [r] = await h.db
    .insert(recepcion)
    .values({ distribuidorId: dist, fechaCompra: '2026-10-14', empleado: 'dev-empleado', productosSiweb })
    .returning();
  for (const [i, l] of lineas.entries()) {
    const producto = (l.tipo ?? 'producto') === 'producto';
    await h.db.insert(recepcionLinea).values({
      recepcionId: r!.id,
      numero: i + 1,
      tipo: producto ? 'producto' : 'medicamento',
      cn: producto ? null : `59${String(++n).padStart(4, '0')}`,
      nombreFarmaco: 'X',
      lote: producto ? null : 'L1',
      caducidad: producto ? null : '2027-12-31',
      unidades: 3,
      origenDatos: producto ? 'manual' : 'cimavet',
      siwebVariantId: l.variant,
      siwebSku: producto && l.variant ? `SKU-${l.variant}` : null,
      actualizarStock: l.stock ?? true,
      actualizarPrecio: l.precio ?? false,
      precioNetoCompra: l.coste ? '10.0000' : null,
      precioCoste: l.coste ?? null,
      empleado: 'dev-empleado',
    });
  }
  await h.db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, r!.id));
  return r!.id;
}
const lineasDe = (id: string) =>
  h.db.select().from(recepcionLinea).where(eq(recepcionLinea.recepcionId, id)).orderBy(recepcionLinea.numero);
const claves = async (prefijo = 'MMX-') =>
  (
    await h.db
      .select()
      .from(outbox)
      .where(like(outbox.idempotencyKey, `${prefijo}%`))
  )
    .map((f) => f.operation)
    .sort();
const sync = async (id: string) =>
  (await h.db.select().from(recepcion).where(eq(recepcion.id, id)))[0]!.syncEstado;
const encolar = (id: string, s = svc()) => h.db.transaction((tx) => s.encolarRecepcion(tx, id));

describe('entrada de stock de «otros productos» (US2)', () => {
  it('medicamento + producto enlazado + producto sin SKU: dos entradas y una pendiente', async () => {
    const enviados: Record<string, unknown>[] = [];
    server.use(
      http.post(`${BASE}inventory/stock/adjustments`, async ({ request }) => {
        enviados.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(fx('doc-adjustment.json'));
      }),
    );
    const id = await recepcionFinalizada([
      { tipo: 'medicamento', variant: 9001 },
      { variant: 9101 },
      { variant: null },
    ]);
    expect(await encolar(id)).toMatchObject({ encoladas: 2, pendientesAlta: 1 });
    expect(await svc().despachar()).toMatchObject({ sent: 2 });
    // Un producto sin lote ni caducidad se envía sin esos campos.
    const producto = enviados.find((e) => e.variant_id === 9101)!;
    expect(producto).toMatchObject({ quantity: 3, reason: 'purchase_receipt' });
    expect(producto).not.toHaveProperty('batch_number');
    expect(producto).not.toHaveProperty('expiry_date');
    expect(await sync(id)).toBe('PENDIENTE_ALTA_SIWEB');

    // Al enlazarla después se encola una sola vez y la recepción acaba sincronizada.
    const pendiente = (await lineasDe(id))[2]!;
    await h.db.transaction((tx) => svc().reencolarLinea(tx, pendiente.id, 9102, 'SKU-9102'));
    await expect(
      h.db.transaction((tx) => svc().reencolarLinea(tx, pendiente.id, 9102, 'SKU-9102')),
    ).rejects.toMatchObject({ code: 'RECEPCION_NO_EDITABLE' });
    expect(await svc().despachar()).toMatchObject({ sent: 1 });
    expect((await lineasDe(id))[2]).toMatchObject({ estado: 'SINCRONIZADA', siwebSku: 'SKU-9102' });
    expect(await sync(id)).toBe('SINCRONIZADA');
  });

  it('solo productos: la recepción queda ENCOLADA; repetir no duplica', async () => {
    const id = await recepcionFinalizada([{ variant: 9101 }]);
    await encolar(id);
    await encolar(id);
    expect(await claves('MMX-REC')).toHaveLength(1);
    expect(await sync(id)).toBe('ENCOLADA');
  });

  it('«Actualizar stock» desmarcado o escritura apagada: sin entrada', async () => {
    await encolar(await recepcionFinalizada([{ variant: 9101, stock: false }]));
    await encolar(await recepcionFinalizada([{ variant: 9101 }]), svc('off'));
    expect(await claves('MMX-REC')).toHaveLength(0);
  });

  it('los productos de recepciones anteriores nunca se envían (FR-004a)', async () => {
    const id = await recepcionFinalizada(
      [{ tipo: 'medicamento', variant: 9001 }, { variant: 9101 }, { variant: null }],
      false,
    );
    expect(await encolar(id)).toMatchObject({ encoladas: 1, pendientesAlta: 0 });
    const viejo = (await lineasDe(id))[2]!;
    await expect(
      h.db.transaction((tx) => svc().reencolarLinea(tx, viejo.id, 9102, 'X')),
    ).rejects.toMatchObject({ code: 'RECEPCION_NO_EDITABLE' });
  });
});

describe('recepción finalizada con la escritura apagada y enviada a mano (US2)', () => {
  it.each([
    ['anterior a specs/019: solo sus medicamentos', false, 1],
    ['posterior: también sus productos', true, 2],
  ])('%s', async (_n, productosSiweb, encoladas) => {
    const id = await recepcionFinalizada(
      [{ tipo: 'medicamento', variant: 9001 }, { variant: 9101 }],
      productosSiweb,
    );
    await encolar(id, svc('off'));
    expect(await svc().enviarRecepcionDesactivada(id, 'dev-admin', 'nota')).toMatchObject({ encoladas });
    expect(await claves('MMX-REC')).toHaveLength(encoladas);
  });
});

describe('líneas con «Actualizar stock» desmarcado', () => {
  it.each(['medicamento', 'producto'] as const)('%s: no deja la recepción a medias', async (tipo) => {
    server.use(
      http.post(`${BASE}inventory/stock/adjustments`, () => HttpResponse.json(fx('doc-adjustment.json'))),
    );
    const id = await recepcionFinalizada([
      { tipo, variant: 9001 },
      { tipo, variant: 9002, stock: false },
    ]);
    await encolar(id);
    expect(await svc().despachar()).toMatchObject({ sent: 1 });
    expect(await sync(id)).toBe('SINCRONIZADA');
  });
});

describe('costes de «otros productos» (US3)', () => {
  beforeEach(async () => {
    await h.db.delete(siwebVariantMap);
  });
  it.each([
    ['casilla marcada: coste del proveedor y general', { precio: true, coste: '12.6200' }, 2],
    ['casilla desmarcada: solo el del proveedor', { precio: false, coste: '12.6200' }, 1],
    ['sin precio: ninguno', { precio: true, coste: null }, 0],
  ])('%s', async (_n, l, esperados) => {
    await encolar(await recepcionFinalizada([{ variant: 9101, stock: false, ...l }]));
    expect(await claves()).toHaveLength(esperados);
  });

  it('un producto enlazado después envía también sus costes', async () => {
    const id = await recepcionFinalizada([{ variant: null, precio: true, coste: '12.6200' }]);
    await encolar(id);
    expect(await claves()).toHaveLength(0);
    const [l] = await lineasDe(id);
    await h.db.transaction((tx) => svc().reencolarLinea(tx, l!.id, 9101, 'S'));
    expect(await claves()).toHaveLength(3);
  });
});

describe('añadir el código de barras que falta (US1)', () => {
  const pendiente = async (o: Partial<CodigoBarrasPendiente> = {}): Promise<CodigoBarrasPendiente> => {
    const id = await recepcionFinalizada([{ variant: 9102 }]);
    const [l] = await lineasDe(id);
    return { lineaId: l!.id, variantId: 9102, sku: 'COLLAR', gtin: `0${EAN}`, sinCodigos: true, ...o };
  };
  const anadir = (p: CodigoBarrasPendiente, s = svc()) =>
    h.db.transaction((tx) => s.anadirCodigoBarras(tx, p, 'dev-empleado'));
  const ruta = `${BASE}inventory/variants/9102/barcodes`;

  it('envía el EAN-13, principal solo si no tenía ninguno, y una sola vez', async () => {
    const cuerpos: unknown[] = [];
    server.use(
      http.post(ruta, async ({ request }) => {
        cuerpos.push(await request.json());
        return HttpResponse.json(fx('barcode-anadido.json'));
      }),
    );
    const p = await pendiente();
    await anadir(p);
    await anadir(p);
    expect(await svc().despachar()).toEqual({ sent: 1, failed: 0, needs_reconciliation: 0 });
    expect(cuerpos).toEqual([{ barcode: EAN, code_type: 'EAN13', is_primary: true }]);
    // Otra recepción del mismo producto mientras tanto no lo repite.
    await anadir(await pendiente({ sinCodigos: false }));
    expect(await claves('MMX-EAN')).toHaveLength(1);
    // Nada de esto cambia el estado de la línea (eso es de la entrada de stock).
    const [l] = await h.db.select().from(recepcionLinea).where(eq(recepcionLinea.id, p.lineaId));
    expect(l!.estado).not.toBe('SINCRONIZADA');
  });

  it('409: ya es de otro producto → fallida, sin reintentos', async () => {
    let llamadas = 0;
    server.use(
      http.post(ruta, () => {
        llamadas++;
        return HttpResponse.json(fx('barcode-409.json'), { status: 409 });
      }),
    );
    await anadir(await pendiente());
    expect(await svc().despachar()).toMatchObject({ failed: 1 });
    expect(await svc().despachar()).toMatchObject({ failed: 0 });
    expect(llamadas).toBe(1);
    expect((await svc().listar(['failed']))[0]).toMatchObject({
      operation: OPERACION_ANADIR_CODIGO_BARRAS,
      lastError: ERROR_EAN_DE_OTRA_VARIANTE,
    });
  });

  it.each([
    ['5xx', () => new HttpResponse(null, { status: 500 })],
    [
      'timeout tras enviar',
      async () => {
        await delay(200);
        return HttpResponse.json(fx('barcode-anadido.json'));
      },
    ],
  ])('%s → en revisión y nunca se reenvía solo; resolverla no toca la línea', async (_n, respuesta) => {
    server.use(http.post(ruta, respuesta));
    const p = await pendiente();
    await anadir(p);
    expect(await svc().despachar()).toMatchObject({ needs_reconciliation: 1 });
    expect(await svc().despachar()).toEqual({ sent: 0, failed: 0, needs_reconciliation: 0 });
    const antes = await h.db.select().from(recepcionLinea).where(eq(recepcionLinea.id, p.lineaId));
    const [f] = await svc().listar(['needs_reconciliation']);
    await svc().resolver(f!.id, 'confirmar_aplicada', 'dev-admin', 'Comprobado');
    expect(await h.db.select().from(recepcionLinea).where(eq(recepcionLinea.id, p.lineaId))).toEqual(antes);
  });

  it.each([
    ['interruptor apagado', () => svc('entries_only', false), {}],
    ['escritura apagada', () => svc('off'), {}],
    ['Siweb360 no respondió al comprobar', () => svc(), { sinCodigos: null }],
  ])('%s → una sola tarea manual', async (_n, s, o) => {
    const p = await pendiente(o);
    await anadir(p, s());
    await anadir(p, s());
    const tareas = await h.db.select().from(siwebTarea);
    expect(tareas).toHaveLength(1);
    expect(tareas[0]).toMatchObject({
      tipo: 'codigo_barras',
      cn: null,
      variantId: 9102,
      propuesta: { sku: 'COLLAR', ean: EAN },
    });
    expect(await claves('MMX-EAN')).toHaveLength(0);
  });
});

describe('tareas manuales de «otros productos»', () => {
  const bandeja = () => new BandejaSiweb(h.db, client, resolver());
  const crear = async (t: Parameters<typeof crearTareaProducto>[1]) => {
    await crearTareaProducto(h.db, t);
    return (await h.db.select().from(siwebTarea))[0]!.id;
  };
  const base = { lineaId: '00000000-0000-4000-8000-000000000001', actor: 'dev-empleado' };

  it('código de barras: solo se da por hecha si el producto ya lo tiene', async () => {
    const id = await crear({
      ...base,
      tipo: 'codigo_barras',
      variantId: 9101,
      propuesta: { sku: 'PIENSO-TEST-5KG', ean: EAN },
    });
    catalogo([]);
    await expect(bandeja().marcarHecha(id, 'dev-admin')).rejects.toMatchObject({ code: 'CONFLICTO' });
    catalogo();
    await bandeja().marcarHecha(id, 'dev-admin');
    expect((await h.db.select().from(siwebTarea))[0]).toMatchObject({ estado: 'hecha' });
    const audit = await h.db.select().from(auditEvent).where(eq(auditEvent.entidadId, id));
    expect(audit.map((a) => a.accion)).toEqual(['siweb_tarea_crear', 'siweb_tarea_hecha']);
  });

  it('IVA: una por producto (la más reciente) y solo se cierra cuando Siweb360 ya lo tiene', async () => {
    const t = { ...base, tipo: 'iva' as const, variantId: 9102, reglaVersion: 'v' };
    await crear({ ...t, propuesta: { sku: 'C', ivaPct: 4, ivaSiweb: 10 } });
    const id = await crear({ ...t, propuesta: { sku: 'C', ivaPct: 21, ivaSiweb: 10 } });
    expect(await h.db.select().from(siwebTarea)).toMatchObject([{ propuesta: { ivaPct: 21 } }]);
    const ficha = (price_tax_rate: number | null) =>
      server.use(
        http.get(`${BASE}inventory/variants/9102`, () =>
          HttpResponse.json({ success: true, data: { ...fx('variant-iva.json').data, price_tax_rate } }),
        ),
      );
    ficha(10);
    await expect(bandeja().marcarHecha(id, 'dev-admin')).rejects.toMatchObject({ code: 'CONFLICTO' });
    ficha(21);
    await bandeja().marcarHecha(id, 'dev-admin');
    expect((await h.db.select().from(siwebTarea))[0]).toMatchObject({ estado: 'hecha' });
  });
});
