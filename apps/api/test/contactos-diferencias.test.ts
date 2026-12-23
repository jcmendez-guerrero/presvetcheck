import { beforeAll, describe, expect, it } from 'vitest';
import { and, desc, eq, inArray, like } from 'drizzle-orm';
import {
  auditEvent,
  clinica,
  contactoDiferencia,
  outbox,
  receta,
  veterinario,
  veterinarioClinica,
} from '@mmx/db';
import type { DecisionDiferencia, PendientesContactos, RecetaConfirmadaInput } from '@mmx/shared';
import {
  ACTIVA,
  altaManual,
  api,
  confirmar,
  crearReceta,
  datosManuales,
  entorno,
  recetaCorrecta,
  type Entorno,
} from './entorno';

/** Clínicas de cada veterinario y diferencias con las recetas (specs/027, US4), sin Siweb360. */
let E: Entorno;
let n = 0;
type Vet = NonNullable<RecetaConfirmadaInput['veterinario']>;

/** Cada caso usa su propio veterinario y sus propias clínicas. */
const caso = () => {
  const k = ++n;
  const A = { clinica: `Clínica Álamo ${k}`, direccion: `Calle Uno, ${k}` };
  const B = { clinica: `Clínica Boj ${k}`, direccion: `Calle Dos, ${k}` };
  const vet = (cambios: Partial<Vet> = {}): Vet => ({
    nombre: `Marta Prueba ${k}`,
    telefono: '600111222',
    email: 'marta@example.com',
    numColegiado: `71/${1000 + k}`,
    colegio: 'Madrid',
    ...A,
    ...cambios,
  });
  return { A, B, vet, num: `71/${1000 + k}` };
};

const datos =
  (v: Vet, fechaEmision: string | null, cambios: Partial<RecetaConfirmadaInput> = {}) =>
  (r: RecetaConfirmadaInput): RecetaConfirmadaInput => ({
    ...recetaCorrecta()(r),
    fechaEmision,
    ...cambios,
    veterinario: v,
  });
const nueva = async (v: Vet, fecha: string | null = '2026-10-10', e = E) => {
  const id = await crearReceta(e.app);
  return { id, r: await confirmar(e.app, id, datos(v, fecha)) };
};
const ficha = async (num: string) =>
  (await E.deps.db.select().from(veterinario).where(eq(veterinario.numColegiado, num)))[0]!;
const clinicas = async (num: string) =>
  E.deps.db
    .select({ nombre: clinica.nombre, desde: veterinarioClinica.desde, hasta: veterinarioClinica.hasta })
    .from(veterinarioClinica)
    .innerJoin(clinica, eq(clinica.id, veterinarioClinica.clinicaId))
    .where(eq(veterinarioClinica.veterinarioId, (await ficha(num)).id))
    .orderBy(veterinarioClinica.createdAt);
const abiertas = async (ids: string[]) =>
  E.deps.db
    .select()
    .from(contactoDiferencia)
    .where(and(eq(contactoDiferencia.estado, 'abierta'), inArray(contactoDiferencia.entidadId, ids)));
const resolver = (
  id: string,
  decision: DecisionDiferencia,
  u: 'dev-veterinaria' | 'dev-empleado' = 'dev-veterinaria',
) => api(E.app, u, 'POST', `/api/contactos/diferencias/${id}/resolver`, { decision });

beforeAll(async () => {
  E = await entorno(ACTIVA);
});

