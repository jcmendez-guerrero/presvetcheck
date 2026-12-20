import { expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { RecetaConfirmadaInput } from '@mmx/shared';
import { DatosRegistro } from './revision';

const html = (dni: string | null) =>
  renderToString(
    <DatosRegistro
      r={{ tipo: 'papel', titular: { dni }, lineas: [] } as unknown as RecetaConfirmadaInput}
      set={() => {}}
      dud={() => false}
    />,
  );
const OCULTO = 'Oculto porque la receta ya se ha dispensado';
const LETRA = 'revisa la letra';

it.each([
  ['****5678Z', true, false],
  ['12345678A', false, true],
  ['12345678Z', false, false],
  [null, false, false],
])('DNI del titular %s: ayuda «oculto» %s, aviso de letra %s (specs/023)', (dni, oculto, letra) => {
  expect(html(dni).includes(OCULTO)).toBe(oculto);
  expect(html(dni).includes(LETRA)).toBe(letra);
});
