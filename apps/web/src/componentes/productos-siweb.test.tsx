import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { ProductosSiweb, type ProductoSiweb } from './productos-siweb';

const producto = (o: Partial<ProductoSiweb>): ProductoSiweb => ({
  variantId: 1,
  sku: 'P-1',
  nombre: 'PRODUCTO',
  tipo: 'caja',
  formato: null,
  contenido: null,
  ...o,
});
const html = (p: Partial<ProductoSiweb>) =>
  renderToString(<ProductosSiweb cn="599970" productos={[producto(p)]} onCambio={vi.fn()} />);

describe('ProductosSiweb (specs/031, historia 3)', () => {
  it('la fracción muestra su formato y sus unidades', () => {
    const h = html({ tipo: 'fraccion', formato: 'blíster 10 comprimidos', contenido: 10 });
    expect(h).toContain('Unidades por formato (si se conocen)');
    expect(h).toContain('value="blíster 10 comprimidos"');
    expect(h).toContain('value="10"');
  });

  it('lo dudoso pregunta, sin nada seleccionado y sin poder guardar', () => {
    const h = html({ tipo: null });
    expect(h).toContain('¿Es la caja o una fracción?');
    expect(h).not.toContain('checked=""');
    expect(h).toContain('disabled=""');
  });

  it('la caja viene seleccionada y no pide formato', () => {
    const h = html({});
    expect(h).toContain('checked=""');
    expect(h).not.toContain('Unidades por formato');
  });
});
