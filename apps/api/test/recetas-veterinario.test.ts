import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { receta, veterinario } from '@mmx/db';
import type { RecetaConfirmadaInput } from '@mmx/shared';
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

/** Ficha del veterinario al tratar una receta (specs/027, US1): solo se rellenan huecos. */
let E: Entorno;
let n = 0;
type Vet = NonNullable<RecetaConfirmadaInput['veterinario']>;

const vet = (cambios: Partial<Vet> = {}): Vet => ({
  nombre: 'Lucía Prueba Uno',
  telefono: '600111222',
  email: 'lucia@example.com',
  numColegiado: `70/${1000 + n}`,
  colegio: 'Madrid',
  clinica: null,
  direccion: null,
  ...cambios,
});

const conVet =
  (v: Vet, cambios: Partial<RecetaConfirmadaInput> = {}) =>
  (r: RecetaConfirmadaInput): RecetaConfirmadaInput => ({
    ...recetaCorrecta()(r),
    fechaEmision: '2026-10-10',
    ...cambios,
    veterinario: v,
  });

const nueva = async (v: Vet, cambios: Partial<RecetaConfirmadaInput> = {}, e = E) => {
  const id = await crearReceta(e.app);
  await confirmar(e.app, id, conVet(v, cambios));
  return id;
};
const fichas = (num: string) => E.deps.db.select().from(veterinario).where(eq(veterinario.numColegiado, num));
const deReceta = async (id: string) =>
  (await E.deps.db.select({ v: receta.veterinarioId }).from(receta).where(eq(receta.id, id)))[0]!.v;

beforeAll(async () => {
  E = await entorno(ACTIVA);
});

describe('Ficha del veterinario', () => {
  it('un dato vacío no borra lo conocido, uno distinto no lo sobrescribe y un hueco se rellena', async () => {
    n++;
    const num = vet().numColegiado!;
    await nueva(vet({ email: null }));
    await nueva(vet({ telefono: null }));
    expect(await fichas(num)).toMatchObject([{ telefono: '600111222', email: 'lucia@example.com' }]);
    await nueva(vet({ telefono: '699999999' }));
    expect(await fichas(num)).toMatchObject([{ telefono: '600111222' }]);
  });

  it('confirmar dos veces una receta sin número de colegiado deja una sola ficha', async () => {
    const nombre = 'Sin Número Repetida';
    const id = await nueva(vet({ nombre, numColegiado: null }));
    const primera = await deReceta(id);
    await confirmar(E.app, id, conVet(vet({ nombre, numColegiado: null })));
    expect(primera).not.toBeNull();
    expect(await deReceta(id)).toBe(primera);
    expect(await E.deps.db.select().from(veterinario).where(eq(veterinario.nombre, nombre))).toHaveLength(1);
  });

  it('en modo formación no se crea ni cambia ninguna ficha', async () => {
    n++;
    const f = await entorno({ config: { RETROSPECTIVE_DISPENSATION_MODE: 'enabled' } });
    const modo = { modo: 'retrospectivo', fechaOriginal: '2026-10-12' } as const;
    const id = await nueva(vet(), modo, f);
    expect(await fichas(vet().numColegiado!)).toEqual([]);
    expect(await deReceta(id)).toBeNull();
    await nueva(vet({ email: null }));
    await nueva(vet(), modo, f);
    expect(await fichas(vet().numColegiado!)).toMatchObject([{ email: null }]);
  });

  it('con el modo formación desactivado, una receta con ese modo se trata como las demás', async () => {
    n++;
    await nueva(vet(), { modo: 'retrospectivo', fechaOriginal: '2026-10-12' });
    expect(await fichas(vet().numColegiado!)).toHaveLength(1);
  });

  it('un alta manual sí crea la ficha', async () => {
    n++;
    const id = await altaManual(E.app);
    const r = await api(
      E.app,
      'dev-veterinaria',
      'PUT',
      `/api/recetas/${id}/confirmacion`,
      datosManuales(`RM-VET-${n}`, { veterinario: vet(), comprobadoConOriginal: true }),
    );
    expect(r.status).toBe(200);
    expect(await fichas(vet().numColegiado!)).toHaveLength(1);
  });

  it('completar el registro sigue las mismas reglas', async () => {
    n++;
    const num = vet().numColegiado!;
    const id = await nueva(vet({ email: null }));
    const conf = (await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`)).json.confirmacion;
    const r = await api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${id}/registro`, {
      ...conf,
      veterinario: { ...conf.veterinario, telefono: null, email: 'nuevo@example.com' },
    });
    expect(r.status).toBe(200);
    expect(await fichas(num)).toMatchObject([{ telefono: '600111222', email: 'nuevo@example.com' }]);
  });
});
