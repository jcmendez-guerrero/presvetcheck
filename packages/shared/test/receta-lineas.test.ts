import { describe, expect, it } from 'vitest';
import { RecetaLineaConfirmada, lineasRecetadas, lineasSinRespuesta } from '../src/index';

const l = (orden: number, enReceta?: boolean | null) =>
  RecetaLineaConfirmada.parse({ orden, ...(enReceta === undefined ? {} : { enReceta }) });

describe('medicamentos detectados en la receta (specs/032)', () => {
  it('sin respuesta guardada se lee como null', () => {
    expect(l(1).enReceta).toBeNull();
  });
  it('solo quedan fuera los que no están en la receta', () => {
    expect(lineasRecetadas([l(1, true), l(2, false), l(3)]).map((x) => x.orden)).toEqual([1, 3]);
  });
  it.each([
    ['uno detectado: no se pregunta', [l(1)], [l(1)], []],
    ['ninguno detectado', [], [l(1)], []],
    ['uno sin responder', [l(1), l(2)], [l(1, true), l(2)], [2]],
    ['uno omitido', [l(1), l(2)], [l(1, true)], [2]],
    ['todos respondidos', [l(1), l(2)], [l(1, true), l(2, false)], []],
  ])('%s', (_, detectadas, lineas, esperado) => {
    expect(lineasSinRespuesta(detectadas, lineas)).toEqual(esperado);
  });
});
