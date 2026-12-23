import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  auditEvent,
  clinica,
  contactoDiferencia,
  distribuidor,
  outbox,
  veterinario,
  veterinarioClinica,
} from '@mmx/db';
import { leerNotas, type PendientesContactos, type RecetaConfirmadaInput } from '@mmx/shared';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';
import { conectarSiweb } from './siweb-contactos';

/** Alta automática y coincidencias en Siweb360 desde la app (specs/027, US2 y US3). */
let E: Entorno;
let S: ReturnType<typeof conectarSiweb>;
let n = 0;
type Vet = NonNullable<RecetaConfirmadaInput['veterinario']>;

beforeAll(async () => {
  E = await entorno();
  S = conectarSiweb(E.deps);
});
beforeEach(async () => {
  await S.esperar();
  S.sim.vaciar();
  S.activar(true);
});
afterAll(() => S.server.close());

const caso = (cambios: Partial<Vet> = {}): Vet => {
  const k = ++n;
  return {
    nombre: `Marta Siweb ${k}`,
    telefono: `6${String(10_000_000 + k)}`,
    email: `marta${k}@example.com`,
    numColegiado: `72/${1000 + k}`,
    colegio: 'Madrid',
    clinica: `Clínica Siweb ${k}`,
    direccion: `Calle Siweb, ${k}`,
    ...cambios,
  };
};
const receta = async (v: Vet) => {
  const id = await crearReceta(E.app);
  const r = await confirmar(E.app, id, (x) => ({
    ...recetaCorrecta()(x),
    fechaEmision: '2026-10-10',
    veterinario: v,
  }));
  await S.esperar();
  return r;
};
const fichaV = async (v: Vet) =>
  (await E.deps.db.select().from(veterinario).where(eq(veterinario.numColegiado, v.numColegiado!)))[0]!;
const fichaC = async (nombre: string) =>
  (await E.deps.db.select().from(clinica).where(eq(clinica.nombre, nombre)))[0]!;
const pendientes = async () =>
  (await api(E.app, 'dev-empleado', 'GET', '/api/contactos/pendientes')).json as PendientesContactos;
type U = 'dev-veterinaria' | 'dev-admin' | 'dev-empleado';
const resolver = async (e: string, id: string, body: object, u: U = 'dev-veterinaria') => {
  const r = await api(E.app, u, 'POST', `/api/contactos/${e}/${id}/resolver`, body);
  await S.esperar();
  return r;
};

