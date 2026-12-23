import { describe, expect, it } from 'vitest';
import type { FichaMedicamento } from '@mmx/shared';
import {
  enPantalla,
  fichaComoTexto,
  filaComoTexto,
  filaParaHoja,
  filtrar,
  filtrosActivos,
  indexar,
  ordenar,
  type Celda,
  type Tabla,
} from './registros-tabla';

const tabla = (columnas: string[], filas: Celda[][]): Tabla => ({ nombre: 'T', columnas, filas });
const una = (valores: Celda[]) =>
  tabla(
    ['C'],
    valores.map((v) => [v]),
  );

describe('filtrar', () => {
  const t = tabla(
    ['FÁRMACO', 'LOTE', 'UNIDADES'],
    [
      ['Amoxicilina 50 mg', 'L2345', 2],
      ['AMOXICILINA  100 mg', 'L9', 12],
      ['Meloxicam', 'l2345', null],
      ['Otro', '', 2],
    ],
  );
  const indice = indexar(t);
  it.each<[string, string, Record<number, string>, number[]]>([
    ['sin filtros', '', {}, [0, 1, 2, 3]],
    ['mayúsculas', 'l2345', {}, [0, 2]],
    ['tildes', 'Amoxicilína', {}, [0, 1]],
    ['espacios de más', ' amoxicilina   100 ', {}, [1]],
    ['número como celda', '12', {}, [1]],
    ['una columna', '', { 2: '2' }, [0, 1, 3]],
    ['varias columnas', '', { 0: 'amoxi', 1: '2345' }, [0]],
    ['general y columna', 'amoxi', { 2: '12' }, [1]],
    ['la celda vacía no coincide', '', { 1: 'l' }, [0, 1, 2]],
    ['vacío al normalizar no filtra', '¿?', {}, [0, 1, 2, 3]],
    ['sin resultados', 'zzz', {}, []],
  ])('%s', (_n, general, porColumna, esperado) => {
    expect(filtrar(indice, { general, porColumna })).toEqual(esperado);
  });
});

describe('enPantalla', () => {
  it.each<[string, string[], string[], number[]]>([
    ['medicamento ya el primero', ['MEDICAMENTO', 'LOTE'], [], [0, 1]],
    ['medicamento el tercero', ['FECHA', 'TIPO', 'NOMBRE DEL FÁRMACO', 'LOTE'], [], [2, 0, 1, 3]],
    ['medicamento el cuarto', ['A', 'B', 'C', 'MEDICAMENTO'], [], [3, 0, 1, 2]],
    ['oculta por nombre', ['FECHA', 'MEDICAMENTO', 'LOTE'], ['FECHA'], [1, 2]],
    ['el medicamento no se oculta', ['FECHA', 'MEDICAMENTO'], ['MEDICAMENTO'], [1, 0]],
    ['ignora las que no tiene', ['MEDICAMENTO', 'LOTE'], ['DNI'], [0, 1]],
    ['todas ocultas', ['FECHA', 'MEDICAMENTO', 'LOTE'], ['FECHA', 'MEDICAMENTO', 'LOTE'], [1]],
  ])('%s', (_n, columnas, ocultas, esperado) => {
    const antes = [...columnas];
    expect(enPantalla(columnas, ocultas)).toEqual(esperado);
    expect(columnas).toEqual(antes);
  });
});

describe('filtrosActivos', () => {
  const columnas = ['MEDICAMENTO', 'LOTE', 'VETERINARIO'];
  it.each<[string, string, Record<number, string>, [number | null, string, string][]]>([
    ['ninguno', '', {}, []],
    ['solo la búsqueda', 'amoxi', {}, [[null, 'Búsqueda', 'amoxi']]],
    [
      'la búsqueda primero y el texto tal como se escribió',
      'Amoxi',
      { 2: 'García', 1: 'l2345 ' },
      [
        [null, 'Búsqueda', 'Amoxi'],
        [1, 'LOTE', 'l2345 '],
        [2, 'VETERINARIO', 'García'],
      ],
    ],
    ['lo que no filtra no cuenta', '  ', { 1: '', 2: '¿?' }, []],
  ])('%s', (_n, general, porColumna, esperado) => {
    expect(
      filtrosActivos(columnas, { general, porColumna }).map((f) => [f.columna, f.nombre, f.texto]),
    ).toEqual(esperado);
  });
});

