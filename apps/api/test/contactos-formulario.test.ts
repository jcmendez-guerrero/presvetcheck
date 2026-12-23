import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clinica, veterinario, veterinarioClinica } from '@mmx/db';
import { claveClinica, claveVeterinario, correoTecnico } from '@mmx/domain';
import { escribirNotas } from '@mmx/shared';
import { api, entorno, type Entorno } from './entorno';
import { conectarSiweb } from './siweb-contactos';

/** Lo que la revisión de la receta puede proponer (specs/027, US3). */
let E: Entorno;
let S: ReturnType<typeof conectarSiweb>;
beforeAll(async () => {
  E = await entorno();
  S = conectarSiweb(E.deps);
  const vet = (nombre: string, numColegiado: string, colegio: string, email: string | null = null) => ({
    nombre,
    numColegiado,
    colegio,
    email,
    telefono: '600111222',
    clave: claveVeterinario(numColegiado, colegio),
  });
  const [ana] = await E.deps.db
    .insert(veterinario)
    .values([
      vet('Ana Formulario', '90/1', 'Madrid', correoTecnico('veterinario', '90/1')),
      vet('Berta Formulario', '90/2', 'Madrid'),
      vet('Carla Formulario', '90/2', 'Toledo'),
    ])
    .returning();
  const [c] = await E.deps.db
    .insert(clinica)
    .values({
      nombre: 'Clínica Formulario',
      nombreClave: claveClinica('Clínica Formulario')!,
      direccion: 'Calle Uno, 1',
    })
    .returning();
  await E.deps.db.insert(veterinarioClinica).values({
    veterinarioId: ana!.id,
    clinicaId: c!.id,
    desde: '2026-10-01',
    origen: 'receta',
    creadaPor: 'x',
  });
});
beforeEach(() => S.sim.vaciar());
afterAll(() => S.server.close());

const conocido = async (body: object) =>
  (await api(E.app, 'dev-empleado', 'POST', '/api/veterinarios/conocido', body)).json.veterinario;
const buscar = (texto: string, tipo = 'veterinario') =>
  api(E.app, 'dev-empleado', 'POST', '/api/contactos/buscar', { texto, tipo });

describe('Veterinario conocido', () => {
  it('sin colegio, solo si el número es de uno; con colegio, el suyo. Nunca el correo técnico', async () => {
    expect(await conocido({ numColegiado: ' 90/1 ' })).toMatchObject({
      nombre: 'Ana Formulario',
      colegio: 'Madrid',
      email: null,
      clinicas: [{ nombre: 'Clínica Formulario', direccion: 'Calle Uno, 1' }],
    });
    expect(await conocido({ numColegiado: '90/2' })).toBeNull();
    expect(await conocido({ numColegiado: '90/2', colegio: 'TOLEDO' })).toMatchObject({
      nombre: 'Carla Formulario',
    });
    expect(await conocido({ numColegiado: '90/999' })).toBeNull();
  });
});

describe('Búsqueda por nombre', () => {
  it('exige 3 letras, une la app y Siweb360 y devuelve 10 como máximo', async () => {
    expect((await buscar('an')).status).toBe(400);
    const s = S.sim.anadir({
      nombre_empresa: 'Diana formulario',
      notas: escribirNotas('', { version: 1, tipo: 'veterinario', numColegiado: '90/4', colegio: 'Ávila' }),
    });
    const r = (await buscar('formulario')).json;
    expect(r.siwebDisponible).toBe(true);
    expect(r.resultados.map((x: { nombre: string; origen: string }) => [x.nombre, x.origen])).toEqual([
      ['Ana Formulario', 'app'],
      ['Berta Formulario', 'app'],
      ['Carla Formulario', 'app'],
      ['Diana formulario', 'siweb'],
    ]);
    expect(r.resultados[3]).toMatchObject({ contactId: s.id, numColegiado: '90/4', colegio: 'Ávila' });
    expect(JSON.stringify(r)).not.toMatch(/sin-mail|iban/i);
    for (let i = 0; i < 12; i++) S.sim.anadir({ nombre_empresa: `Formulario ${i}` });
    expect((await buscar('formulario')).json.resultados).toHaveLength(10);
    expect((await buscar('CLINICA form', 'clinica')).json.resultados[0]).toMatchObject({
      nombre: 'Clínica Formulario',
      direccion: 'Calle Uno, 1',
    });
  });

  it('si Siweb360 falla, devuelve los de la app y lo dice', async () => {
    for (let i = 0; i < 3; i++) S.sim.fallar('GET', 'red');
    const r = (await buscar('ana form')).json;
    expect(r).toMatchObject({ siwebDisponible: false, resultados: [{ nombre: 'Ana Formulario' }] });
  });

  it('datos de un contacto: 404 si no existe; la búsqueda no viaja en la URL', async () => {
    const s = S.sim.anadir({ nombre_empresa: 'Elena', telefono_principal: '600' });
    const leer = (id: number) => api(E.app, 'dev-empleado', 'GET', `/api/contactos/${id}/datos`);
    expect((await leer(s.id)).json).toMatchObject({ nombre: 'Elena', telefono: '600' });
    expect((await leer(1)).status).toBe(404);
    // Fastify registra la URL de cada petición: con GET, el nombre quedaría en las trazas.
    const url = '/api/contactos/buscar?texto=Ana&tipo=veterinario';
    expect((await api(E.app, 'dev-empleado', 'GET', url)).status).toBe(404);
  });
});
