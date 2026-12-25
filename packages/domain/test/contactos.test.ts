import { describe, expect, it } from 'vitest';
import type { CampoContacto, EntidadContacto } from '@mmx/shared';
import {
  claveVeterinario,
  compararCampo,
  correoTecnico,
  decidirClinica,
  faltaClinica,
  faltaVeterinario,
  identificarClinica,
  type ResultadoCampo,
} from '../src';

describe('compararCampo', () => {
  it.each<[EntidadContacto, CampoContacto, string | null, string | null | undefined, ResultadoCampo]>([
    ['clinica', 'nombre', 'Clínica  Prueba, S.L.', 'CLINICA PRUEBA S L', 'igual'],
    ['clinica', 'nombre', 'Clínica Uno', 'Clínica Dos', 'distinto'],
    // En una clínica el orden y las palabras cuentan.
    ['clinica', 'nombre', 'Dr. Prueba', 'Prueba', 'distinto'],
    ['veterinario', 'nombre', 'Dra. Ana Prueba López', 'Prueba López, Ana', 'igual'],
    ['veterinario', 'nombre', 'D. Luis Prueba', 'Luis Prueba', 'igual'],
    ['veterinario', 'nombre', 'D.ª Ana Prueba', 'Ana Prueba', 'igual'],
    ['veterinario', 'nombre', 'Doña Ana Prueba', 'ana prueba', 'igual'],
    ['veterinario', 'nombre', 'Ana Prueba', 'Eva Prueba', 'distinto'],
    ['clinica', 'direccion', 'C/ Mayor, 1', 'c mayor 1', 'igual'],
    ['veterinario', 'telefono', '+34 600 11 22 33', '600112233', 'igual'],
    ['veterinario', 'telefono', '0034600112233', '600-112-233', 'igual'],
    ['veterinario', 'telefono', '600112233', '600112234', 'distinto'],
    ['veterinario', 'email', 'Ana@Example.com ', 'ana@example.com', 'igual'],
    // La dirección técnica cuenta como vacía: se sustituye por la real y nunca llega a la app.
    ['veterinario', 'email', 'ana@example.com', 'col.1@sin-mail.mundo-mascotix.es', 'completar_siweb'],
    ['veterinario', 'email', null, 'col.1@sin-mail.mundo-mascotix.es', 'igual'],
    ['clinica', 'cif', 'ES-B12345678', 'b12345678', 'igual'],
    ['clinica', 'ciudad', null, 'Madrid', 'completar_app'],
    ['clinica', 'ciudad', 'Madrid', '', 'completar_siweb'],
    ['clinica', 'ciudad', 'Madrid', null, 'completar_siweb'],
    ['clinica', 'ciudad', null, null, 'igual'],
    // Ausente no es vacío.
    ['clinica', 'ciudad', 'Madrid', undefined, 'no_comparable'],
    ['clinica', 'ciudad', null, undefined, 'no_comparable'],
  ])('%s.%s: %j frente a %j → %s', (entidad, campo, app, siweb, esperado) => {
    expect(compararCampo(entidad, campo, app, siweb)).toBe(esperado);
  });
});

describe('identificación', () => {
  it.each([
    ['28 / 0001', 'Madrid', 'madrid|28/0001'],
    ['28/0001', 'Ilustre Colegio Oficial de Veterinarios de Madrid', 'madrid|28/0001'],
    ['28/0001', 'Colegio de Veterinarios de MÁDRID', 'madrid|28/0001'],
    ['28/0001', null, null],
    [null, 'Madrid', null],
    [' ', 'Madrid', null],
  ])('clave de %j y %j: %j', (num, colegio, clave) => {
    expect(claveVeterinario(num, colegio)).toBe(clave);
  });

  it('indica el dato que falta', () => {
    expect(faltaVeterinario({ numColegiado: null, colegio: 'Madrid' })).toBe('FALTA_COLEGIADO');
    expect(faltaVeterinario({ numColegiado: '1', colegio: null })).toBe('FALTA_COLEGIO');
    expect(faltaVeterinario({ numColegiado: '1', colegio: 'Madrid' })).toBeNull();
    expect(faltaClinica({ nombre: 'X' })).toBe('CLINICA_SIN_DATOS');
    expect(faltaClinica({ nombre: 'X', telefono: '600112233' })).toBeNull();
  });

  it('el correo técnico no lleva caracteres no válidos', () => {
    expect(correoTecnico('veterinario', '28/0001 Á')).toBe('col.28-0001-a@sin-mail.mundo-mascotix.es');
  });
});