describe('ordenar', () => {
  it.each<[string, Celda[], Celda[]]>([
    ['fechas', ['02/01/2027', '15/12/2026', '03/02/2026'], ['03/02/2026', '15/12/2026', '02/01/2027']],
    ['números', [10, 9, 2], [2, 9, 10]],
    ['decimales con punto y coma', ['10.5', '9,25', '2'], ['2', '9,25', '10.5']],
    ['lotes mixtos', ['L10', '7', 'L9'], ['7', 'L9', 'L10']],
    ['unidades en texto', ['10 cajas', '2 cajas'], ['2 cajas', '10 cajas']],
  ])('%s', (_n, valores, asc) => {
    const t = una(valores);
    const todos = valores.map((_, i) => i);
    const leer = (s: 'asc' | 'desc') =>
      ordenar(t, todos, { columna: 0, sentido: s }).map((i) => t.filas[i]![0]);
    expect(leer('asc')).toEqual(asc);
    expect(leer('desc')).toEqual([...asc].reverse());
  });

  it.each(['asc', 'desc'] as const)('vacías al final y empates en su orden (%s)', (sentido) => {
    const t = una(['', 5, null, 5]);
    expect(ordenar(t, [0, 1, 2, 3], { columna: 0, sentido })).toEqual([1, 3, 0, 2]);
  });

  it('sin orden respeta la entrada y nunca la modifica', () => {
    const t = una([3, 1, 2]);
    const indices = [0, 1, 2];
    expect(ordenar(t, indices, null)).toEqual([0, 1, 2]);
    ordenar(t, indices, { columna: 0, sentido: 'asc' });
    expect(indices).toEqual([0, 1, 2]);
  });
});

describe('copiar una fila', () => {
  it.each<[string, Celda, string]>([
    ['texto', 'abc', 'abc'],
    ['número', 3, '3'],
    ['nulo', null, ''],
    ['tabulador', 'a\tb', '"a\tb"'],
    ['salto de línea', 'a\nb', '"a\nb"'],
    ['comillas', 'a "b"', '"a ""b"""'],
    ['fórmula =', '=1+1', "'=1+1"],
    ['fórmula @', '@SUMA(A1)', "'@SUMA(A1)"],
    ['fórmula +', '+SUMA(A1)', "'+SUMA(A1)"],
    ['fórmula -', '-SUMA(A1)', "'-SUMA(A1)"],
    ['negativo', '-5', '-5'],
    ['teléfono', '+34 600 000 000', '+34 600 000 000'],
    ['ceros a la izquierda', '00123', '00123'],
  ])('para hoja de cálculo: %s', (_n, valor, esperado) => {
    expect(filaParaHoja(['A', 'B'], [valor, 'fin'], false)).toBe(`${esperado}\tfin`);
  });

  it('con cabecera son dos líneas', () => {
    expect(filaParaHoja(['A', 'B'], ['1', ''], true)).toBe('A\tB\n1\t');
  });

  it('como texto, una línea por columna y «—» en las vacías', () => {
    expect(filaComoTexto(['A', 'B', 'C'], ['x', '', null])).toBe('A: x\nB: —\nC: —');
  });
});

it('copia la ficha con sus datos y los totales por lote', () => {
  const totales = { entradas: 10, salidas: 3, bajas: 1, altas: 0, conFracciones: true };
  const f: FichaMedicamento = {
    cn: '570016',
    desde: '2026-12-01',
    hasta: '2026-12-18',
    nombre: 'Medicamento',
    catalogo: null,
    lotes: [{ lote: '', caducidades: ['2027-06-30'], totales, movimientos: [] }],
    totales,
  };
  const texto = fichaComoTexto(f);
  expect(texto).toContain('Código nacional: 570016');
  expect(texto).toContain('Movimientos del 01/12/2026 al 18/12/2026');
  expect(texto).toContain(
    'Sin lote (caducidad 30/06/2027): entradas 10, salidas 3 (y fracciones aparte), bajas 1',
  );
  expect(texto).not.toContain('altas');
});