describe('Alta automática', () => {
  it('veterinario y clínica nuevos dan dos proveedores; otra receta igual no escribe nada', async () => {
    const v = caso();
    await receta(v);
    expect([...S.sim.contactos.values()].map((c) => [c.nombre_empresa, c.tipo_relacion]).sort()).toEqual([
      [v.clinica, 'Proveedor'],
      [v.nombre, 'Proveedor'],
    ]);
    const cv = S.sim.contactos.get((await fichaV(v)).siwebContactId!)!;
    expect(leerNotas(cv.notas as string).bloque?.clinicas).toMatchObject([{ nombre: v.clinica }]);
    S.sim.peticiones.length = 0;
    await receta(v);
    expect(S.sim.peticiones).toEqual([]);
  });

  it('no envía a Siweb360 ningún dato del titular, del animal ni del medicamento', async () => {
    await receta(caso());
    const enviado = JSON.stringify(S.sim.escrituras());
    expect(enviado).not.toMatch(/titular|animal|CLAVUBAY|570016|receta/i);
  });

  it('dos recetas a la vez con la misma clínica nueva crean una sola clínica y un solo proveedor', async () => {
    const a = caso();
    const b = caso({ clinica: a.clinica!, direccion: a.direccion! });
    await Promise.all([receta(a), receta(b)]);
    const filas = await E.deps.db.select().from(clinica).where(eq(clinica.nombre, a.clinica!));
    expect(filas).toHaveLength(1);
    expect([...S.sim.contactos.values()].filter((c) => c.nombre_empresa === a.clinica)).toHaveLength(1);
  });

  it('sin colegio no se envía el veterinario: queda incompleto y al completarlo se da de alta', async () => {
    const v = caso({ colegio: null });
    await receta(v);
    const f = await fichaV(v);
    expect((await pendientes()).porRevisar).toContainEqual(
      expect.objectContaining({ id: f.id, estado: 'incompleto', motivo: 'FALTA_COLEGIO' }),
    );
    expect([...S.sim.contactos.values()].map((c) => c.nombre_empresa)).toEqual([v.clinica]);
    const r = await api(E.app, 'dev-veterinaria', 'PUT', `/api/contactos/veterinario/${f.id}`, {
      colegio: 'Madrid',
    });
    expect(r.status).toBe(200);
    await S.esperar();
    expect((await fichaV(v)).siwebEstado).toBe('registrado');
  });

  it('una clínica por confirmar no se envía hasta aceptarla', async () => {
    const v = caso();
    await receta(v);
    const otra = caso();
    expect((await receta({ ...v, clinica: otra.clinica!, direccion: otra.direccion! })).avisos).toEqual([
      'CLINICA_DISTINTA',
    ]);
    const enviadas = () => [...S.sim.contactos.values()].map((c) => c.nombre_empresa);
    expect(enviadas()).not.toContain(otra.clinica);
    const d = (await pendientes()).diferencias.find((x) => x.valorNuevo === otra.clinica)!;
    await api(E.app, 'dev-veterinaria', 'POST', `/api/contactos/diferencias/${d.id}/resolver`, {
      decision: 'ha_cambiado',
    });
    await S.esperar();
    expect(enviadas()).toContain(otra.clinica);
    const cv = S.sim.contactos.get((await fichaV(v)).siwebContactId!)!;
    expect(leerNotas(cv.notas as string).bloque?.clinicas).toEqual([
      { id: (await fichaC(otra.clinica!)).siwebContactId, nombre: otra.clinica },
    ]);
    // La anterior deja de mencionarlo.
    const ca = S.sim.contactos.get((await fichaC(v.clinica!)).siwebContactId!)!;
    expect(leerNotas(ca.notas as string).bloque?.veterinarios).toEqual([]);
  });

  it('apagado no encola, pero sí detecta el cambio de clínica', async () => {
    S.activar(false);
    const v = caso();
    await receta(v);
    const f = await fichaV(v);
    expect(await E.deps.db.select().from(outbox).where(eq(outbox.entidadId, f.id))).toEqual([]);
    expect(S.sim.peticiones).toEqual([]);
    expect((await receta({ ...v, clinica: caso().clinica! })).avisos).toEqual(['CLINICA_DISTINTA']);
  });

  it('con Siweb360 caído la receta se confirma igual y el alta queda en espera', async () => {
    for (let i = 0; i < 12; i++) S.sim.fallar('GET', 'red');
    const v = caso();
    expect(await receta(v)).toMatchObject({ avisos: [] });
    const f = await fichaV(v);
    expect((await pendientes()).porRevisar).toContainEqual(
      expect.objectContaining({ id: f.id, estado: 'pendiente' }),
    );
    // Lo que solo espera su envío no cuenta como tarea.
    const t = await api(E.app, 'dev-empleado', 'GET', '/api/pendientes');
    const contables = (await pendientes()).porRevisar.filter((x) => x.estado !== 'pendiente').length;
    expect(t.json.contactos).toBe(contables + (await pendientes()).diferencias.length);
  });
});

describe('Distribuidores (R12)', () => {
  it('no propone lo creado por la app, salvo que esté vinculado; lo preexistente sí', async () => {
    S.sim.anadir({ nombre_empresa: 'Distribuidora Real' });
    const v = caso();
    await receta(v);
    const nombres = async () =>
      (
        (await api(E.app, 'dev-empleado', 'GET', '/api/recepciones/proveedores')).json.proveedores as {
          nombre: string;
        }[]
      ).map((p) => p.nombre);
    const lista = await nombres();
    expect(lista).toContain('Distribuidora Real');
    expect(lista).not.toContain(v.nombre);
    expect(lista).not.toContain(v.clinica);
    await E.deps.db.insert(distribuidor).values({
      nombre: 'Vinculado',
      siwebContactId: (await fichaC(v.clinica!)).siwebContactId,
    } as typeof distribuidor.$inferInsert);
    expect(await nombres()).toContain(v.clinica);
  });
});