describe('decidirClinica', () => {
  const A = [{ nombre: 'Clínica A' }];
  it.each([
    ['sin clínica en la receta', A, null, '2026-10-02', '2026-10-01', 'sin_clinica'],
    ['primera clínica', [], 'Clínica A', '2026-10-02', null, 'primera'],
    ['primera, aunque la receta sea antigua', [], 'Clínica A', '2020-01-01', '2026-10-01', 'primera'],
    ['misma con otras mayúsculas', A, ' CLINICA  a', '2026-10-02', '2026-10-01', 'ya_vigente'],
    ['una de las dos vigentes', [...A, { nombre: 'B' }], 'b', '2026-10-02', '2026-10-01', 'ya_vigente'],
    ['distinta', A, 'B', '2026-10-02', '2026-10-01', 'distinta'],
    ['distinta el mismo día', A, 'B', '2026-10-01', '2026-10-01', 'distinta'],
    ['distinta, ficha antigua sin fecha', A, 'B', '2026-10-01', null, 'distinta'],
    ['receta anterior a la última', A, 'B', '2026-09-30', '2026-10-01', 'receta_antigua'],
    ['receta sin fecha', A, 'B', null, '2026-10-01', 'receta_antigua'],
  ])('%s', (_n, vigentes, nombre, fecha, ultima, esperado) => {
    expect(decidirClinica(vigentes, nombre, fecha, ultima)).toBe(esperado);
  });
});

describe('identificarClinica', () => {
  const c = (id: number, o: object = {}) => ({ id, nombre: 'Clínica A', cif: null, direccion: null, ...o });
  it.each([
    ['ninguna con ese nombre', { nombre: 'Clínica A' }, [c(1, { nombre: 'Otra' })], 'nueva'],
    ['misma dirección', { nombre: 'clinica a', direccion: 'Calle 1' }, [c(1, { direccion: 'CALLE 1' })], 1],
    [
      'otra dirección',
      { nombre: 'Clínica A', direccion: 'Calle 2' },
      [c(1, { direccion: 'Calle 1' })],
      'nueva',
    ],
    [
      'mismo teléfono',
      { nombre: 'Clínica A', telefono: '600112233' },
      [c(1, { telefono: '+34600112233' })],
      1,
    ],
    ['sin dirección en la receta', { nombre: 'Clínica A' }, [c(1, { direccion: 'Calle 1' })], 'dudosa'],
    ['sin dirección en la conocida', { nombre: 'Clínica A', direccion: 'Calle 1' }, [c(1)], 'dudosa'],
    ['mismo CIF y otro nombre', { nombre: 'Nueva', cif: 'B12345678' }, [c(1, { cif: 'ES B-12345678' })], 1],
    [
      'CIF distinto: siempre otra',
      { nombre: 'Clínica A', cif: 'B1', direccion: 'Calle 1' },
      [c(1, { cif: 'B2', direccion: 'Calle 1' })],
      'nueva',
    ],
    [
      'dos con la misma dirección',
      { nombre: 'Clínica A', direccion: 'Calle 1' },
      [c(1, { direccion: 'Calle 1' }), c(2, { direccion: 'Calle 1' })],
      'dudosa',
    ],
  ])('%s', (_n, dato, conocidas, esperado) => {
    const r = identificarClinica(dato, conocidas);
    expect(typeof r === 'string' ? r : r.clinica.id).toBe(esperado);
  });
});
