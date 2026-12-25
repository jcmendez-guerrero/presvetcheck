import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEvent, dispensacion, pedidoPendiente, receta, recetaLinea } from '@mmx/db';
import type { RecetaConfirmadaInput } from '@mmx/shared';
import type { RecetaEnEspera } from '../src/servicios/pendientes';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';

/** Recetas a la espera de pedido (specs/024). */
let E: Entorno;
beforeAll(async () => {
  E = await entorno();
}, 180_000);
afterAll(async () => {
  await E.app.close();
});

const CLV = { '570016': [{ lote: 'CLV-2611', caducidad: '2026-11-30', disponible: 9 }] };
beforeEach(() => {
  E.stock.datos = {};
});

const u = 'dev-empleado' as const;
const post = (url: string, body: unknown = {}) => api(E.app, u, 'POST', url, body);
const evaluar = (id: string) => post(`/api/recetas/${id}/evaluar`);
const envase = {
  lote: 'CLV-2611',
  caducidad: '2026-11-30',
  unidades: 1,
  metodoCaptura: 'manual',
  cnEscaneado: '570016',
};
const dispensar = (recetaId: string, extra: object = {}) =>
  post('/api/dispensaciones', {
    conReceta: true,
    recetaId,
    lineaOrden: 1,
    cn: '570016',
    envases: [envase],
    ...extra,
  });

async function preparar(cambios: (r: RecetaConfirmadaInput) => RecetaConfirmadaInput = (r) => r) {
  const id = await crearReceta(E.app);
  await confirmar(E.app, id, (r) => cambios(recetaCorrecta()(r)));
  return id;
}
const conEnvases = (n: number) => (r: RecetaConfirmadaInput) => ({
  ...r,
  lineas: r.lineas?.map((l) => ({ ...l, cantidadEnvases: n })),
});
/** Dos líneas: la 1 es CLAVUBAY (570016) y la 2, otro formato (570017). */
const dosLineas = (r: RecetaConfirmadaInput) => ({
  ...r,
  lineas: [1, 2].map((orden) => ({ ...r.lineas![0]!, orden, cn: orden === 1 ? '570016' : '570017' })),
});
/** Receta evaluada sin existencias: a la espera. */
async function enEspera(cambios?: Parameters<typeof preparar>[0]) {
  const id = await preparar(cambios);
  const ev = await evaluar(id);
  expect(ev.json.lineas[0].resultado.decision).toBe('PEDIR');
  return id;
}
const lista = async () => (await api(E.app, u, 'GET', '/api/pendientes')).json.enEspera as RecetaEnEspera[];
const buscar = async (id: string) => (await lista()).find((r) => r.recetaId === id);
const lineaDb = async (id: string, orden = 1) =>
  (
    await E.h.db
      .select()
      .from(recetaLinea)
      .where(and(eq(recetaLinea.recetaId, id), eq(recetaLinea.orden, orden)))
  )[0]!;
const pedidosDe = async (id: string, orden = 1) =>
  E.h.db
    .select()
    .from(pedidoPendiente)
    .where(eq(pedidoPendiente.recetaLineaId, (await lineaDb(id, orden)).id));
const pedir = async (id: string, extra: object = {}) =>
  post('/api/pedidos', { cn: '570016', recetaLineaId: (await lineaDb(id)).id, ...extra });
const avisoInicio = async () =>
  (await api(E.app, u, 'GET', '/api/inicio')).json.pedidosRecibidosPendientesEntrega as number;
/** Lo que hace finalizar una recepción con ese código nacional. */
async function recibir(cn = '570016') {
  const r = await post('/api/recepciones', {
    distribuidor: 'Distribuidora Test',
    albaran: `A-${Math.random()}`,
  });
  const id = r.json.id as string;
  const l = await post(`/api/recepciones/${id}/lineas`, {
    cn,
    lote: 'CLV-2611',
    caducidad: '2027-11-30',
    unidades: 1,
    precioNetoCompra: '5.00',
    ivaPct: 10,
  });
  expect(l.status, JSON.stringify(l.json)).toBeLessThan(300);
  const f = await post(`/api/recepciones/${id}/finalizar`);
  expect(f.status, JSON.stringify(f.json)).toBe(200);
}

