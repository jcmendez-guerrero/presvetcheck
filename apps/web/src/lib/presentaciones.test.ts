import { describe, expect, it } from 'vitest';
import {
  cambiaPresentacion,
  motivoNoElegible,
  opcionElegida,
  textoContenido,
  textoMaximo,
} from './presentaciones';
import type { PresentacionElegible } from './tipos';

const p = (o: Partial<PresentacionElegible> = {}): PresentacionElegible => ({
  cn: '570016',
  nombre: 'CLAVUBAY 10 comprimidos',
  contenido: '10 Comprimido',
  tipo: 'CAMBIO_FORMATO',
  restantes: 10,
  disponible: null,
  motivos: [],
  avisos: [],
  nota: null,
  lotes: null,
  admiteFraccion: false,
  porDefecto: false,
  ...o,
});
const recetada = p({ cn: '570019', tipo: 'MISMA_PRESENTACION', restantes: 1, porDefecto: true });

describe('elegir la presentación que se entrega (specs/033)', () => {
  it.each([
    ['se puede', p(), null],
    ['con existencias', p({ disponible: 3 }), null],
    ['mayor que lo recetado', p({ motivos: ['CANTIDAD_SUPERIOR'], restantes: 0 }), /mayor que la prescrita/],
    ['sin existencias', p({ disponible: 0 }), /No quedan existencias/],
    ['ya no cabe', p({ restantes: 0 }), /no cabe ningún envase más/],
    ['ya no cabe entera, pero sí una fracción', p({ restantes: 0, admiteFraccion: true }), null],
  ])('%s', (_caso, opcion, motivo) => {
    if (motivo) expect(motivoNoElegible(opcion)).toMatch(motivo);
    else expect(motivoNoElegible(opcion)).toBeNull();
  });

  it('viene elegida la de por defecto; vale la elegida mientras se pueda entregar', () => {
    const lista = [recetada, p()];
    expect(opcionElegida(lista, null, '570019', false)).toBe(recetada);
    expect(opcionElegida(lista, '570016', '570019', false)).toBe(lista[1]);
    expect(opcionElegida(lista, '999999', '570019', false)).toBe(recetada);
    const agotada = [recetada, p({ disponible: 0 })];
    expect(opcionElegida(agotada, '570016', '570019', false)).toBe(recetada);
  });

  it('en alta manual se puede elegir también la que incumple la regla', () => {
    const lista = [recetada, p({ motivos: ['CANTIDAD_SUPERIOR'], restantes: 0 })];
    expect(opcionElegida(lista, '570016', '570019', true)).toBe(lista[1]);
    expect(opcionElegida(lista, '570016', '570019', false)).toBe(recetada);
  });

  it('sin ninguna por defecto muestra la propuesta', () => {
    const lista = [p({ cn: '570019', restantes: 0 }), p({ restantes: 0 })];
    expect(opcionElegida(lista, null, '570016', false)).toBe(lista[1]);
    expect(opcionElegida([], null, null, false)).toBeUndefined();
  });

  it('dice cuántos envases caben, y cuántos hay si no llegan', () => {
    expect(textoMaximo(p())).toBe('Hasta 10 envases');
    expect(textoMaximo(recetada)).toBe('Hasta 1 envase');
    expect(textoMaximo(p({ disponible: 5 }))).toBe('La receta admite 10 envases; hay 5');
    expect(textoMaximo(p({ disponible: 20 }))).toBe('Hasta 10 envases');
    expect(textoMaximo(p({ restantes: 0, admiteFraccion: true }))).toBe('Solo en fracciones');
  });

  it('distingue los tamaños por su contenido o, si no consta, por el nombre', () => {
    expect(textoContenido(p())).toBe('Contenido: 10 Comprimido');
    expect(textoContenido(p({ contenido: null }))).toBe('CLAVUBAY 10 comprimidos');
  });

  it('solo el cambio de formato o de concentración pide confirmaciones', () => {
    expect(cambiaPresentacion(recetada)).toBe(false);
    expect(cambiaPresentacion(p())).toBe(true);
    expect(cambiaPresentacion(p({ tipo: 'CAMBIO_CONCENTRACION' }))).toBe(true);
  });
});
