import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { FilaLinea } from './recepciones';

/** Anular una línea de una recepción finalizada: cuándo se ofrece y cómo se ve después. */
vi.mock('../lib/auth', () => ({ useAuth: () => ({ config: null }) }));
vi.mock('../componentes/layout', () => ({ Pagina: ({ children }: { children: unknown }) => children }));

const ver = (x: Record<string, unknown>, finalizada = true) =>
  renderToString(
    <table>
      <tbody>
        <FilaLinea
          x={
            {
              id: 'l',
              numero: 4,
              tipo: 'producto',
              cn: null,
              nombreFarmaco: 'Producto de prueba',
              unidades: 1,
              precioNetoCompra: null,
              precioBruto: null,
              faltan: [],
              avisos: [],
              estado: 'SIN_ACTUALIZAR_STOCK',
              ...x,
            } as never
          }
          recepcionId="r"
          editable={!finalizada}
          finalizada={finalizada}
          onCambio={() => {}}
        />
      </tbody>
    </table>,
  );

describe('FilaLinea: anular', () => {
  it('se ofrece solo finalizada y sin stock enviado', () => {
    expect(ver({})).toContain('Anular la línea 4');
    expect(ver({ estado: 'SINCRONIZADA' })).not.toContain('Anular la línea');
    expect(ver({}, false)).not.toContain('Anular la línea');
  });
  it('anulada: se ve tachada, con el motivo y sin botón', () => {
    const html = ver({
      estado: 'ANULADA',
      anulacion: { motivo: 'Equivocada', empleado: 'ana', at: '2026-12-30T10:00:00Z' },
    });
    expect(html).toContain('line-through');
    expect(html).toContain('Equivocada');
    expect(html).not.toContain('Anular la línea');
  });
});