describe('Coincidencias por decidir', () => {
  /** Veterinario cuyo nombre ya existe en Siweb360, sin más datos: dudoso. */
  const dudoso = async () => {
    const v = caso({ clinica: null, direccion: null });
    const s = S.sim.anadir({ nombre_empresa: v.nombre, ciudad: 'Toledo', email_general: 'x@example.org' });
    await receta(v);
    const f = await fichaV(v);
    expect(f).toMatchObject({ siwebEstado: 'dudoso', siwebMotivo: 'SOLO_NOMBRE' });
    return { v, s, id: f.id };
  };

  it('muestra los candidatos con datos para distinguirlos y permite relacionar uno', async () => {
    const { v, s, id } = await dudoso();
    const c = await api(E.app, 'dev-veterinaria', 'GET', `/api/contactos/veterinario/${id}/candidatos`);
    expect(c.json.candidatos).toMatchObject([{ contactId: s.id, nombre: v.nombre, ciudad: 'Toledo' }]);
    expect((await resolver('veterinario', id, { accion: 'crear_nuevo' }, 'dev-empleado')).status).toBe(403);
    expect((await resolver('veterinario', id, { accion: 'relacionar', contactId: s.id })).status).toBe(200);
    expect(await fichaV(v)).toMatchObject({ siwebEstado: 'registrado', siwebContactId: s.id });
    expect(S.sim.contactos.get(s.id)!.telefono_principal).toBe(v.telefono);
    // Ya resuelto.
    const otra = await resolver('veterinario', id, { accion: 'relacionar', contactId: s.id });
    expect(otra.status).toBe(409);
    const [a] = await E.deps.db
      .select()
      .from(auditEvent)
      .where(and(eq(auditEvent.accion, 'contacto_resolver_relacionar'), eq(auditEvent.entidadId, id)));
    expect(a).toMatchObject({ actor: 'dev-veterinaria', despues: { contactId: s.id } });
  });

  it('«Crear nuevo» da de alta sin volver a buscar', async () => {
    const { v, s, id } = await dudoso();
    expect((await resolver('veterinario', id, { accion: 'crear_nuevo' })).status).toBe(200);
    const f = await fichaV(v);
    expect(f).toMatchObject({ siwebEstado: 'registrado', siwebCreadoPorApp: true });
    expect(f.siwebContactId).not.toBe(s.id);
  });

  it('un contacto de otro veterinario da 409, pero puede compartirse con una clínica', async () => {
    const a = caso();
    await receta(a);
    const suyo = (await fichaV(a)).siwebContactId!;
    const { id } = await dudoso();
    const r = await resolver('veterinario', id, { accion: 'relacionar', contactId: suyo });
    expect([r.status, r.json.error.code]).toEqual([409, 'CONTACTO_YA_RELACIONADO']);

    const c = await fichaC(a.clinica!);
    await E.deps.db
      .update(clinica)
      .set({ siwebContactId: null, siwebEstado: 'dudoso', siwebMotivo: 'SOLO_NOMBRE' })
      .where(eq(clinica.id, c.id));
    expect((await resolver('clinica', c.id, { accion: 'relacionar', contactId: suyo })).status).toBe(200);
    expect(leerNotas(S.sim.contactos.get(suyo)!.notas as string).bloque?.tipo).toBe('veterinario_y_clinica');
  });

  it('un alta sin respuesta se retoma: relacionar la nuestra la termina como proveedor', async () => {
    const v = caso({ clinica: null, direccion: null, email: null });
    // Siweb360 guarda el contacto, pero la respuesta se pierde.
    S.sim.fallar('POST', () => {
      const p = S.sim.escrituras('POST').at(-1)!;
      S.sim.aplicar('POST', null, p.cuerpo);
      return Response.json({}, { status: 504 });
    });
    await receta(v);
    const f = await fichaV(v);
    expect(f.siwebEstado).toBe('por_comprobar');
    expect(S.sim.contactos.size).toBe(1);
    const [s] = [...S.sim.contactos.values()];
    await resolver('veterinario', f.id, { accion: 'relacionar', contactId: s!.id });
    expect(S.sim.contactos.size).toBe(1);
    expect(s).toMatchObject({ tipo_relacion: 'Proveedor' });
    expect(await fichaV(v)).toMatchObject({ siwebEstado: 'registrado', siwebCreadoPorApp: true });
    expect(
      (await E.deps.db.select().from(outbox).where(eq(outbox.entidadId, f.id))).map((o) => o.status).sort(),
    ).toEqual(['resolved_manually', 'sent']);
  });

  it('«Reintentar» tras fallar el segundo paso completa el mismo contacto', async () => {
    const v = caso({ clinica: null, direccion: null });
    S.sim.fallar('PUT', Response.json({}, { status: 503 }));
    await receta(v);
    const f = await fichaV(v);
    expect(f.siwebEstado).toBe('por_comprobar');
    // Crear otro lo duplicaría.
    expect((await resolver('veterinario', f.id, { accion: 'crear_nuevo' })).status).toBe(409);
    expect((await resolver('veterinario', f.id, { accion: 'reintentar' })).status).toBe(200);
    expect(S.sim.contactos.size).toBe(1);
    expect((await fichaV(v)).siwebEstado).toBe('registrado');
  });

  it('«Mantener» se cumple aunque su envío falle y haya que reintentarlo', async () => {
    const v = caso({ clinica: null, direccion: null });
    await receta(v);
    const f = await fichaV(v);
    const contacto = S.sim.contactos.get(f.siwebContactId!)!;
    contacto.telefono_principal = '699999999';
    const { contactos } = E.deps.siweb!;
    await contactos!.conciliar(await contactos!.iniciarConciliacion('manual', 'prueba'));
    const d = (await pendientes()).diferencias.find((x) => x.entidadId === f.id)!;
    expect(d).toMatchObject({ campo: 'telefono', valorNuevo: '699999999', origen: 'siweb' });
    S.sim.fallar('PUT', Response.json({}, { status: 503 }));
    await api(E.app, 'dev-veterinaria', 'POST', `/api/contactos/diferencias/${d.id}/resolver`, {
      decision: 'mantener',
    });
    await S.esperar();
    expect((await fichaV(v)).siwebEstado).toBe('por_comprobar');
    expect(contacto.telefono_principal).toBe('699999999');
    expect((await resolver('veterinario', f.id, { accion: 'reintentar' })).status).toBe(200);
    expect(contacto.telefono_principal).toBe(v.telefono);
  });

  it('las notas no legibles se escriben solo si la persona declara haberlas revisado', async () => {
    const v = caso();
    await receta(v);
    S.sim.ocultos = ['notas'];
    const otra = caso();
    await receta({ ...v, clinica: otra.clinica!, direccion: otra.direccion! });
    const d = (await pendientes()).diferencias.find((x) => x.valorNuevo === otra.clinica)!;
    await api(E.app, 'dev-veterinaria', 'POST', `/api/contactos/diferencias/${d.id}/resolver`, {
      decision: 'trabaja_en_las_dos',
    });
    await S.esperar();
    const f = await fichaV(v);
    expect(f.siwebNotasPendientes).toBe(true);
    expect((await resolver('veterinario', f.id, { accion: 'escribir_notas' })).status).toBe(400);
    const r = await resolver('veterinario', f.id, { accion: 'escribir_notas', confirmar: true });
    expect(r.status).toBe(200);
    expect(leerNotas(S.sim.contactos.get(f.siwebContactId!)!.notas as string).bloque?.clinicas).toHaveLength(
      2,
    );
  });

  it('«Ya es cliente» lo quita administración con «Visto» y no vuelve a salir', async () => {
    const v = caso({ clinica: null, direccion: null });
    S.sim.anadir({ nombre_empresa: v.nombre, telefono_principal: v.telefono, tipo_relacion: 'Cliente' });
    await receta(v);
    const f = await fichaV(v);
    const sale = async () => (await pendientes()).porRevisar.some((x) => x.id === f.id);
    expect(await sale()).toBe(true);
    expect((await resolver('veterinario', f.id, { accion: 'visto' })).status).toBe(403);
    expect((await resolver('veterinario', f.id, { accion: 'visto' }, 'dev-admin')).status).toBe(200);
    expect(await sale()).toBe(false);
    await receta({ ...v, email: 'nuevo@example.com' });
    expect(await sale()).toBe(false);
  });

  it('con datos incompletos o el envío apagado no se puede decidir', async () => {
    const { id } = await dudoso();
    await E.deps.db.update(veterinario).set({ colegio: null }).where(eq(veterinario.id, id));
    const r = await resolver('veterinario', id, { accion: 'crear_nuevo' });
    expect([r.status, r.json.error.code]).toEqual([409, 'CONTACTO_INCOMPLETO']);
    S.activar(false);
    const s = await resolver('veterinario', id, { accion: 'crear_nuevo' });
    expect([s.status, s.json.error.code]).toEqual([409, 'SIWEB_CONTACTOS_DESACTIVADO']);
  });
});

