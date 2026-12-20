import { describe, expect, it } from 'vitest';
import { contieneDni, ocultarDnis, resolverDni } from '../src/dni';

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
  ])('contieneDni(%s) → sí', (t) => expect(contieneDni(t)).toBe(true));

  it.each(['', '12345678', 'EXP-2026/0012', 'Oficio 12345678/2026', '570016', '5700168', 'RET-2026-0001'])(
    'contieneDni(%s) → no',
    (t) => expect(contieneDni(t)).toBe(false),
  );

  it('se puede llamar varias veces con el mismo resultado', () => {
    for (let i = 0; i < 3; i++) expect(contieneDni('12345678Z')).toBe(true);
  });

  it.each([
    ['DNI: 12345678Z Tel 612345678', 'DNI: **** Tel 612345678'],
    ['DNI 12.345.678', 'DNI ****'],
    ['NIE X1234567', 'NIE ****'],
    ['CN 570016 · 2026-10-14 · lote B2027', 'CN 570016 · 2026-10-14 · lote B2027'],
  ])('ocultarDnis(%s)', (t, esperado) => expect(ocultarDnis(t)).toBe(esperado));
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