describe('encontrar la receta y completarla', () => {
  it('«Pedir» sin pulsar nada aparece, y sigue tras abrirla con existencias', async () => {
    const id = await enEspera();
    expect(await buscar(id)).toMatchObject({
      numero: expect.stringMatching(/^R-/),
      entregadaEnParte: false,
      haLlegado: false,
      lineas: [
        { orden: 1, cn: '570016', faltanEnvases: 1, faltanUnidadesForma: null, situacion: 'sin_pedido' },
      ],
    });
    E.stock.datos = CLV;
    expect((await evaluar(id)).json.lineas[0]).toMatchObject({
      estado: 'PENDIENTE',
      resultado: { decision: 'DISPENSAR' },
    });
    expect(await buscar(id)).toBeDefined();
  });

  it('entregada a medias: falta el resto; al completarla sale y al anular vuelve', async () => {
    const id = await enEspera(conEnvases(2));
    E.stock.datos = CLV;
    expect((await dispensar(id)).status).toBe(201);
    expect(await buscar(id)).toMatchObject({ entregadaEnParte: true, lineas: [{ faltanEnvases: 1 }] });
    const r = await dispensar(id);
    expect(r.status).toBe(201);
    expect(await buscar(id)).toBeUndefined();
    await post(`/api/dispensaciones/${r.json.dispensaciones[0]}/anular`, {
      motivo: 'Lote mal capturado al leer',
    });
    expect(await buscar(id)).toMatchObject({ lineas: [{ faltanEnvases: 1 }] });
  });

  it('dos medicamentos: una sola receta y, tras entregar uno, solo falta el otro', async () => {
    const id = await enEspera(dosLineas);
    expect((await lista()).filter((r) => r.recetaId === id)).toHaveLength(1);
    expect((await buscar(id))!.lineas.map((l) => l.orden)).toEqual([1, 2]);
    E.stock.datos = CLV;
    const r = await dispensar(id, { pendientes: { lineas: [2], contactoTutor: 'CONTACTO-SECRETO' } });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(await buscar(id)).toMatchObject({
      entregadaEnParte: true,
      lineas: [{ orden: 2, cn: '570017', situacion: 'pedido' }],
    });
    E.stock.datos = {};
    const ev = await evaluar(id);
    expect(ev.json.lineas.map((l: { estado: string }) => l.estado)).toEqual([
      'DISPENSADA',
      'PENDIENTE_ENTREGA',
    ]);
  });

  it('entrega por fracciones: faltan unidades de dosificación', async () => {
    const id = await enEspera();
    const l = await lineaDb(id);
    await E.h.db.update(recetaLinea).set({ unidadesFormaPrescritas: 10 }).where(eq(recetaLinea.id, l.id));
    await E.h.db.insert(dispensacion).values({
      recetaLineaId: l.id,
      recetaId: id,
      canal: 'presencial',
      conReceta: true,
      cn: '570016',
      nombreFarmaco: 'CLAVUBAY',
      lote: 'L',
      unidades: 0,
      unidadesForma: 4,
      metodoCaptura: 'manual',
      empleado: u,
      fechaVenta: new Date('2026-10-14T10:00:00Z'),
    });
    expect((await buscar(id))!.lineas[0]).toMatchObject({ faltanUnidadesForma: 6 });
  });

  it('sin número aparece; la de alta manual y la que no espera, no', async () => {
    const sinNumero = await enEspera();
    await E.h.db.update(receta).set({ numero: null }).where(eq(receta.id, sinNumero));
    expect(await buscar(sinNumero)).toMatchObject({ numero: null });
    const manual = await enEspera();
    await E.h.db
      .update(receta)
      .set({ origen: 'manual', motivoAlta: 'Prueba', custodiaPapel: 'Archivo' })
      .where(eq(receta.id, manual));
    expect(await buscar(manual)).toBeUndefined();
    E.stock.datos = CLV;
    const normal = await preparar();
    await evaluar(normal);
    expect(await buscar(normal)).toBeUndefined();
  });

  it('muestra más de 200 recetas, sin recortar y de la más antigua a la más reciente', async () => {
    const rs = await E.h.db
      .insert(receta)
      .values(
        Array.from({ length: 210 }, (_, i) => ({
          tipo: 'papel' as const,
          creadaPor: u,
          numero: `MASIVA-${i}`,
          fechaEmision: `20${String(20 - (i % 20)).padStart(2, '0')}-01-01`,
        })),
      )
      .returning({ id: receta.id });
    await E.h.db
      .insert(recetaLinea)
      .values(rs.map((r) => ({ recetaId: r.id, orden: 1, esperaDesde: new Date('2026-01-01T00:00:00Z') })));
    const masivas = (await lista()).filter((r) => r.numero?.startsWith('MASIVA-'));
    expect(masivas).toHaveLength(210);
    expect(masivas.map((r) => r.fecha)).toEqual(masivas.map((r) => r.fecha).sort());
    await E.h.db.update(recetaLinea).set({ esperaDesde: null }).where(eq(recetaLinea.recetaId, rs[0]!.id));
    for (const r of rs) await E.h.db.delete(recetaLinea).where(eq(recetaLinea.recetaId, r.id));
  });

  it('no devuelve datos del tutor', async () => {
    const id = await enEspera((r) => ({
      ...r,
      titular: { ...r.titular!, nombre: 'TUTOR-SECRETO', telefono: '699111222' },
    }));
    await pedir(id, { contactoTutor: 'CONTACTO-SECRETO' });
    const texto = (await api(E.app, u, 'GET', '/api/pendientes')).res.body;
    expect(texto).toContain(id);
    expect(texto).not.toMatch(/SECRETO|699111222/);
  });

  it('corregir el medicamento reinicia la espera; quitar una línea con pedido se guarda sin error', async () => {
    const id = await enEspera(dosLineas);
    await pedir(id);
    const linea2 = await lineaDb(id, 2);
    await post('/api/pedidos', { cn: '570017', recetaLineaId: linea2.id });
    const [p2] = await pedidosDe(id, 2);
    await confirmar(E.app, id, (r) => ({ ...r, lineas: [{ ...r.lineas![0]!, cn: '570017' }] }));
    expect((await pedidosDe(id)).map((p) => p.estado)).toEqual(['cancelado']);
    expect((await lineaDb(id)).esperaDesde).toBeNull();
    const [cancelado] = await E.h.db.select().from(pedidoPendiente).where(eq(pedidoPendiente.id, p2!.id));
    expect(cancelado).toMatchObject({ estado: 'cancelado', recetaLineaId: linea2.id });
    expect((await lineaDb(id, 2)).estado).toBe('NO_EN_RECETA');
    expect(await buscar(id)).toBeUndefined();
  });
});