describe('Clínica dudosa que la app ya conoce', () => {
  /** Dos veterinarios de la misma clínica; la receta del segundo no trae la dirección. */
  const dosFichas = async () => {
    const a = caso();
    const b = caso({ clinica: a.clinica, direccion: null });
    await receta(a);
    await receta(b);
    const filas = await E.deps.db.select().from(clinica).where(eq(clinica.nombre, a.clinica!));
    const conocida = filas.find((x) => x.direccion)!;
    const dudosa = filas.find((x) => !x.direccion)!;
    expect(dudosa).toMatchObject({ siwebEstado: 'dudoso', siwebMotivo: 'SOLO_NOMBRE' });
    return { a, b, conocida, dudosa };
  };
  const unir = (id: string, fichaId: string, u?: U) =>
    resolver('clinica', id, { accion: 'es_la_misma', fichaId }, u);
  const relaciones = async (v: Vet) =>
    E.deps.db
      .select()
      .from(veterinarioClinica)
      .where(eq(veterinarioClinica.veterinarioId, (await fichaV(v)).id));

  it('la lista dice qué falta y ofrece la conocida; al unirlas queda un solo proveedor con los dos', async () => {
    const { a, b, conocida, dudosa } = await dosFichas();
    expect((await pendientes()).porRevisar.find((x) => x.id === dudosa.id)).toMatchObject({
      falta: 'CLINICA_SIN_DATOS',
      mismas: [{ id: conocida.id, nombre: a.clinica, direccion: a.direccion }],
    });
    expect((await unir(dudosa.id, conocida.id, 'dev-empleado')).status).toBe(403);
    expect((await unir(dudosa.id, conocida.id)).status).toBe(200);

    expect(await E.deps.db.select().from(clinica).where(eq(clinica.nombre, a.clinica!))).toHaveLength(1);
    expect(await relaciones(b)).toMatchObject([{ clinicaId: conocida.id, hasta: null }]);
    expect([...S.sim.contactos.values()].filter((c) => c.nombre_empresa === a.clinica)).toHaveLength(1);
    const contactId = (await fichaC(a.clinica!)).siwebContactId!;
    const notas = (id: number) => leerNotas(S.sim.contactos.get(id)!.notas as string).bloque;
    expect(notas(contactId)?.veterinarios).toHaveLength(2);
    expect(notas((await fichaV(b)).siwebContactId!)?.clinicas).toMatchObject([{ id: contactId }]);
    const [e] = await E.deps.db
      .select()
      .from(auditEvent)
      .where(
        and(eq(auditEvent.accion, 'contacto_resolver_es_la_misma'), eq(auditEvent.entidadId, dudosa.id)),
      );
    expect(e).toMatchObject({ actor: 'dev-veterinaria', despues: { clinicaId: conocida.id } });
    expect((await unir(dudosa.id, conocida.id)).status).toBe(404);
  });

  it('con el envío apagado también se unen, sin duplicar la relación vigente ni perder datos', async () => {
    S.activar(false);
    const { b, conocida, dudosa } = await dosFichas();
    const vet = (await fichaV(b)).id;
    await E.deps.db.update(clinica).set({ telefono: '910000001' }).where(eq(clinica.id, dudosa.id));
    await E.deps.db.insert(veterinarioClinica).values({
      veterinarioId: vet,
      clinicaId: conocida.id,
      desde: '2026-11-01',
      origen: 'manual',
      creadaPor: 'dev-veterinaria',
    });
    const comun = { origen: 'receta' as const, valorConocido: null };
    await E.deps.db.insert(contactoDiferencia).values([
      // Sigue siendo distinta de la dirección conocida.
      {
        ...comun,
        entidad: 'clinica',
        entidadId: dudosa.id,
        campo: 'direccion',
        valorNuevo: 'Otra, 9',
        valorClave: 'otra 9',
      },
      // Ya coincide con la conocida: no hay nada que decidir.
      {
        ...comun,
        entidad: 'clinica',
        entidadId: dudosa.id,
        campo: 'direccion',
        valorNuevo: conocida.direccion!,
        valorClave: 'la conocida',
      },
      {
        ...comun,
        entidad: 'veterinario',
        entidadId: vet,
        campo: 'clinica',
        valorNuevo: 'Otra',
        valorClave: 'otra',
        clinicaId: dudosa.id,
      },
    ]);
    expect((await unir(dudosa.id, conocida.id)).status).toBe(200);
    expect(await relaciones(b)).toMatchObject([{ clinicaId: conocida.id, desde: '2026-10-10', hasta: null }]);
    expect(await fichaC(conocida.nombre)).toMatchObject({
      id: conocida.id,
      telefono: '910000001',
      direccion: conocida.direccion,
    });
    const difs = (entidadId: string) =>
      E.deps.db.select().from(contactoDiferencia).where(eq(contactoDiferencia.entidadId, entidadId));
    expect(await difs(dudosa.id)).toEqual([]);
    expect(await difs(conocida.id)).toMatchObject([
      { valorNuevo: 'Otra, 9', valorConocido: conocida.direccion, estado: 'abierta' },
    ]);
    expect(await difs(vet)).toMatchObject([{ clinicaId: conocida.id, estado: 'abierta' }]);
  });

  it('no une una que no es dudosa, con otro nombre, con otro CIF ni consigo misma', async () => {
    const { conocida, dudosa } = await dosFichas();
    const otra = caso();
    await receta(otra);
    expect((await unir(conocida.id, dudosa.id)).status).toBe(409);
    expect((await unir(dudosa.id, (await fichaC(otra.clinica!)).id)).status).toBe(409);
    expect((await unir(dudosa.id, dudosa.id)).status).toBe(409);
    await E.deps.db
      .update(clinica)
      .set({ cif: `B${10_000_000 + ++n}` })
      .where(eq(clinica.id, conocida.id));
    await E.deps.db
      .update(clinica)
      .set({ cif: `B${10_000_000 + ++n}` })
      .where(eq(clinica.id, dudosa.id));
    expect((await unir(dudosa.id, conocida.id)).status).toBe(409);
    expect((await pendientes()).porRevisar.find((x) => x.id === dudosa.id)?.mismas).toEqual([]);
  });
});

