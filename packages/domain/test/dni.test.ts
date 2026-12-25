import { describe, expect, it } from 'vitest';
import {
  conservarTapado,
  contieneDni,
  documentoValido,
  ocultarConocidos,
  ocultarDnis,
  resolverDni,
  taparDnis,
} from '../src/dni';

describe('DNI y NIE en textos (specs/023)', () => {
  it.each([
    '12345678Z',
    '12345678z',
    '12.345.678-Z',
    '12345678 Z',
    '12345678A', // letra incorrecta
    'X1234567L',
    'x-1234567-l',
    'Oficio sobre 12345678Z, urgente',
    'DNI12345678Z',
    'nº12345678Z',
    'DNI-12345678Z',
    '1234 5678 Z',
    '12-345-678-Z',
    '12345678 - Z',
    '12345678_Z',
    'NIEX1234567L',
    'X 1.234.567 L',
  ])('contieneDni(%s) → sí', (t) => expect(contieneDni(t)).toBe(true));

  it.each([
    '',
    '12345678',
    'EXP-2026/0012',
    'Oficio 12345678/2026',
    '570016',
    '5700168',
    'RET-2026-0001',
    '2026-1234-A',
    '2026-12-20 a las 10',
  ])('contieneDni(%s) → no', (t) => expect(contieneDni(t)).toBe(false));

  it('se puede llamar varias veces con el mismo resultado', () => {
    for (let i = 0; i < 3; i++) expect(contieneDni('12345678Z')).toBe(true);
  });

  it.each([
    ['DNI: 12345678Z Tel 612345678', 'DNI: **** Tel 612345678'],
    ['DNI 12.345.678', 'DNI ****'],
    ['NIE X1234567', 'NIE ****'],
    ['DNI12345678', 'DNI****'],
    ['CN 570016 · 2026-10-14 · lote B2027', 'CN 570016 · 2026-10-14 · lote B2027'],
  ])('ocultarDnis(%s)', (t, esperado) => expect(ocultarDnis(t)).toBe(esperado));
});

describe('documentos conocidos y registros (specs/023)', () => {
  it('oculta un pasaporte conocido con cualquier separador y en minúsculas', () =>
    expect(ocultarDnis('Pasaporte AB 123-456 / ab123456', ['AB123456', null, 'A1'])).toBe(
      'Pasaporte **** / ****',
    ));

  it.each([
    ['{"msg":"a\\n12345678Z"}', '{"msg":"a\\n****"}'],
    ['/api/x?q=12345678Z&y=1', '/api/x?q=****&y=1'],
    ['{"n":12345678,"a":1}', '{"n":12345678,"a":1}'],
    ['3f2504e0-4f89-41d3-9a0c-abc12345678d', '3f2504e0-4f89-41d3-9a0c-abc12345678d'],
    ['12345678-abcd-4000-8000-000000000000', '12345678-abcd-4000-8000-000000000000'],
  ])('taparDnis(%s)', (t, esperado) => expect(taparDnis(t)).toBe(esperado));
});

describe('ocultarConocidos: datos revisados (specs/023)', () => {
  it.each([
    ['Ana 12345678Z', 'Ana ****'],
    ['Ana 12.345.678', 'Ana ****'], // el conocido, sin la letra
    ['Ana 87654321X', 'Ana ****'], // otro DNI con letra
    ['Receta 87654321', 'Receta 87654321'],
    ['+34 699 111 222', '+34 699 111 222'],
    ['chip 941000024680135', 'chip 941000024680135'],
  ])('%s → %s', (t, esperado) => expect(ocultarConocidos(t, ['12345678Z'])).toBe(esperado));
});

describe('conservarTapado: la máscara sin tocar no pisa el texto guardado', () => {
  const G = 'Ana 12345678Z y Luis 87654321X';
  it.each([
    ['sin tocar', 'Ana **** y Luis ****', G, G],
    ['texto sin máscara', 'Ana y Luis', G, 'Ana y Luis'],
    ['cambiado al principio', 'Eva **** y Luis ****', G, 'Eva **** y Luis ****'],
    ['cambiado al final', 'Ana **** y Luis **** hoy', G, 'Ana **** y Luis **** hoy'],
    ['sin nada guardado', 'Ana ****', null, 'Ana ****'],
    ['las partes no se solapan', 'aba****ba', 'aba', 'aba****ba'],
  ])('%s', (_n, recibido, guardado, esperado) => expect(conservarTapado(recibido, guardado)).toBe(esperado));
});

describe('documentoValido (D-07)', () => {
  it.each([
    ['12345678Z', null, true],
    ['X1234567L', null, true],
    ['AB123456', null, false],
    ['12345678Z', 'DNI', true],
    ['12345678A', 'DNI', false],
    ['X1234567L', 'DNI', false],
    ['x-1234567-l', 'NIE', true],
    ['12345678Z', 'NIE', false],
    ['AB123456', 'OTRO', true],
    ['ab 123.456', 'OTRO', true],
    ['12345678A', 'OTRO', false], // DNI con la letra mal: no se cuela como otro documento
    ['1234', 'OTRO', false],
    ['PASAPORTE', 'OTRO', false],
    ['A'.repeat(20) + '1', 'OTRO', false],
    ['', 'OTRO', false],
    [null, 'OTRO', false],
  ] as const)('%s como %s → %s', (v, tipo, ok) => expect(documentoValido(v, tipo)).toBe(ok));
});

describe('resolverDni: la máscara nunca se guarda', () => {
  const G = '12345678Z';
  const M = '****5678Z';
  it.each([
    ['máscara sin tocar', M, G, M, G],
    ['DNI nuevo', 'X1234567L', G, M, 'X1234567L'],
    ['DNI nuevo sin nada guardado', G, null, null, G],
    ['vacío', null, G, M, null],
    ['cadena vacía', '', G, M, null],
  ])('%s', (_n, recibido, guardado, mascara, esperado) =>
    expect(resolverDni(recibido, guardado, mascara)).toBe(esperado),
  );
  it.each([
    ['máscara de otro DNI', '****9999X', G, M],
    ['máscara retocada', '****5678ZX', G, M],
    ['máscara sin nada guardado', M, null, null],
  ])('%s → DNI_INVALIDO', (_n, recibido, guardado, mascara) =>
    expect(() => resolverDni(recibido, guardado, mascara)).toThrowError(
      expect.objectContaining({ code: 'DNI_INVALIDO' }),
    ),
  );
});
