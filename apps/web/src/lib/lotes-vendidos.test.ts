import { describe, expect, it } from 'vitest';
import type { LoteVendido } from '@mmx/shared';
import type { Envase } from '../paginas/dispensacion';
import {
  anadirEnvase,
  conMetodoComprobado,
  envaseDesdeLote,
  lotesNoVendidos,
  sinLotesDeVentas,
} from './lotes-vendidos';

const CAD = '2027-06-30';
const lote = (cambios: Partial<LoteVendido> = {}): LoteVendido => ({
  lote: 'B2026',
  caducidad: CAD,
  unidades: 2,
  documentos: [],
  ...cambios,
});
const fila = (cambios: Partial<Envase> = {}): Envase => ({ ...envaseDesdeLote(lote(), 1), ...cambios });
const resumen = (envases: Envase[]) => envases.map((e) => [e.unidades, e.metodoCaptura]);

describe('lotes vendidos (specs/021)', () => {
  it.each([
    [1, 2, 1],
    [3, 2, 2],
    [2, 2, 2],
    [0, 2, 1],
  ])('faltan %i y se vendieron %i: la fila lleva %i', (faltan, unidades, esperado) => {
    expect(envaseDesdeLote(lote({ unidades }), faltan)).toMatchObject({
      lote: 'B2026',
      caducidad: CAD,
      unidades: esperado,
      metodoCaptura: 'ventas_dia',
    });
  });

  it.each([
    ['sin cambios', [fila()], [lote()], [[1, 'ventas_dia']]],
    ['lote cambiado', [fila({ lote: 'C2026' })], [lote()], [[1, 'manual']]],
    ['caducidad cambiada', [fila({ caducidad: '2028-01-31' })], [lote()], [[1, 'manual']]],
    ['caducidad que faltaba', [fila()], [lote({ caducidad: null })], [[1, 'ventas_dia']]],
    [
      'más envases que los vendidos',
      [fila({ unidades: 3 })],
      [lote()],
      [
        [2, 'ventas_dia'],
        [1, 'manual'],
      ],
    ],
    [
      'exceso entre dos filas',
      [fila({ unidades: 2 }), fila()],
      [lote()],
      [
        [2, 'ventas_dia'],
        [1, 'manual'],
      ],
    ],
    ['ventas sin cargar', [fila()], [], [[1, 'manual']]],
  ])('al enviar, %s', (_caso, envases, lotes, esperado) => {
    expect(resumen(conMetodoComprobado(envases, lotes))).toEqual(esperado);
  });

  it.each(['scanner', 'camara', 'manual'] as const)('lo obtenido con %s no cambia nunca', (metodoCaptura) => {
    const envases = [fila({ metodoCaptura, unidades: 9 })];
    expect(conMetodoComprobado(envases, [lote()])).toEqual(envases);
    expect(sinLotesDeVentas([fila(), ...envases])).toEqual(envases);
  });
});

describe('anadirEnvase: lo escaneado o escrito ocupa el sitio de lo confirmado', () => {
  const nuevo = fila({ lote: 'C2026', metodoCaptura: 'scanner' });
  const escrito = fila({ lote: 'A-MANO', metodoCaptura: 'manual' });
  it.each([
    ['1 pedido y 1 confirmado', [fila()], 1, [['C2026', 1]]],
    ['pedidos desconocidos cuentan como 1', [fila()], null, [['C2026', 1]]],
    [
      '2 pedidos y 2 confirmados en una fila',
      [fila({ unidades: 2 })],
      2,
      [
        ['B2026', 1],
        ['C2026', 1],
      ],
    ],
    [
      '2 pedidos y 1 confirmado: caben los dos',
      [fila()],
      2,
      [
        ['B2026', 1],
        ['C2026', 1],
      ],
    ],
    [
      'descuenta primero el último confirmado',
      [fila({ lote: 'A2026' }), fila()],
      2,
      [
        ['A2026', 1],
        ['C2026', 1],
      ],
    ],
    [
      'nunca quita lo escrito',
      [escrito, fila()],
      1,
      [
        ['A-MANO', 1],
        ['C2026', 1],
      ],
    ],
  ])('%s', (_caso, envases, pedidos, esperado) => {
    expect(anadirEnvase(envases, nuevo, pedidos).map((e) => [e.lote, e.unidades])).toEqual(esperado);
  });
});

it('elegir otro lote vendido sustituye al elegido antes, no a lo escaneado', () => {
  const otro = envaseDesdeLote(lote({ lote: 'A2026' }), 0);
  expect(anadirEnvase([fila()], otro, 1).map((e) => e.lote)).toEqual(['A2026']);
  const escaneado = fila({ lote: 'C2026', metodoCaptura: 'scanner' });
  expect(anadirEnvase([escaneado], otro, 1).map((e) => e.lote)).toEqual(['C2026', 'A2026']);
});

describe('lotesNoVendidos', () => {
  it.each([
    ['otro lote, sin repetir', ['C2026', 'C2026 '], [lote()], ['C2026']],
    ['mismo lote con otras mayúsculas', [' b2026'], [lote()], []],
    ['lote aún sin escribir', [''], [lote()], []],
    ['ningún lote conocido', ['C2026'], [], []],
  ])('%s', (_caso, escritos, lotes, esperado) => {
    const envases = escritos.map((x) => fila({ lote: x, caducidad: null, metodoCaptura: 'manual' }));
    expect(lotesNoVendidos(envases, lotes)).toEqual(esperado);
  });
});