describe('Administración', () => {
  it('la prueba de contactos es de administración, reutiliza su contacto y queda en el estado', async () => {
    const probar = (u: U) => api(E.app, u, 'POST', '/api/admin/siweb/prueba-contactos');
    expect((await probar('dev-veterinaria')).status).toBe(403);
    const a = await probar('dev-admin');
    const b = await probar('dev-admin');
    expect(a.json).toMatchObject({ ok: true, creado: true, tiposRelacion: ['Cliente'] });
    expect(b.json).toMatchObject({ creado: false, contactId: a.json.contactId });
    expect(S.sim.contactos.size).toBe(1);
    const e = await api(E.app, 'dev-admin', 'GET', '/api/admin/estado-stock');
    expect(e.json.contactos).toMatchObject({
      activo: false,
      ultimaPrueba: { resultado: { contactId: a.json.contactId } },
    });
  });

  it('conciliar: 202 en segundo plano, 409 si hay otra y 403 a quien no es administración', async () => {
    const v = caso();
    await receta(v);
    S.sim.contactos.get((await fichaV(v)).siwebContactId!)!.telefono_principal = '699999999';
    const pedir = (u: U) => api(E.app, u, 'POST', '/api/contactos/conciliar');
    expect((await pedir('dev-veterinaria')).status).toBe(403);
    // La primera lectura espera, para que la segunda petición llegue con la conciliación en marcha.
    let seguir = () => {};
    const espera = new Promise<void>((ok) => (seguir = ok));
    S.sim.fallar('GET', async () => {
      await espera;
      return Response.json({}, { status: 503 });
    });
    const r = await pedir('dev-admin');
    expect(r.status).toBe(202);
    expect((await pedir('dev-admin')).status).toBe(409);
    seguir();
    const ultima = async () =>
      (await api(E.app, 'dev-veterinaria', 'GET', '/api/contactos/conciliaciones')).json.conciliaciones[0];
    await expect.poll(async () => (await ultima()).estado, { timeout: 5000 }).not.toBe('en_curso');
    expect(await ultima()).toMatchObject({ id: r.json.id, origen: 'manual' });
    expect((await pendientes()).diferencias).toContainEqual(
      expect.objectContaining({
        nombre: v.nombre,
        campo: 'telefono',
        valorNuevo: '699999999',
        origen: 'siweb',
      }),
    );
  });
});
