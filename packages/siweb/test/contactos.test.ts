import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { eq } from 'drizzle-orm';
import {
  auditEvent,
  clinica,
  contactoDiferencia,
  outbox,
  veterinario,
  veterinarioClinica,
  type DbHandle,
} from '@mmx/db';
import { createTestDb } from '@mmx/db/testing';
import { claveClinica, claveVeterinario, correoTecnico } from '@mmx/domain';
import { escribirNotas, leerNotas, type EntidadContacto } from '@mmx/shared';
import { SiwebClient, SiwebValidationError } from '../src/client';
import { ContactosService, tablaContacto, type OpcionesEnvio } from '../src/contactos';
import { OutboxService } from '../src/outbox';
import { probarContactos } from '../src/prueba-contactos';
import { SimuladorContactos } from '../src/testing';

/** Envío de veterinarios y clínicas a Siweb360 (specs/027, US2 y US3). */
const BASE = 'https://siweb.test/api/public/';
const fx = (f: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../fixtures/siweb', f), 'utf8'));
const sim = new SimuladorContactos();
const server = setupServer();
const client = new SiwebClient({
  baseUrl: BASE,
  token: 'tok-test',
  rps: 1000,
  sleep: async () => {},
  random: () => 0,
  baseDelayMs: 1,
});
let h: DbHandle;
let ahora = new Date('2026-12-22T10:00:00Z');
let trazas: unknown[] = [];
const svc = (o: { activo?: boolean; prueba?: boolean } = {}) =>
  new ContactosService(
    h.db,
    client,
    { activo: o.activo ?? true, pruebaSuperada: async () => o.prueba ?? true },
    { now: () => ahora, log: (m, d) => trazas.push([m, d]) },
  );

beforeAll(async () => {
  server.listen({ onUnhandledRequest: 'error' });
  h = await createTestDb();
}, 60_000);
beforeEach(async () => {
  sim.vaciar();
  trazas = [];
  ahora = new Date('2026-12-22T10:00:00Z');
  server.use(
    http.all(`${BASE}contacts`, ({ request }) => sim.responder(request)),
    http.all(`${BASE}contacts/:id`, ({ request }) => sim.responder(request)),
  );
  await h.db.delete(contactoDiferencia);
  await h.db.delete(outbox);
  await h.db.delete(veterinario);
  await h.db.delete(clinica);
});
afterEach(() => server.resetHandlers());
afterAll(async () => {
  server.close();
  await h.close();
});

let n = 0;
const vet = async (v: Partial<typeof veterinario.$inferInsert> = {}) => {
  const base = { nombre: 'Marta Álvarez Prueba', numColegiado: `28/${++n}`, colegio: 'Madrid', ...v };
  const [f] = await h.db
    .insert(veterinario)
    .values({ clave: claveVeterinario(base.numColegiado, base.colegio), ...base })
    .returning();
  return f!;
};
const cli = async (v: Partial<typeof clinica.$inferInsert> = {}) => {
  const base = { nombre: 'Clínica Álamo', direccion: 'Calle Uno, 1', ...v };
  const [f] = await h.db
    .insert(clinica)
    .values({ nombreClave: claveClinica(base.nombre)!, ...base })
    .returning();
  return f!;
};
const relacionar = (veterinarioId: string, clinicaId: string, hasta: string | null = null) =>
  h.db
    .insert(veterinarioClinica)
    .values({ veterinarioId, clinicaId, desde: '2026-10-01', hasta, origen: 'receta', creadaPor: 'x' });
const leer = async (e: EntidadContacto, id: string) =>
  (
    await h.db
      .select()
      .from(tablaContacto(e))
      .where(eq(tablaContacto(e).id, id))
  )[0]!;
const encolar = (e: EntidadContacto, id: string, o: OpcionesEnvio = {}) =>
  h.db.transaction((tx) => svc().encolar(tx, e, id, o));
const cola = (id: string) =>
  h.db.select().from(outbox).where(eq(outbox.entidadId, id)).orderBy(outbox.createdAt);
const enviar = async (e: EntidadContacto, id: string, o: OpcionesEnvio = {}) => {
  await encolar(e, id, o);
  return svc().despachar();
};
const diferencias = (id: string) =>
  h.db.select().from(contactoDiferencia).where(eq(contactoDiferencia.entidadId, id));

describe('Cliente de contactos', () => {
  it('lee la lista y el detalle, distingue ausente de vacío y descarta los datos bancarios', async () => {
    server.use(
      http.get(`${BASE}contacts`, () => HttpResponse.json(fx('doc-contact-lista-completa.json'))),
      http.get(`${BASE}contacts/501`, () => HttpResponse.json(fx('doc-contact-completo.json'))),
      http.get(`${BASE}contacts/502`, () => HttpResponse.json(fx('doc-contact-sin-notas.json'))),
    );
    const { contactos, completa } = await client.buscarContactos('prueba');
    expect(completa).toBe(true);
    expect(contactos[0]).toMatchObject({ id: 501, notas: 'Llamar por la mañana.', codigo_postal: '28001' });
    expect(JSON.stringify(contactos)).not.toMatch(/iban|banco|cuenta/i);
    const d = await client.contacto(501);
    expect(d).toMatchObject({ tipos_relacion: ['Cliente'], archived_at: null });
    expect(JSON.stringify(d)).not.toMatch(/iban|banco|cuenta/i);
    const sin = await client.contacto(502);
    expect('notas' in sin).toBe(false);
    expect('direccion' in sin).toBe(false);
  });

  it('da de alta y actualiza sin reintentar, y rechaza un campo no previsto antes de enviar', async () => {
    server.use(
      http.post(`${BASE}contacts`, () => HttpResponse.json(fx('doc-contact-alta.json'))),
      http.put(`${BASE}contacts/501`, () => HttpResponse.json(fx('doc-contact-actualizado.json'))),
    );
    expect(await client.crearContacto({ nombre: 'A', email: 'a@example.org', tipo: 'cliente' })).toBe(501);
    expect(await client.actualizarContacto(501, { ciudad: 'Madrid' })).toBe(501);
    server.resetHandlers();
    server.use(http.all(`${BASE}contacts`, ({ request }) => sim.responder(request)));
    const conTitular = { nombre: 'A', email: 'a@example.org', tipo: 'cliente', titular: 'X' } as never;
    await expect((async () => client.crearContacto(conTitular))()).rejects.toThrow();
    expect(sim.peticiones).toEqual([]);
    sim.fallar('POST', HttpResponse.json({}, { status: 503 }));
    await expect(
      client.crearContacto({ nombre: 'A', email: 'a@example.org', tipo: 'cliente' }),
    ).rejects.toThrow();
    expect(sim.escrituras('POST')).toHaveLength(1);
    sim.fallar('POST', HttpResponse.json({ success: true, data: {} }));
    await expect(
      client.crearContacto({ nombre: 'A', email: 'a@example.org', tipo: 'cliente' }),
    ).rejects.toThrow(SiwebValidationError);
  });
});

describe('Cola de contactos', () => {
  it('no encola apagado, sin datos mínimos ni con la clínica por confirmar', async () => {
    const v = await vet();
    expect(await h.db.transaction((tx) => svc({ activo: false }).encolar(tx, 'veterinario', v.id))).toBe(
      false,
    );
    const sinColegio = await vet({ colegio: null });
    const propuesta = await cli({ siwebEstado: 'incompleto', siwebMotivo: 'CLINICA_POR_CONFIRMAR' });
    const sinDatos = await cli({ nombre: 'Otra', direccion: null });
    expect(await encolar('veterinario', sinColegio.id)).toBe(false);
    expect(await encolar('clinica', propuesta.id)).toBe(false);
    expect(await encolar('clinica', sinDatos.id)).toBe(false);
    expect(await h.db.select().from(outbox)).toEqual([]);
  });

  it('guarda solo identificadores, une los cambios en espera y numera las revisiones', async () => {
    const v = await vet({ telefono: '600111222' });
    await encolar('veterinario', v.id, { sobrescribir: ['telefono'] });
    await encolar('veterinario', v.id, { sobrescribir: ['email'] });
    const [f, ...resto] = await cola(v.id);
    expect(resto).toEqual([]);
    expect(f).toMatchObject({
      idempotencyKey: `MMX-CTO-VET-${v.id}-1`,
      payload: {
        entidad: 'veterinario',
        id: v.id,
        sobrescribir: ['telefono', 'email'],
        escribir_notas: false,
        crear: false,
      },
    });
    expect((await leer('veterinario', v.id)).siwebEstado).toBe('pendiente');
    await svc().despachar();
    await encolar('veterinario', v.id);
    expect((await cola(v.id)).map((x) => x.idempotencyKey.at(-1))).toEqual(['1', '2']);
  });

  it('apagado o sin la prueba de contactos, no sale nada', async () => {
    const v = await vet();
    await encolar('veterinario', v.id);
    await svc({ activo: false }).despachar();
    await svc({ prueba: false }).despachar();
    expect(sim.peticiones).toEqual([]);
    expect((await cola(v.id))[0]!.status).toBe('pending');
  });

  it('el despachador de stock no toca los contactos (R3)', async () => {
    const v = await vet();
    await encolar('veterinario', v.id);
    const [f] = await cola(v.id);
    const stock = new OutboxService(h.db, client, {
      modo: 'entries_only',
      almacenId: async () => 1,
      pruebaVigente: async () => new Date(),
      pruebaSalidaVigente: async () => new Date(),
    } as unknown as ConstructorParameters<typeof OutboxService>[2]);
    expect(await stock.despachar()).toEqual({ sent: 0, failed: 0, needs_reconciliation: 0 });
    // Tampoco cierra los cortados ni los lista o resuelve.
    await h.db.update(outbox).set({ lockedAt: new Date('2020-01-01T00:00:00Z') });
    await stock.despachar();
    expect((await cola(v.id))[0]).toMatchObject({ status: 'pending', attempts: 0 });
    await h.db.update(outbox).set({ status: 'needs_reconciliation' });
    expect(await stock.listar()).toEqual([]);
    await expect(stock.resolver(f!.id, 'descartar', 'dev-admin', 'x')).rejects.toThrow();
    expect((await cola(v.id))[0]!.status).toBe('needs_reconciliation');
  });
});

describe('Alta en Siweb360', () => {
  it('crea ambos en dos pasos, con proveedor, notas y relación en los dos sentidos', async () => {
    const v = await vet({ telefono: '600111222' });
    const c = await cli({ provincia: 'Madrid', codigoPostal: '28001' });
    await relacionar(v.id, c.id);
    await encolar('clinica', c.id);
    await encolar('veterinario', v.id);
    // La clínica se envía primero y se vuelve a encolar cuando el veterinario ya tiene contacto.
    expect(await svc().despachar()).toMatchObject({ sent: 3, failed: 0, needs_reconciliation: 0 });

    const [fv, fc] = [await leer('veterinario', v.id), await leer('clinica', c.id)];
    expect([fv.siwebEstado, fc.siwebEstado]).toEqual(['registrado', 'registrado']);
    expect(fv.siwebCreadoPorApp && fc.siwebCreadoPorApp).toBe(true);
    const [cv, cc] = [sim.contactos.get(fv.siwebContactId!)!, sim.contactos.get(fc.siwebContactId!)!];
    expect(cv).toMatchObject({
      nombre_empresa: v.nombre,
      telefono_principal: '600111222',
      email_general: correoTecnico('veterinario', v.numColegiado!),
      tipo_relacion: 'Proveedor',
    });
    expect(cc).toMatchObject({ provincia: 'Madrid', codigo_postal: '28001', tipo_relacion: 'Proveedor' });
    expect(leerNotas(cv.notas as string).bloque).toEqual({
      version: 1,
      tipo: 'veterinario',
      numColegiado: v.numColegiado,
      colegio: 'Madrid',
      clinicas: [{ id: cc.id, nombre: c.nombre }],
    });
    expect(leerNotas(cc.notas as string).bloque?.veterinarios).toEqual([
      { id: cv.id, nombre: v.nombre, numColegiado: v.numColegiado },
    ]);
    // Repetir sin cambios no escribe nada.
    sim.peticiones.length = 0;
    await enviar('veterinario', v.id);
    expect(sim.escrituras()).toEqual([]);
  });

  it('ni la cola, ni la auditoría, ni las trazas guardan datos personales', async () => {
    const v = await vet({ telefono: '600111222', email: 'marta.secreta@example.org' });
    sim.fallar('POST', HttpResponse.json({ error: 'marta.secreta@example.org ya existe' }, { status: 422 }));
    await enviar('veterinario', v.id);
    await h.db.update(veterinario).set({ siwebEstado: 'pendiente' });
    await enviar('veterinario', v.id);
    const aud = await h.db.select().from(auditEvent).where(eq(auditEvent.entidadId, v.id));
    expect(aud.map((a) => a.accion)).toEqual([
      'contacto_siweb_fallido',
      'contacto_siweb_alta',
      'contacto_siweb_actualizar',
    ]);
    const todo = JSON.stringify([await cola(v.id), aud, trazas]);
    expect(todo).not.toMatch(/Marta|600111222|secreta|28\//);
  });

  it('un 4xx queda fallido con el código y no bloquea a los demás', async () => {
    const v = await vet();
    const c = await cli();
    sim.fallar('POST', HttpResponse.json({ error: 'x' }, { status: 422 }));
    await encolar('veterinario', v.id);
    await encolar('clinica', c.id);
    expect(await svc().despachar()).toMatchObject({ failed: 1, sent: 1 });
    expect(await leer('veterinario', v.id)).toMatchObject({
      siwebEstado: 'fallido',
      siwebMotivo: 'RECHAZADO',
    });
    expect((await cola(v.id))[0]).toMatchObject({ status: 'failed', lastError: 'HTTP 422' });
  });

  it('un correo que no vale no impide el alta: se usa el técnico', async () => {
    const v = await vet({ email: 'no es un correo' });
    expect(await enviar('veterinario', v.id)).toMatchObject({ sent: 1 });
    expect(sim.escrituras('POST')[0]!.cuerpo!.email).toBe(correoTecnico('veterinario', v.numColegiado!));
  });

  it.each([
    ['5xx', HttpResponse.json({}, { status: 500 })],
    ['corte de red', 'red' as const],
    ['respuesta sin identificador', HttpResponse.json({ success: true, data: {} })],
  ])('alta dudosa (%s): por comprobar y no se repite', async (_n, fallo) => {
    const v = await vet();
    sim.fallar('POST', fallo);
    expect(await enviar('veterinario', v.id)).toMatchObject({ needs_reconciliation: 1 });
    expect(await leer('veterinario', v.id)).toMatchObject({
      siwebEstado: 'por_comprobar',
      siwebMotivo: 'RESPUESTA_DUDOSA',
    });
    // Una ficha por comprobar no envía nada nuevo, aunque se vuelva a encolar.
    await enviar('veterinario', v.id);
    expect(sim.escrituras('POST')).toHaveLength(1);
  });

  it('si falla el segundo paso, al reintentar se completa el mismo contacto', async () => {
    const v = await vet();
    sim.fallar('PUT', HttpResponse.json({}, { status: 503 }));
    expect(await enviar('veterinario', v.id)).toMatchObject({ needs_reconciliation: 1 });
    const f = await leer('veterinario', v.id);
    expect(f.siwebContactId).not.toBeNull();
    await h.db.update(veterinario).set({ siwebEstado: 'pendiente', siwebMotivo: null });
    expect(await enviar('veterinario', v.id)).toMatchObject({ sent: 1 });
    expect(sim.contactos.size).toBe(1);
    expect(sim.contactos.get(f.siwebContactId!)).toMatchObject({ tipo_relacion: 'Proveedor' });
    expect((await leer('veterinario', v.id)).siwebNotasAt).not.toBeNull();
  });

  it('si falla la lectura previa, no escribe y lo repite a los 30 minutos', async () => {
    const v = await vet();
    for (let i = 0; i < 3; i++) sim.fallar('GET', HttpResponse.json({}, { status: 503 }));
    expect(await enviar('veterinario', v.id)).toMatchObject({ aplazados: 1, sent: 0 });
    expect(sim.escrituras()).toEqual([]);
    expect((await cola(v.id))[0]).toMatchObject({
      status: 'pending',
      nextAttemptAt: new Date('2026-12-22T10:30:00Z'),
    });
    expect(await svc().despachar()).toMatchObject({ sent: 0 });
    ahora = new Date('2026-12-22T10:31:00Z');
    expect(await svc().despachar()).toMatchObject({ sent: 1 });
  });

  it('dos envíos de la misma ficha a la vez hacen una sola alta', async () => {
    const v = await vet();
    await encolar('veterinario', v.id);
    await h.db.insert(outbox).values({
      operation: 'siweb_sincronizar_contacto',
      payload: { entidad: 'veterinario', id: v.id, sobrescribir: [], escribir_notas: false, crear: false },
      idempotencyKey: `MMX-CTO-VET-${v.id}-99`,
      entidad: 'veterinario',
      entidadId: v.id,
    });
    await Promise.all([svc().despachar(), svc().despachar()]);
    await svc().despachar();
    expect(sim.escrituras('POST')).toHaveLength(1);
    expect((await cola(v.id)).map((x) => x.status)).toEqual(['sent', 'sent']);
  });

  it('un envío cortado pasa a por comprobar', async () => {
    const v = await vet();
    await encolar('veterinario', v.id);
    await h.db.update(outbox).set({ lockedAt: new Date('2026-12-22T09:49:00Z') });
    expect(await svc().despachar()).toMatchObject({ needs_reconciliation: 1 });
    expect((await cola(v.id))[0]).toMatchObject({ status: 'needs_reconciliation', lockedAt: null });
    expect((await leer('veterinario', v.id)).siwebEstado).toBe('por_comprobar');
    expect(sim.peticiones).toEqual([]);
  });
});

describe('Contactos que ya existen', () => {
  const notasDe = (numColegiado: string, colegio = 'Madrid') =>
    escribirNotas('', { version: 1, tipo: 'veterinario', numColegiado, colegio, clinicas: [] });

  it.each([
    ['teléfono', { telefono_principal: '+34 600 111 222' }],
    ['correo', { email_general: 'MARTA@example.org' }],
  ])('nombre igual y mismo %s: se relaciona, se completan huecos y no se cambia su tipo', async (_n, x) => {
    const v = await vet({ telefono: '600111222', email: 'marta@example.org' });
    const s = sim.anadir({ nombre_empresa: 'Dra. Marta Alvarez Prueba', tipo_relacion: 'Cliente', ...x });
    expect(await enviar('veterinario', v.id)).toMatchObject({ sent: 1 });
    expect(await leer('veterinario', v.id)).toMatchObject({
      siwebContactId: s.id,
      siwebCreadoPorApp: false,
      siwebEstado: 'registrado',
      siwebMotivo: 'YA_ES_CLIENTE',
    });
    expect(sim.escrituras('POST')).toEqual([]);
    expect(sim.escrituras('PUT')).toHaveLength(1);
    expect(sim.escrituras('PUT')[0]!.cuerpo).not.toHaveProperty('tipo');
    expect(sim.contactos.get(s.id)).toMatchObject({ tipo_relacion: 'Cliente', ...x });
  });

  it('el número y el colegio de las notas también lo prueban', async () => {
    const v = await vet({ numColegiado: '28/777' });
    const s = sim.anadir({ nombre_empresa: v.nombre, notas: notasDe('28/777') });
    await enviar('veterinario', v.id);
    expect((await leer('veterinario', v.id)).siwebContactId).toBe(s.id);
  });

  it('la clínica se reconoce por el teléfono de su veterinario, y no se guarda como suyo', async () => {
    const v = await vet({ telefono: '600111222' });
    const c = await cli();
    await relacionar(v.id, c.id);
    const s = sim.anadir({ nombre_empresa: c.nombre, telefono_principal: '600111222', direccion: null });
    await enviar('clinica', c.id);
    expect((await leer('clinica', c.id)).siwebContactId).toBe(s.id);
    expect(sim.contactos.get(s.id)!.direccion).toBe(c.direccion);
  });

  it.each<[string, () => void, string]>([
    ['solo el nombre', () => void sim.anadir({ nombre_empresa: 'Marta Álvarez Prueba' }), 'SOLO_NOMBRE'],
    [
      'varios',
      () => {
        for (let i = 0; i < 2; i++)
          sim.anadir({ nombre_empresa: 'Marta Álvarez Prueba', telefono_principal: '600111222' });
      },
      'VARIAS_COINCIDENCIAS',
    ],
    [
      'búsqueda incompleta',
      () => {
        for (let i = 0; i < 11; i++) sim.anadir({ nombre_empresa: `Marta Álvarez Prueba ${i}` });
      },
      'VARIAS_COINCIDENCIAS',
    ],
  ])('%s: dudoso y sin escribir', async (_n, preparar, motivo) => {
    const v = await vet({ telefono: '600111222' });
    preparar();
    expect(await enviar('veterinario', v.id)).toMatchObject({ por_revisar: 1, sent: 0 });
    expect(await leer('veterinario', v.id)).toMatchObject({ siwebEstado: 'dudoso', siwebMotivo: motivo });
    expect(sim.escrituras()).toEqual([]);
    expect((await cola(v.id))[0]!.status).toBe('superseded');
  });

  it('otro colegiado u otro CIF con el mismo nombre no es una coincidencia: se crea', async () => {
    const v = await vet({ numColegiado: '28/888' });
    sim.anadir({ nombre_empresa: v.nombre, notas: notasDe('08/1', 'Barcelona') });
    const c = await cli({ cif: 'B00000001' });
    sim.anadir({ nombre_empresa: c.nombre, cif: 'B00000002', direccion: c.direccion });
    await encolar('veterinario', v.id);
    await encolar('clinica', c.id);
    expect(await svc().despachar()).toMatchObject({ sent: 2 });
    expect(sim.escrituras('POST')).toHaveLength(2);
  });

  it('un contacto que ya es de otra ficha queda en duda', async () => {
    const s = sim.anadir({ nombre_empresa: 'Marta Álvarez Prueba', telefono_principal: '600111222' });
    await vet({ siwebContactId: s.id, siwebEstado: 'registrado' });
    const v = await vet({ telefono: '600111222' });
    await enviar('veterinario', v.id);
    expect((await leer('veterinario', v.id)).siwebMotivo).toBe('CONTACTO_DE_OTRO');
  });

  it('solo se envían huecos; un valor distinto abre una diferencia, salvo que alguien lo haya decidido', async () => {
    const s = sim.anadir({
      nombre_empresa: 'Clínica Álamo',
      direccion: 'Calle Uno 1',
      telefono_principal: '910000000',
      ciudad: '',
    });
    const c = await cli({ telefono: '911111111', ciudad: 'Madrid' });
    await enviar('clinica', c.id);
    expect(sim.escrituras('PUT')[0]!.cuerpo).toEqual({ ciudad: 'Madrid', notas: expect.any(String) });
    expect(await diferencias(c.id)).toMatchObject([
      { campo: 'telefono', valorConocido: '911111111', valorNuevo: '910000000', origen: 'siweb' },
    ]);
    expect((await leer('clinica', c.id)).siwebCopia).toMatchObject({ ciudad: 'Madrid' });
    // Sin cambios no hay PUT ni otra diferencia.
    await enviar('clinica', c.id);
    expect(sim.escrituras('PUT')).toHaveLength(1);
    expect(await diferencias(c.id)).toHaveLength(1);
    await enviar('clinica', c.id, { sobrescribir: ['telefono'] });
    expect(sim.escrituras('PUT')[1]!.cuerpo).toEqual({ telefono: '911111111' });
    expect(sim.contactos.get(s.id)!.telefono_principal).toBe('911111111');
  });

  it('completa los huecos de la app y sustituye el correo técnico por el real', async () => {
    const v = await vet();
    await enviar('veterinario', v.id);
    const id = (await leer('veterinario', v.id)).siwebContactId!;
    sim.contactos.get(id)!.telefono_principal = '600999888';
    await h.db.update(veterinario).set({ email: 'real@example.org' });
    await enviar('veterinario', v.id);
    expect((await leer('veterinario', v.id)).telefono).toBe('600999888');
    expect(sim.contactos.get(id)!.email_general).toBe('real@example.org');
    expect(await diferencias(v.id)).toEqual([]);
  });

  it.each([
    ['ya no existe', () => sim.contactos.clear(), 'YA_NO_EXISTE'],
    [
      'está archivado',
      () => sim.contactos.forEach((c) => (c.archived_at = '2026-12-01T00:00:00Z')),
      'INACTIVO',
    ],
  ])('si el contacto %s, no se recrea', async (_n, quitar, motivo) => {
    const v = await vet();
    await enviar('veterinario', v.id);
    quitar();
    sim.peticiones.length = 0;
    await enviar('veterinario', v.id);
    expect(await leer('veterinario', v.id)).toMatchObject({
      siwebEstado: 'no_disponible',
      siwebMotivo: motivo,
    });
    expect(sim.escrituras()).toEqual([]);
  });
});

describe('Notas (R4)', () => {
  it('se conserva el texto ajeno y solo se sustituye el bloque propio', async () => {
    const ajeno = 'Llamar por la mañana.\n<b>&</b> «ojo»  ';
    const s = sim.anadir({ nombre_empresa: 'Clínica Álamo', direccion: 'Calle Uno, 1', notas: ajeno });
    const c = await cli();
    await enviar('clinica', c.id);
    expect((sim.contactos.get(s.id)!.notas as string).startsWith(ajeno)).toBe(true);
    const v = await vet();
    await relacionar(v.id, c.id);
    sim.contactos.get(s.id)!.notas = `${sim.contactos.get(s.id)!.notas as string}\nAñadido después`;
    await enviar('clinica', c.id);
    const l = leerNotas(sim.contactos.get(s.id)!.notas as string);
    expect(l.antes.startsWith(ajeno)).toBe(true);
    expect(l.despues).toBe('\nAñadido después');
    expect(l.bloque?.veterinarios).toMatchObject([{ nombre: v.nombre }]);
  });

  it('no legibles: se escriben al dar de alta, después solo con confirmación, y nunca en uno ajeno', async () => {
    sim.ocultos = ['notas'];
    const v = await vet();
    await enviar('veterinario', v.id);
    const id = (await leer('veterinario', v.id)).siwebContactId!;
    expect(leerNotas(sim.contactos.get(id)!.notas as string).bloque).not.toBeNull();

    const c = await cli({ siwebContactId: 9 });
    await relacionar(v.id, c.id);
    await enviar('veterinario', v.id);
    expect(sim.escrituras('PUT')).toHaveLength(1);
    expect((await leer('veterinario', v.id)).siwebNotasPendientes).toBe(true);
    await enviar('veterinario', v.id, { escribir_notas: true });
    expect(leerNotas(sim.contactos.get(id)!.notas as string).bloque?.clinicas).toEqual([
      { id: 9, nombre: c.nombre },
    ]);
    expect((await leer('veterinario', v.id)).siwebNotasPendientes).toBe(false);

    const s = sim.anadir({ nombre_empresa: 'Clínica Boj', direccion: 'Calle Dos, 2', notas: 'Ajenas' });
    const b = await cli({ nombre: 'Clínica Boj', direccion: 'Calle Dos, 2' });
    await enviar('clinica', b.id, { escribir_notas: true });
    expect(sim.contactos.get(s.id)!.notas).toBe('Ajenas');
    expect((await leer('clinica', b.id)).siwebNotasPendientes).toBe(false);
  });

  it('un bloque dañado no se toca y se avisa', async () => {
    const s = sim.anadir({
      nombre_empresa: 'Clínica Álamo',
      direccion: 'Calle Uno, 1',
      notas: '---PRESVET---\n{mal\n---FIN PRESVET---',
    });
    const c = await cli();
    await enviar('clinica', c.id);
    expect(sim.contactos.get(s.id)!.notas).toContain('{mal');
    expect(await leer('clinica', c.id)).toMatchObject({
      siwebEstado: 'registrado',
      siwebMotivo: 'NOTAS_DANADAS',
      siwebNotasPendientes: true,
    });
  });

  it('una clínica distinta escrita en las notas abre una diferencia y no se borra', async () => {
    const v = await vet();
    const a = await cli();
    await relacionar(v.id, a.id);
    await enviar('veterinario', v.id);
    const s = sim.contactos.get((await leer('veterinario', v.id)).siwebContactId!)!;
    s.notas = escribirNotas(s.notas as string, {
      version: 1,
      tipo: 'veterinario',
      numColegiado: v.numColegiado,
      colegio: v.colegio,
      clinicas: [{ id: null, nombre: 'Clínica Nueva' }],
    });
    await enviar('veterinario', v.id);
    expect(await diferencias(v.id)).toMatchObject([
      { campo: 'clinica', valorConocido: a.nombre, valorNuevo: 'Clínica Nueva', origen: 'siweb' },
    ]);
    expect(leerNotas(s.notas as string).bloque?.clinicas).toMatchObject([{ nombre: 'Clínica Nueva' }]);
  });

  it('un veterinario y su clínica pueden compartir contacto, con un solo bloque', async () => {
    const s = sim.anadir({ nombre_empresa: 'Clínica Álamo', direccion: 'Calle Uno, 1' });
    const v = await vet({ siwebContactId: s.id, siwebEstado: 'registrado' });
    const c = await cli({ siwebContactId: s.id, siwebEstado: 'registrado' });
    await relacionar(v.id, c.id);
    await enviar('veterinario', v.id);
    const bloque = leerNotas(sim.contactos.get(s.id)!.notas as string).bloque;
    expect(bloque).toMatchObject({ tipo: 'veterinario_y_clinica', numColegiado: v.numColegiado });
    sim.peticiones.length = 0;
    await enviar('clinica', c.id);
    expect(sim.escrituras()).toEqual([]);
    expect(await diferencias(v.id)).toEqual([]);
  });
});

describe('Prueba de contactos (R5)', () => {
  it('crea uno solo, lo reutiliza y comprueba tipo, notas y campos legibles', async () => {
    const a = await probarContactos(client, ahora);
    expect(a).toMatchObject({
      ok: true,
      creado: true,
      notasOk: true,
      tipoRelacion: 'Proveedor',
      tiposRelacion: ['Cliente'],
    });
    const b = await probarContactos(client, ahora);
    expect(b).toMatchObject({ ok: true, creado: false, contactId: a.contactId });
    expect(sim.contactos.size).toBe(1);
    sim.ocultos = ['notas'];
    const c = await probarContactos(client, ahora);
    expect(c).toMatchObject({ ok: true, notasOk: false });
    expect(c.legibles).not.toContain('notas');
  });
});
