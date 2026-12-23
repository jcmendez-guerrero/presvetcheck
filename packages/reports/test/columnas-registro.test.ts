import { describe, expect, it } from 'vitest';
import { columnaMedicamento, esNumerica, noEsenciales } from '@mmx/shared';
import {
  tablaBajas,
  tablaEntradas,
  tablaMovimientos,
  tablaPsicotropos,
  tablasSalidas,
  tablaTodasSalidas,
} from '../src';

/** Las listas de `@mmx/shared` van por nombre: si aquí se renombra una columna, esta prueba lo avisa (specs/025). */
const salidas = (p: 'A' | 'B' | 'C', incluirPropietario = false) =>
  tablasSalidas([], p, { incluirPropietario, internas: 'final' })[0]!;
const LOTE_Y_CN = ['CADUCIDAD', 'LOTE', 'CÓDIGO NACIONAL'];
const VENTA = ['NOMBRE DEL FÁRMACO', 'FECHA VENTA', ...LOTE_Y_CN, 'UNIDADES DISPENSADAS'];

describe.each([
  ['salidas A', salidas('A'), [...VENTA, 'Nº RECETA', 'ANULADA (S/N)'], ['UNIDADES DISPENSADAS']],
  [
    'salidas A con propietario',
    salidas('A', true),
    [...VENTA, 'Nº RECETA', 'ANULADA (S/N)'],
    ['UNIDADES DISPENSADAS'],
  ],
  ['salidas B', salidas('B'), [...VENTA, 'ANULADA (S/N)'], ['UNIDADES DISPENSADAS']],
  ['salidas C', salidas('C'), [...VENTA, 'ANULADA (S/N)'], ['UNIDADES DISPENSADAS']],
  [
    'entradas',
    tablaEntradas([]),
    ['NOMBRE DEL FÁRMACO', 'FECHA COMPRA', ...LOTE_Y_CN, 'UNIDADES', 'Nº ALBARÁN', 'FECHA RECEPCIÓN'],
    ['UNIDADES', 'PRECIO NETO COMPRA (sin IVA ni RE)', 'IVA %', 'RE %', 'PRECIO COSTE'],
  ],
  [
    'psicótropos',
    tablaPsicotropos([]),
    [
      'CÓDIGO NACIONAL',
      'MEDICAMENTO',
      'LOTE',
      'FECHA',
      'MOVIMIENTO',
      'ENTRADAS',
      'SALIDAS',
      'SALDO',
      'REFERENCIA',
    ],
    ['ENTRADAS', 'SALIDAS', 'SALDO'],
  ],
  [
    'bajas',
    tablaBajas([]),
    [
      'FECHA',
      'MOVIMIENTO',
      'CÓDIGO NACIONAL',
      'MEDICAMENTO',
      'LOTE',
      'CADUCIDAD',
      'UNIDADES',
      'MOTIVO',
      'REFERENCIA',
    ],
    ['UNIDADES'],
  ],
  [
    'todas las salidas',
    tablaTodasSalidas([], { incluirPropietario: true }),
    [
      'FECHA',
      'TIPO DE SALIDA',
      'NOMBRE DEL FÁRMACO',
      'CÓDIGO NACIONAL',
      'LOTE',
      'CADUCIDAD',
      'UNIDADES DISPENSADAS',
      'Nº RECETA',
      'ANULADA (S/N)',
    ],
    ['UNIDADES DISPENSADAS'],
  ],
  [
    'entradas y salidas',
    tablaMovimientos([], []),
    [
      'FECHA',
      'MOVIMIENTO',
      'NOMBRE DEL FÁRMACO',
      'CÓDIGO NACIONAL',
      'LOTE',
      'CADUCIDAD',
      'ENTRADA (UDS.)',
      'SALIDA (UDS.)',
      'DOCUMENTO',
      'ANULADA (S/N)',
    ],
    ['ENTRADA (UDS.)', 'SALIDA (UDS.)'],
  ],
])('%s', (_n, { columnas }, esenciales, numericas) => {
  it('tiene columna de medicamento, y nunca se puede ocultar', () => {
    const i = columnaMedicamento(columnas);
    expect(['NOMBRE DEL FÁRMACO', 'MEDICAMENTO']).toContain(columnas[i]);
    expect(noEsenciales(columnas)).not.toContain(columnas[i]);
  });
  it('«Solo lo esencial» deja las columnas previstas, 12 como mucho (SC-004)', () => {
    const fuera = noEsenciales(columnas);
    expect(columnas.filter((c) => !fuera.includes(c))).toEqual(esenciales);
    expect(esenciales.length).toBeLessThanOrEqual(12);
  });
  it('solo son numéricas las cantidades y los importes', () => {
    expect(columnas.filter(esNumerica)).toEqual(numericas);
  });
});
