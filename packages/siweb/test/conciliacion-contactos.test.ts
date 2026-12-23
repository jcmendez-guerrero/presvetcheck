import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { eq } from 'drizzle-orm';
import {
  auditEvent,
  clinica,
  contactoConciliacion,
  contactoDiferencia,
  outbox,
  veterinario,
  veterinarioClinica,
  type DbHandle,
} from '@mmx/db';
import { createTestDb } from '@mmx/db/testing';
import { claveClinica, claveVeterinario } from '@mmx/domain';
import { escribirNotas } from '@mmx/shared';
import { SiwebClient } from '../src/client';
import { ContactosService } from '../src/contactos';
import { SimuladorContactos } from '../src/testing';

/** Conciliación semanal de contactos (specs/027, US5). */
const BASE = 'https://siweb.test/api/public/';
const sim = new SimuladorContactos();
const server = setupServer();
const cliente = (o: object = {}) =>
  new SiwebClient({
    baseUrl: BASE,
    token: 'tok-test',
    rps: 1000,
    sleep: async () => {},
    random: () => 0,
    baseDelayMs: 1,
    ...o,
  });
let h: DbHandle;
const AHORA = new Date('2026-12-21T05:30:00Z');
const svc = (activo = true, client = cliente()) =>
  new ContactosService(h.db, client, { activo, pruebaSuperada: async () => true }, { now: () => AHORA });
const conciliar = async (s = svc()) => s.conciliar(await s.iniciarConciliacion('semanal', 'job'));
const ejecuciones = () => h.db.select().from(contactoConciliacion).orderBy(contactoConciliacion.id);

beforeAll(async () => {
  server.listen({ onUnhandledRequest: 'error' });
  h = await createTestDb();
}, 60_000);
beforeEach(async () => {
  sim.vaciar();
  server.use(
    http.all(`${BASE}contacts`, ({ request }) => sim.responder(request)),
    http.all(`${BASE}contacts/:id`, ({ request }) => sim.responder(request)),
  );
  for (const t of [contactoDiferencia, contactoConciliacion, outbox, veterinario, clinica])
    await h.db.delete(t);
});
afterEach(() => server.resetHandlers());
afterAll(async () => {
  server.close();
  await h.close();
});

/** Veterinario registrado y su contacto, ya de acuerdo (también las notas). */
let n = 0;
async function registrado(app: Partial<typeof veterinario.$inferInsert> = {}, siweb: object = {}) {
  const num = `28/${++n}`;
  const s = sim.anadir({
    nombre_empresa: `Vet ${n}`,
    telefono_principal: '600111222',
    email_general: 'v@example.org',
    notas: escribirNotas('', {
      version: 1,
      tipo: 'veterinario',
      numColegiado: num,
      colegio: 'Madrid',
      clinicas: [],
    }),
    ...siweb,
  });
  const [v] = await h.db
    .insert(veterinario)
    .values({
      nombre: `Vet ${n}`,
      numColegiado: num,
      colegio: 'Madrid',
      clave: claveVeterinario(num, 'Madrid'),
      telefono: '600111222',
      email: 'v@example.org',
      siwebContactId: s.id,
      siwebEstado: 'registrado',
      ...app,
    })
    .returning();
  return { v: v!, s };
}
const leer = async (id: string) => (await h.db.select().from(veterinario).where(eq(veterinario.id, id)))[0]!;

