import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadRules } from '@mmx/shared/node';
import { crearCatalogoEspecies, type EspecieMaestra } from '../src';

const { bundle } = loadRules(resolve(__dirname, '../../../config/rules'));

/** Código, nombre y medicamentos que la usan. */
const FILAS: EspecieMaestra[] = (
  [
    [14, 'Perros', 900],
    [15, 'Gatos', 700],
    [16, 'Conejos', 50],
    [1, 'Bovino', 800],
    [5, 'Caballos', 300],
    [6, 'Equino', 0],
    [9, 'Pavos', 258],
    [84, 'Pavos', 0],
    [76, 'Ovejas gestantes', 3],
    [163, 'Ovejas gestantes', 0],
    [203, 'Cabras', 64],
    [372, 'Cabras', 0],
    [87, 'Todas las especies', 0],
    [99, 'Aves de corral', 20],
    [148, 'Aves', 10],
    [323, 'Perras', 5],
    [324, 'Perras gestantes', 5],
    [370, 'Equinos', 2],
    [900, 'Bovino, incluídos los búfalos', 1],
    [901, 'Burros', 4],
  ] as const
).map(([id, nombre, usos]) => ({ id, nombre, usos, vigente: true }));

const catalogo = (conciliaciones: Record<string, number> = {}, filas = FILAS) =>
  crearCatalogoEspecies({
    filas,
    reglas: bundle.especies,
    especiePadre: bundle.equivalencia.especie_padre,
    conciliaciones: new Map(Object.entries(conciliaciones)),
  });

describe('resolver: texto → especie de CIMAVet', () => {
  it.each([
    ['Perros', 14],
    ['PERROS', 14],
    ['  perro ', 14],
    ['Bovinos', 1],
    ['CANINA', 14],
    ['Canino', 14],
    ['Felina', 15],
    ['gato', 15],
    ['perra', 323],
    ['Burro', 901],
    ['Pavo', 9],
    ['Cabra', 203],
    ['Ovejas gestantes', 76],
    ['Bovino, incluidos los búfalos', 900],
    // Grupos y entradas que no designan un animal: hay que elegir.
    ['ave', null],
    ['Aves', null],
    ['equino', null],
    ['Equinos', null],
    ['Todas las especies', null],
    ['conejillo', null],
    ['', null],
    [null, null],
  ])('%s → %s', (texto, id) => expect(catalogo().resolver(texto)).toBe(id));

  it('una asignación identifica lo que CIMAVet no reconoce, también a un grupo', () => {
    const c = catalogo({ conejillo: 16, ave: 148 });
    expect(c.resolver('Conejillo')).toBe(16);
    expect(c.resolver('ave')).toBe(148);
  });

  it('una asignación no cambia lo que dice CIMAVet ni un sinónimo', () => {
    const c = catalogo({ perro: 15, canina: 15 });
    expect(c.resolver('perro')).toBe(14);
    expect(c.resolver('canina')).toBe(14);
    expect(c.esOficial('Canina')).toBe(true);
    expect(c.esOficial('conejillo')).toBe(false);
  });
});

describe('resolverVarias: varias especies en un texto', () => {
  it.each([
    ['Perros, Gatos', [14, 15], []],
    ['perro, canina', [14], []],
    ['Bovino, incluídos los búfalos, Gatos', [900, 15], []],
    ['Perros, conejillo', [14], ['conejillo']],
    ['conejillo', [], ['conejillo']],
    [' , ', [], []],
    [null, [], []],
  ])('%s', (texto, ids, sinResolver) =>
    expect(catalogo().resolverVarias(texto)).toEqual({ ids, sinResolver }),
  );
});

describe('especies que se ofrecen', () => {
  it('primero las habituales; sin excluidas ni repetidas', () => {
    const o = catalogo().ofrecidas;
    expect(o.slice(0, 5).map((x) => x.nombre)).toEqual(['Perros', 'Gatos', 'Conejos', 'Caballos', 'Bovino']);
    expect(o.map((x) => x.nombre).slice(5)).toEqual([
      'Aves',
      'Aves de corral',
      'Bovino, incluídos los búfalos',
      'Burros',
      'Cabras',
      'Equinos',
      'Ovejas gestantes',
      'Pavos',
      'Perras',
      'Perras gestantes',
    ]);
  });

  it('productora de alimentos: de la regla, de la especie base o sin clasificar', () => {
    const c = catalogo();
    expect(c.produccion(14)).toBe(false);
    expect(c.produccion(324)).toBe(false);
    expect(c.produccion(1)).toBe(true);
    expect(c.produccion(901)).toBeNull();
  });

  it('una especie retirada por CIMAVet conserva su nombre, pero no se ofrece', () => {
    const c = catalogo(
      {},
      FILAS.map((f) => (f.id === 901 ? { ...f, vigente: false } : f)),
    );
    expect(c.nombre(901)).toBe('Burros');
    expect(c.seOfrece(901)).toBe(false);
    expect(c.ofrecidas.some((x) => x.id === 901)).toBe(false);
  });
});

describe('códigos equivalentes para la autorización', () => {
  it('la especie base cubre a la subcategoría, nunca al revés', () => {
    expect(catalogo().equivalentes(324).sort()).toEqual([14, 324]);
    expect(catalogo().equivalentes(14)).toEqual([14]);
  });
  it('incluye los códigos repetidos del mismo nombre', () => {
    expect(catalogo().canonica(84)).toBe(9);
    expect(catalogo().equivalentes(84)).toEqual([9, 84]);
  });
});

describe('especie de una salida del registro', () => {
  it.each([
    ['por sus códigos, diga lo que diga el texto', [14], 'CANINA', 'Perros', 'Perros'],
    ['códigos repetidos: una sola especie', [9, 84], null, 'Pavos', 'Pavos'],
    ['varios códigos', [14, 15], 'x', 'Perros, Gatos', null],
    ['sin códigos, texto identificado', null, 'perro', 'Perros', 'Perros'],
    ['varias especies escritas', null, 'perro, gato', 'Perros, Gatos', null],
    ['algo sin identificar', null, 'perro, conejillo', 'perro, conejillo', null],
    ['código desconocido', [99999], 'Lince', 'Lince', null],
    ['vacío', null, '', '', null],
    ['nulo', null, null, null, null],
  ])('%s', (_caso, codigos, texto, nombre, unica) =>
    expect(catalogo().deSalida(codigos, texto)).toEqual({ nombre, unica }),
  );
  it('con una asignación, el texto pasa a su especie', () => {
    expect(catalogo({ conejillo: 14 }).deSalida(null, 'Conejillo')).toEqual({
      nombre: 'Perros',
      unica: 'Perros',
    });
  });
});
