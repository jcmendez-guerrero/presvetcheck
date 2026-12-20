import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { SkuSiweb } from './recepciones';

/** SKU de Siweb360 en las líneas de «otro producto» (specs/019). */
vi.mock('../lib/auth', () => ({ useAuth: () => ({ config: null }) }));
vi.mock('../componentes/layout', () => ({ Pagina: ({ children }: { children: unknown }) => children }));

const ver = (x: Record<string, unknown>, editable: boolean) =>
  renderToString(
    <SkuSiweb
      x={{ tipo: 'producto', cn: null, siwebSku: null, estado: 'REGISTRADA', ...x } as never}
      recepcionId="r"
      editable={editable}
      onCambio={() => {}}
    />,
  );

describe('SkuSiweb en «otro producto»', () => {
  it('muestra el SKU y deja cambiarlo con la recepción abierta', () => {
    const html = ver({ siwebSku: 'PIENSO-TEST' }, true);
    expect(html).toContain('PIENSO-TEST');
    expect(html).toContain('Cambiar');
  });
  it('finalizada: solo se puede elegir si aún espera su SKU', () => {
    expect(ver({ esperaSku: true }, false)).toContain('Elegir SKU');
    expect(ver({ siwebSku: 'P', estado: 'SINCRONIZADA' }, false)).not.toContain('Cambiar');
  });
});