describe('pedido vinculado y aviso de Inicio', () => {
  it('pide lo que falta, no duplica y valida la línea', async () => {
    const id = await enEspera(conEnvases(3));
    const a = await pedir(id, { unidades: 1 });
    expect(a.status).toBe(201);
    const b = await pedir(id, { contactoTutor: '600' });
    expect(b.status).toBe(200);
    expect(b.json).toEqual({ id: a.json.id, creado: false });
    const pedidos = await pedidosDe(id);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]).toMatchObject({ unidades: 3, contactoTutorEnc: expect.any(String) });
    expect((await pedir(id, { cn: '570017' })).status).toBe(400);
    expect(
      (await post('/api/pedidos', { cn: '570016', recetaLineaId: '00000000-0000-4000-8000-000000000000' }))
        .status,
    ).toBe(404);
    E.stock.datos = CLV;
    expect((await dispensar(id, { envases: [{ ...envase, unidades: 3 }] })).status).toBe(201);
    expect((await pedir(id)).status).toBe(409);
    expect((await post('/api/pedidos', { cn: '570016' })).status).toBe(201);
  });

  it('dos entregas dejando pendiente la misma línea no duplican su pedido', async () => {
    const id = await enEspera((r) => {
      const d = dosLineas(r);
      return { ...d, lineas: d.lineas.map((l) => ({ ...l, cantidadEnvases: 2 })) };
    });
    E.stock.datos = CLV;
    const pendientes = { lineas: [2], contactoTutor: '600' };
    expect((await dispensar(id, { pendientes })).status).toBe(201);
    expect((await dispensar(id, { pendientes: { ...pendientes, contactoTutor: null } })).status).toBe(201);
    const pedidos = await pedidosDe(id, 2);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]!.contactoTutorEnc).not.toBeNull();
  });

  it('al recibir va la primera y avisa; entregar una parte vuelve a pedido y completarla apaga el aviso', async () => {
    const id = await enEspera(conEnvases(2));
    await pedir(id);
    // Pedido sin receta: no se sabe de quién es y no debe encender el aviso para siempre.
    await post('/api/pedidos', { cn: '570016' });
    await recibir();
    const l = await lista();
    expect(l.find((r) => r.recetaId === id)).toMatchObject({
      haLlegado: true,
      lineas: [{ situacion: 'recibido' }],
    });
    const llegadas = l.filter((r) => r.haLlegado);
    expect(l.slice(0, llegadas.length)).toEqual(llegadas);
    const antes = await avisoInicio();
    expect(antes).toBe(llegadas.length);

    E.stock.datos = CLV;
    expect((await dispensar(id)).status).toBe(201);
    expect(await buscar(id)).toMatchObject({
      haLlegado: false,
      lineas: [{ situacion: 'pedido', faltanEnvases: 1 }],
    });
    expect((await pedidosDe(id))[0]).toMatchObject({ estado: 'pendiente', unidades: 1 });
    expect(await avisoInicio()).toBe(antes - 1);

    expect((await dispensar(id)).status).toBe(201);
    expect((await pedidosDe(id)).map((p) => p.estado)).toEqual(['entregado']);
    expect(await buscar(id)).toBeUndefined();
  });

  it('un pedido recibido de una línea ya entregada no cuenta en el aviso', async () => {
    const id = await enEspera();
    E.stock.datos = CLV;
    expect((await dispensar(id)).status).toBe(201);
    const antes = await avisoInicio();
    // Así quedaban los pedidos antes de specs/024: entregar no los cerraba.
    await E.h.db.insert(pedidoPendiente).values({
      cn: '570016',
      unidades: 1,
      motivo: 'Antiguo',
      recetaLineaId: (await lineaDb(id)).id,
      estado: 'recibido',
      creadoPor: u,
    });
    expect(await avisoInicio()).toBe(antes);
    expect(await buscar(id)).toBeUndefined();
  });

  it('entregar un sustituto también cierra el pedido', async () => {
    const id = await enEspera();
    await pedir(id);
    E.stock.datos = { '999901': [{ lote: 'GEN-1', caducidad: '2027-09-30', disponible: 3 }] };
    const s = await post(`/api/recetas/${id}/lineas/1/sustituir-manual`, {
      cn: '999901',
      nregistro: '9999 TEST',
      motivo: 'Sin existencias del prescrito',
    });
    expect(s.status, JSON.stringify(s.json)).toBeLessThan(300);
    const r = await dispensar(id, {
      cn: '999901',
      sustitucionId: s.json.sustitucionId ?? s.json.id,
      envases: [{ ...envase, lote: 'GEN-1', caducidad: '2027-09-30', cnEscaneado: '999901' }],
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect((await pedidosDe(id)).map((p) => p.estado)).toEqual(['entregado']);
  });
});