describe('Conciliación de contactos', () => {
  it('sin cambios no abre nada; con un teléfono distinto abre una diferencia, y repetir no la duplica', async () => {
    const { v, s } = await registrado();
    expect(await conciliar()).toEqual({
      revisados: 1,
      completados: 0,
      diferencias: 0,
      noDisponibles: 0,
      noComparados: 0,
      noComparables: [],
    });
    s.telefono_principal = '699999999';
    await conciliar();
    await conciliar();
    const difs = await h.db.select().from(contactoDiferencia);
    expect(difs).toMatchObject([
      { entidadId: v.id, campo: 'telefono', valorConocido: '600111222', valorNuevo: '699999999' },
    ]);
    // Descartada por una receta: no vuelve a proponerse, y tampoco autoriza a cambiar Siweb360.
    await h.db
      .update(contactoDiferencia)
      .set({ estado: 'descartada', decision: 'mantener', origen: 'receta' });
    const sv = svc();
    expect((await conciliar(sv)).diferencias).toBe(0);
    await sv.despachar();
    expect(sim.escrituras()).toEqual([]);
    // Si una persona mantiene el suyo frente al de Siweb360 (aunque el envío estuviera apagado), se corrige allí.
    await h.db.update(contactoDiferencia).set({ origen: 'siweb' });
    expect((await conciliar(sv)).diferencias).toBe(0);
    await sv.despachar();
    expect(sim.escrituras('PUT').map((p) => p.cuerpo)).toEqual([{ telefono: '600111222' }]);
    expect((await ejecuciones()).every((e) => e.estado === 'completa')).toBe(true);
  });

  it('completa los huecos en los dos sentidos, con auditoría sin valores', async () => {
    const { v, s } = await registrado({ telefono: null }, { email_general: null });
    const sv = svc();
    expect(await conciliar(sv)).toMatchObject({ completados: 1, diferencias: 0 });
    expect((await leer(v.id)).telefono).toBe('600111222');
    // La conciliación no escribe: encola.
    expect(sim.escrituras()).toEqual([]);
    await sv.despachar();
    expect(s.email_general).toBe('v@example.org');
    const aud = await h.db.select().from(auditEvent).where(eq(auditEvent.entidadId, v.id));
    expect(aud[0]).toMatchObject({
      accion: 'contacto_conciliar',
      despues: { camposApp: ['telefono'], camposSiweb: ['email'] },
    });
    expect(JSON.stringify(aud)).not.toMatch(/600111222|example\.org/);
  });

  it('apagado compara y abre diferencias, pero no encola ni escribe', async () => {
    await registrado({}, { email_general: '', telefono_principal: '699999999' });
    await conciliar(svc(false));
    expect(await h.db.select().from(contactoDiferencia)).toHaveLength(1);
    expect(await h.db.select().from(outbox)).toEqual([]);
    expect(sim.escrituras()).toEqual([]);
  });

  it('un campo que Siweb360 no devuelve consta como no comparable', async () => {
    await registrado();
    sim.ocultos = ['notas', 'telefono_principal'];
    expect(await conciliar()).toMatchObject({ diferencias: 0, noComparables: ['notas', 'telefono'] });
    expect(await h.db.select().from(outbox)).toEqual([]);
  });

  it('un contacto eliminado o archivado se avisa una vez y no se recrea', async () => {
    const a = await registrado();
    const b = await registrado({}, { archived_at: '2026-12-01T00:00:00Z' });
    sim.contactos.delete(a.s.id);
    expect(await conciliar()).toMatchObject({ revisados: 2, noDisponibles: 2 });
    expect(await leer(a.v.id)).toMatchObject({ siwebEstado: 'no_disponible', siwebMotivo: 'YA_NO_EXISTE' });
    expect(await leer(b.v.id)).toMatchObject({ siwebEstado: 'no_disponible', siwebMotivo: 'INACTIVO' });
    expect(await conciliar()).toMatchObject({ revisados: 0, noDisponibles: 0 });
    expect(sim.escrituras()).toEqual([]);
  });

  it('un fallo de red deja la ejecución incompleta, no «eliminado»', async () => {
    const { v } = await registrado();
    for (let i = 0; i < 3; i++) sim.fallar('GET', HttpResponse.json({}, { status: 503 }));
    expect(await conciliar()).toMatchObject({ revisados: 0, noComparados: 1 });
    expect((await leer(v.id)).siwebEstado).toBe('registrado');
    expect((await ejecuciones())[0]!.estado).toBe('incompleta');
  });

  it('una clínica distinta en las notas abre una diferencia; una anterior no', async () => {
    const { v, s } = await registrado();
    const [a, b] = await h.db
      .insert(clinica)
      .values(
        ['Clínica Álamo', 'Clínica Boj'].map((nombre) => ({ nombre, nombreClave: claveClinica(nombre)! })),
      )
      .returning();
    const rel = { veterinarioId: v.id, desde: '2026-01-01', origen: 'receta' as const, creadaPor: 'x' };
    await h.db.insert(veterinarioClinica).values([
      { ...rel, clinicaId: a!.id, hasta: '2026-06-01' },
      { ...rel, clinicaId: b!.id },
    ]);
    const con = (nombre: string) =>
      escribirNotas(s.notas as string, {
        version: 1,
        tipo: 'veterinario',
        numColegiado: v.numColegiado,
        colegio: 'Madrid',
        clinicas: [{ id: null, nombre }],
      });
    s.notas = con('Clínica Álamo');
    expect(await conciliar()).toMatchObject({ diferencias: 0 });
    s.notas = con('Clínica Nueva');
    expect(await conciliar()).toMatchObject({ diferencias: 1 });
    expect(await h.db.select().from(contactoDiferencia)).toMatchObject([
      { campo: 'clinica', valorNuevo: 'Clínica Nueva', valorConocido: 'Clínica Boj', origen: 'siweb' },
    ]);
  });

  it('solo una a la vez; pasada una hora se da por cortada', async () => {
    const id = await svc().iniciarConciliacion('manual', 'dev-admin');
    await expect(svc().iniciarConciliacion('semanal', 'job')).rejects.toMatchObject({ code: 'CONFLICTO' });
    await h.db
      .update(contactoConciliacion)
      .set({ inicio: new Date(AHORA.getTime() - 61 * 60_000) })
      .where(eq(contactoConciliacion.id, id));
    await svc().iniciarConciliacion('semanal', 'job');
    expect((await ejecuciones()).map((e) => e.estado).sort()).toEqual(['en_curso', 'incompleta']);
  });

  it('lee como mucho 5 contactos por segundo', async () => {
    for (let i = 0; i < 11; i++) await registrado();
    let reloj = 0;
    const instantes: number[] = [];
    server.use(
      http.get(`${BASE}contacts/:id`, ({ request }) => {
        instantes.push(reloj);
        return sim.responder(request);
      }),
    );
    // Sin `rps`: el límite por defecto del cliente.
    const client = new SiwebClient({
      baseUrl: BASE,
      token: 'x',
      now: () => reloj,
      sleep: async (ms: number) => {
        reloj += ms;
      },
    });
    await conciliar(svc(true, client));
    expect(instantes).toHaveLength(11);
    for (let i = 5; i < instantes.length; i++)
      expect(instantes[i]! - instantes[i - 5]!).toBeGreaterThanOrEqual(1000 - 1);
  });
});