describe('Cambio de clínica', () => {
  it('la primera clínica se guarda sin avisar y la distinta abre una diferencia con ambos valores', async () => {
    const { vet, A, B, num } = caso();
    expect((await nueva(vet())).r.avisos).toEqual([]);
    expect(await clinicas(num)).toEqual([{ nombre: A.clinica, desde: '2026-10-10', hasta: null }]);

    // Misma fecha que la última: también se propone.
    const { id, r } = await nueva(vet(B));
    expect(r.avisos).toEqual(['CLINICA_DISTINTA']);
    expect(await clinicas(num)).toHaveLength(1);
    const p = (await api(E.app, 'dev-empleado', 'GET', '/api/contactos/pendientes'))
      .json as PendientesContactos;
    expect(p.diferencias.filter((d) => d.nombre === vet().nombre)).toMatchObject([
      { campo: 'clinica', valorConocido: A.clinica, valorNuevo: B.clinica, origen: 'receta', recetaId: id },
    ]);
    // Repetir la receta avisa, pero no duplica.
    expect((await confirmar(E.app, id, datos(vet(B), '2026-10-10'))).avisos).toEqual(['CLINICA_DISTINTA']);
    expect(await abiertas([(await ficha(num)).id])).toHaveLength(1);
  });

  it('«Ha cambiado de clínica» cierra la anterior y abre la nueva; volver a la primera crea otra relación', async () => {
    const { vet, A, B, num } = caso();
    await nueva(vet(), '2026-10-01');
    await nueva(vet(B), '2026-10-05');
    const v = (await ficha(num)).id;
    expect((await resolver((await abiertas([v]))[0]!.id, 'ha_cambiado')).status).toBe(200);
    expect(await clinicas(num)).toEqual([
      { nombre: A.clinica, desde: '2026-10-01', hasta: '2026-10-05' },
      { nombre: B.clinica, desde: '2026-10-05', hasta: null },
    ]);
    expect((await nueva(vet(B), '2026-10-06')).r.avisos).toEqual([]);

    expect((await nueva(vet(), '2026-10-07')).r.avisos).toEqual(['CLINICA_DISTINTA']);
    await resolver((await abiertas([v]))[0]!.id, 'ha_cambiado');
    expect((await clinicas(num)).map((c) => [c.nombre, c.hasta])).toEqual([
      [A.clinica, '2026-10-05'],
      [B.clinica, '2026-10-07'],
      [A.clinica, null],
    ]);
  });

  it('«Trabaja en las dos»: ambas vigentes y ninguna vuelve a avisar', async () => {
    const { vet, B, num } = caso();
    await nueva(vet());
    await nueva(vet(B));
    await resolver((await abiertas([(await ficha(num)).id]))[0]!.id, 'trabaja_en_las_dos');
    expect((await clinicas(num)).map((c) => c.hasta)).toEqual([null, null]);
    expect((await nueva(vet())).r.avisos).toEqual([]);
    expect((await nueva(vet(B))).r.avisos).toEqual([]);
  });

  it('«Es un error»: la relación no cambia y el mismo valor no vuelve a avisar', async () => {
    const { vet, B, num } = caso();
    await nueva(vet());
    await nueva(vet(B));
    const d = (await abiertas([(await ficha(num)).id]))[0]!;
    expect((await resolver(d.id, 'es_un_error')).status).toBe(200);
    expect((await nueva(vet({ ...B, clinica: B.clinica.toUpperCase() }))).r.avisos).toEqual([]);
    expect(await clinicas(num)).toHaveLength(1);
    expect(await abiertas([(await ficha(num)).id])).toEqual([]);
    // Resolver dos veces.
    expect((await resolver(d.id, 'ha_cambiado')).status).toBe(409);
  });

  it.each([
    ['más antigua', '2026-10-09'],
    ['sin fecha', null],
  ])('una receta %s no propone ningún cambio', async (_n, fecha) => {
    const { vet, B, num } = caso();
    await nueva(vet());
    expect((await nueva(vet({ ...B, telefono: '699999999' }), fecha)).r.avisos).toEqual([]);
    expect(await clinicas(num)).toHaveLength(1);
    expect(await abiertas([(await ficha(num)).id])).toEqual([]);
    expect((await ficha(num)).ultimaReceta).toBe('2026-10-10');
  });

  it('el mismo nombre con otras mayúsculas, tildes o espacios no es una diferencia', async () => {
    const { vet, A, num } = caso();
    await nueva(vet());
    const otra = A.clinica.toUpperCase().replace('Á', 'A').replace(' ', '   ');
    expect((await nueva(vet({ clinica: otra }))).r.avisos).toEqual([]);
    expect(await clinicas(num)).toHaveLength(1);
  });

  it('la clínica escrita en una ficha anterior cuenta como conocida', async () => {
    const { vet, A, B, num } = caso();
    await E.deps.db.insert(veterinario).values({ ...vet(), nombre: vet().nombre!, colegio: 'MADRID' });
    expect((await nueva(vet(B))).r.avisos).toEqual(['CLINICA_DISTINTA']);
    expect(await clinicas(num)).toMatchObject([{ nombre: A.clinica, hasta: null }]);
    // La ficha antigua recibe su clave: no se crea otra.
    expect(await E.deps.db.select().from(veterinario).where(eq(veterinario.numColegiado, num))).toHaveLength(
      1,
    );
  });

  it('la misma clínica con otra dirección es una diferencia de dirección', async () => {
    const { vet, A, num } = caso();
    await nueva(vet());
    expect((await nueva(vet({ direccion: 'Plaza Nueva, 9' }))).r.avisos).toEqual(['DATO_DISTINTO']);
    const [c] = await E.deps.db.select().from(clinica).where(eq(clinica.nombre, A.clinica));
    expect(await abiertas([c!.id, (await ficha(num)).id])).toMatchObject([
      { entidad: 'clinica', campo: 'direccion', valorConocido: A.direccion, valorNuevo: 'Plaza Nueva, 9' },
    ]);
  });
});

