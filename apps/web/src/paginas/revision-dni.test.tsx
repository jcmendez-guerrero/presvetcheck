import { expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RecetaConfirmadaInput } from '@mmx/shared';
import { DatosRegistro } from './revision';

const html = (dni: string | null) =>
  renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <DatosRegistro
        r={{ tipo: 'papel', titular: { dni }, lineas: [] } as unknown as RecetaConfirmadaInput}
        set={() => {}}
        dud={() => false}
      />
    </QueryClientProvider>,
  );
const OCULTO = 'Oculto porque la receta ya se ha dispensado';
const LETRA = 'revisa la letra';
const OTRO = 'se guarda como pasaporte u otro documento';

it.each([
  ['****5678Z', true, false, false],
  ['12345678A', false, true, false],
  ['12345678Z', false, false, false],
  ['AB123456', false, false, true],
  [null, false, false, false],
])(
  'DNI del titular %s: ayuda «oculto» %s, aviso de letra %s, otro documento %s (specs/023)',
  (dni, oculto, letra, otro) => {
    expect(html(dni).includes(OCULTO)).toBe(oculto);
    expect(html(dni).includes(LETRA)).toBe(letra);
    expect(html(dni).includes(OTRO)).toBe(otro);
  },
);