describe('ya no se espera', () => {
  const dejar = (id: string, orden = 1) => post(`/api/recetas/${id}/lineas/${orden}/dejar-de-esperar`);

  it('sale de la lista, cancela el pedido una vez y no vuelve al reevaluar, pero sí al pedirla', async () => {
    const id = await enEspera();
    await pedir(id);
    expect((await dejar(id)).status).toBe(200);
    expect((await dejar(id)).status).toBe(200);
    expect(await buscar(id)).toBeUndefined();
    expect((await pedidosDe(id)).map((p) => p.estado)).toEqual(['cancelado']);
    const eventos = await E.h.db
      .select()
      .from(auditEvent)
      .where(
        and(eq(auditEvent.accion, 'espera_descartar'), eq(auditEvent.entidadId, (await lineaDb(id)).id)),
      );
    expect(eventos).toHaveLength(1);
    expect(eventos[0]!.actor).toBe(u);
    await evaluar(id);
    expect(await buscar(id)).toBeUndefined();
    expect((await pedir(id)).status).toBe(201);
    expect(await buscar(id)).toMatchObject({ lineas: [{ situacion: 'pedido' }] });
  });

  it('no toca las entregas, y entregar otra parte la devuelve a la lista', async () => {
    const id = await enEspera(conEnvases(3));
    E.stock.datos = CLV;
    await dispensar(id);
    const entregas = () => E.h.db.select().from(dispensacion).where(eq(dispensacion.recetaId, id));
    const antes = await entregas();
    expect((await dejar(id)).status).toBe(200);
    expect(await entregas()).toEqual(antes);
    expect(await buscar(id)).toBeUndefined();
    expect((await dispensar(id)).status).toBe(201);
    expect(await buscar(id)).toMatchObject({ lineas: [{ faltanEnvases: 1 }] });
  });

  it('dejarla pendiente al entregar otra la devuelve a la lista, aunque no tenga código nacional', async () => {
    const id = await enEspera((r) => {
      const d = dosLineas(r);
      return { ...d, lineas: d.lineas.map((l) => ({ ...l, cantidadEnvases: 2 })) };
    });
    const l2 = await lineaDb(id, 2);
    await E.h.db.update(recetaLinea).set({ cnPrescrito: null }).where(eq(recetaLinea.id, l2.id));
    expect((await dejar(id, 2)).status).toBe(200);
    expect((await buscar(id))!.lineas.map((l) => l.orden)).toEqual([1]);
    E.stock.datos = CLV;
    expect((await dispensar(id, { pendientes: { lineas: [2], contactoTutor: null } })).status).toBe(201);
    expect((await buscar(id))!.lineas.map((l) => l.orden)).toEqual([1, 2]);
  });

  it('404 si no existe y 409 si no está a la espera', async () => {
    E.stock.datos = CLV;
    const id = await preparar();
    await evaluar(id);
    expect((await dejar(id)).status).toBe(409);
    expect((await dejar(id, 9)).status).toBe(404);
    await dispensar(id);
    expect((await dejar(id)).status).toBe(409);
  });
});