describe('Otros datos y casos límite', () => {
  it('un teléfono distinto abre una diferencia; se aplica solo si se elige', async () => {
    const { vet, num } = caso();
    await nueva(vet());
    expect((await nueva(vet({ telefono: '+34 600 111 222' }))).r.avisos).toEqual([]);
    expect((await nueva(vet({ telefono: '699999999' }))).r.avisos).toEqual(['DATO_DISTINTO']);
    const v = await ficha(num);
    expect(v.telefono).toBe('600111222');
    const [d] = await abiertas([v.id]);
    // Una decisión de clínica no vale para un teléfono.
    expect((await resolver(d!.id, 'ha_cambiado')).status).toBe(400);
    await resolver(d!.id, 'mantener');
    expect((await nueva(vet({ telefono: '699999999' }))).r.avisos).toEqual([]);

    await nueva(vet({ telefono: '688888888' }));
    await resolver((await abiertas([v.id]))[0]!.id, 'usar_nuevo');
    expect((await ficha(num)).telefono).toBe('688888888');
  });

  it('dos recetas simultáneas del mismo veterinario nuevo dejan una ficha y una clínica', async () => {
    const { vet, A, num } = caso();
    const ids = [await crearReceta(E.app), await crearReceta(E.app)];
    await Promise.all(ids.map((id) => confirmar(E.app, id, datos(vet(), '2026-10-10'))));
    expect(await E.deps.db.select().from(veterinario).where(eq(veterinario.numColegiado, num))).toHaveLength(
      1,
    );
    expect(await E.deps.db.select().from(clinica).where(eq(clinica.nombre, A.clinica))).toHaveLength(1);
    expect(await clinicas(num)).toHaveLength(1);
  });

  it('dos veterinarios distintos a la vez con la misma clínica nueva dejan una sola clínica', async () => {
    const uno = caso();
    const otro = caso();
    const ids = [await crearReceta(E.app), await crearReceta(E.app)];
    await Promise.all([
      confirmar(E.app, ids[0]!, datos(uno.vet(), '2026-10-10')),
      confirmar(E.app, ids[1]!, datos(otro.vet(uno.A), '2026-10-10')),
    ]);
    expect(await E.deps.db.select().from(clinica).where(eq(clinica.nombre, uno.A.clinica))).toHaveLength(1);
    // Con otra dirección, de otro veterinario, es otra clínica.
    await nueva(caso().vet({ clinica: uno.A.clinica, direccion: 'Otra calle, 3' }));
    expect(await E.deps.db.select().from(clinica).where(eq(clinica.nombre, uno.A.clinica))).toHaveLength(2);
  });

  it('indica qué dato falta para registrarlos', async () => {
    const { vet, A, num } = caso();
    await nueva(vet({ colegio: null, direccion: null }));
    expect(await ficha(num)).toMatchObject({
      siwebEstado: 'incompleto',
      siwebMotivo: 'FALTA_COLEGIO',
      clave: null,
    });
    const [c] = await E.deps.db.select().from(clinica).where(eq(clinica.nombre, A.clinica));
    expect(c).toMatchObject({ siwebEstado: 'incompleto', siwebMotivo: 'CLINICA_SIN_DATOS' });

    // Un empleado no puede completar; la veterinaria sí, y solo huecos.
    const v = await ficha(num);
    const put = (u: 'dev-empleado' | 'dev-veterinaria', body: object) =>
      api(E.app, u, 'PUT', `/api/contactos/veterinario/${v.id}`, body);
    expect((await put('dev-empleado', { colegio: 'Madrid' })).status).toBe(403);
    expect((await put('dev-veterinaria', { direccion: 'X' })).status).toBe(400);
    expect((await put('dev-veterinaria', { telefono: '611111111' })).status).toBe(409);
    expect((await put('dev-veterinaria', { colegio: 'Madrid' })).status).toBe(200);
    expect(await ficha(num)).toMatchObject({ siwebEstado: 'sin_registrar', siwebMotivo: null });
    // La siguiente receta, ya con colegio, es de la misma ficha.
    await nueva(vet());
    expect(await E.deps.db.select().from(veterinario).where(eq(veterinario.numColegiado, num))).toHaveLength(
      1,
    );
  });

  it('lo rellenado desde la ficha no cuenta como dato de la receta', async () => {
    const { vet, B, num } = caso();
    await nueva(vet());
    const r = await nueva(
      vet({ ...B, telefono: '699999999', deFicha: ['colegio', 'telefono', 'clinica', 'direccion'] }),
    );
    expect(r.r.avisos).toEqual([]);
    expect(await ficha(num)).toMatchObject({ telefono: '600111222' });
    expect(await clinicas(num)).toHaveLength(1);
  });

  it('sin comprobar con el original no se toca nada', async () => {
    const { vet, num } = caso();
    const id = await crearReceta(E.app);
    const r = await confirmar(E.app, id, datos(vet(), '2026-10-10', { comprobadoConOriginal: false }));
    expect(r.avisos).toEqual([]);
    expect(await ficha(num)).toBeUndefined();
  });

  it('con el registro diferido se espera a que la persona lo complete', async () => {
    const { vet, A, num } = caso();
    const id = await crearReceta(E.app);
    await confirmar(E.app, id, datos(vet({ nombre: 'Mal leído' }), '2026-10-10', { registroDiferido: true }));
    expect(await ficha(num)).toBeUndefined();
    const conf = (await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`)).json.confirmacion;
    await api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${id}/registro`, { ...conf, veterinario: vet() });
    expect(await ficha(num)).toMatchObject({ nombre: vet().nombre });
    expect(await clinicas(num)).toMatchObject([{ nombre: A.clinica }]);
  });

  it('el modo formación no crea relaciones ni diferencias; el alta manual sí', async () => {
    const { vet, B, A, num } = caso();
    const id = await altaManual(E.app);
    const r = await api(E.app, 'dev-veterinaria', 'PUT', `/api/recetas/${id}/confirmacion`, {
      ...datosManuales(`RM-CTO-${n}`, { veterinario: vet() }),
      comprobadoConOriginal: true,
    });
    expect(r.status).toBe(200);
    expect(await clinicas(num)).toMatchObject([{ nombre: A.clinica }]);

    const f = await entorno({ config: { RETROSPECTIVE_DISPENSATION_MODE: 'enabled' } });
    const otra = await crearReceta(f.app);
    const conf = await confirmar(
      f.app,
      otra,
      datos(vet(B), '2026-10-10', { modo: 'retrospectivo', fechaOriginal: '2026-10-12' }),
    );
    expect(conf.avisos).toEqual([]);
    expect(await abiertas([(await ficha(num)).id])).toEqual([]);
    expect(await E.deps.db.select().from(clinica).where(eq(clinica.nombre, B.clinica))).toEqual([]);
  });

  it('completar el registro sigue las mismas reglas y devuelve los avisos', async () => {
    const { vet, B, num } = caso();
    await nueva(vet());
    const { id } = await nueva(vet({ clinica: null, direccion: null }));
    const conf = (await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`)).json.confirmacion;
    const r = await api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${id}/registro`, {
      ...conf,
      veterinario: { ...conf.veterinario, ...B },
    });
    expect(r.json).toMatchObject({ avisos: ['CLINICA_DISTINTA'] });
    expect(await abiertas([(await ficha(num)).id])).toHaveLength(1);
  });

  it('un empleado ve la diferencia y no puede resolverla; la auditoría no lleva valores', async () => {
    const { vet, B, num } = caso();
    await nueva(vet());
    await nueva(vet({ ...B, telefono: '699999999' }));
    const v = await ficha(num);
    const ds = await abiertas([v.id]);
    expect((await resolver(ds[0]!.id, 'es_un_error', 'dev-empleado')).status).toBe(403);
    for (const d of ds) await resolver(d.id, d.campo === 'clinica' ? 'ha_cambiado' : 'usar_nuevo');
    const eventos = await E.deps.db
      .select()
      .from(auditEvent)
      .where(like(auditEvent.accion, 'contacto_%'))
      .orderBy(desc(auditEvent.seq));
    const texto = JSON.stringify(eventos.map((e) => [e.antes, e.despues]));
    for (const valor of ['699999999', '600111222', 'marta@example.com', 'Marta', 'Clínica', 'Calle'])
      expect(texto).not.toContain(valor);
    expect(new Set(eventos.map((e) => e.accion))).toEqual(
      new Set([
        'contacto_crear',
        'contacto_actualizar',
        'contacto_relacion_abrir',
        'contacto_relacion_cerrar',
        'contacto_diferencia_resolver',
      ]),
    );
  });

  it('sin Siweb360 no se encola nada', async () => {
    expect(
      await E.deps.db
        .select()
        .from(outbox)
        .where(inArray(outbox.entidad, ['veterinario', 'clinica'])),
    ).toEqual([]);
    expect((await E.deps.db.select().from(receta).limit(1)).length).toBe(1);
  });
});
