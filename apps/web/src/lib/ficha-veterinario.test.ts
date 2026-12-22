import { describe, expect, it } from 'vitest';
import type { VeterinarioConocido } from '@mmx/shared';
import {
  consta,
  distintos,
  editar,
  huecos,
  propuestasDe,
  rellenar,
  sigueElegido,
  type DatosVeterinario,
} from './ficha-veterinario';

const A = { id: 'a', nombre: 'Clínica Alfa', direccion: 'Calle Alfa, 1' };
const B = { id: 'b', nombre: 'Clínica Beta', direccion: 'Calle Beta, 2' };
const vet = (clinicas: (typeof A)[] = [A]): VeterinarioConocido => ({
  id: 'v',
  nombre: 'Ana Prueba',
  numColegiado: '28/1',
  colegio: 'Madrid',
  telefono: '600111222',
  email: null,
  clinicas,
});
const poner = (v: DatosVeterinario, clinicas?: (typeof A)[]) =>
  rellenar(v, propuestasDe(vet(clinicas), v)[0]!);

describe('Rellenar desde la ficha (specs/027)', () => {
  it('rellena solo los vacíos, los anota y no toca nombre ni número', () => {
    expect(poner({ telefono: '699' })).toEqual({
      telefono: '699',
      colegio: 'Madrid',
      clinica: 'Clínica Alfa',
      direccion: 'Calle Alfa, 1',
      deFicha: ['colegio', 'clinica', 'direccion'],
    });
  });

  it('la dirección solo acompaña a su clínica', () => {
    expect(poner({ clinica: 'CLINICA ALFA' }).direccion).toBe('Calle Alfa, 1');
    expect(poner({ clinica: 'Otra' }).direccion).toBeUndefined();
    expect(poner({ clinica: 'clínica beta' }, [A, B]).direccion).toBe('Calle Beta, 2');
  });

  it('con varias clínicas hay una propuesta por cada una', () => {
    expect(propuestasDe(vet([A, B]), {}).map((p) => p.clinica)).toEqual(['Clínica Alfa', 'Clínica Beta']);
    expect(propuestasDe(vet([]), {})).toHaveLength(1);
  });

  it('avisa de lo que difiere y mantiene lo de la receta', () => {
    const v = { telefono: '699', clinica: 'Otra', colegio: 'MADRID' };
    const [p] = propuestasDe(vet(), v);
    expect(distintos(v, p!)).toEqual(['telefono', 'clinica']);
    expect(huecos(v, p!)).toEqual([]);
    expect(distintos({ telefono: '+34 600 111 222' }, p!)).toEqual([]);
  });

  it('editar o marcar «Consta en la receta» quita la anotación', () => {
    const v = poner({});
    expect(consta(v, 'telefono').deFicha).toEqual(['colegio', 'clinica', 'direccion']);
    expect(editar(v, 'telefono', '699')).toMatchObject({
      telefono: '699',
      deFicha: ['colegio', 'clinica', 'direccion'],
    });
  });

  it('el contacto elegido vale hasta que se escribe el número de otro veterinario', () => {
    const e = { num: '', propuestas: [{ nombre: 'Ana Prueba', numColegiado: '28/1' }] };
    expect(sigueElegido(e, '')).toBe(true);
    expect(sigueElegido(e, '28/1')).toBe(true);
    expect(sigueElegido(e, '28/2')).toBe(false);
    // Una clínica no trae número: vale mientras no se cambie el que había.
    const c = { num: '28/2', propuestas: [{ clinica: 'Clínica Alfa' }] };
    expect(sigueElegido(c, '28/2')).toBe(true);
    expect(sigueElegido(c, '28/3')).toBe(false);
  });

  it('con otra clínica se va su dirección; con otro veterinario, todo lo que vino de la ficha', () => {
    const v = poner({ email: 'leido@example.com' });
    expect(editar(v, 'clinica', 'Otra')).toMatchObject({
      clinica: 'Otra',
      direccion: null,
      telefono: '600111222',
    });
    expect(editar(v, 'numColegiado', '28/2')).toEqual({
      numColegiado: '28/2',
      email: 'leido@example.com',
      colegio: null,
      telefono: null,
      clinica: null,
      direccion: null,
      deFicha: [],
    });
  });
});
