import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { LineaEvaluada } from '../lib/tipos';
import { ModalSustitucionManual, TarjetaLinea } from './resultado';

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  useNavigate: () => vi.fn(),
}));
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: () => ({ data: undefined, error: null }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('../lib/auth', () => ({ useAuth: () => ({ usuario: null, config: null }) }));

describe('ModalSustitucionManual (US6, FR-017)', () => {
  it('renderiza el modal con el nombre del candidato, campo de motivo obligatorio y aviso del garante en modo POST', () => {
    const html = renderToString(
      <ModalSustitucionManual
        candidatoNombre="Clavusan 50/12,5 mg"
        candidatoCn="570001"
        onCancelar={vi.fn()}
        onConfirmar={vi.fn()}
      />,
    );

    expect(html).toContain('Confirmar sustitución por falta de existencias');
    expect(html).toContain('Clavusan 50/12,5 mg');
    expect(html).toContain('570001');
    expect(html).toContain('Razón / Justificación de la sustitución');
    expect(html).toContain('modo POST');
    expect(html).toContain('Mínimo 5 caracteres');
    expect(html).toContain('Confirmar y sustituir');
  });
});

describe('fracciones en el resultado (specs/031)', () => {
  const formato = (variantId: number, nombre: string, disponible: number) => ({
    variantId,
    sku: `P-V${variantId}`,
    formato: nombre,
    contenido: 1,
    disponible,
    lotes: { recomendado: { lote: `L${variantId}`, caducidad: '2027-06-30' } },
  });
  const pintar = (decision: string, fraccion: object, sinFraccion: number[] = []) => {
    const l = {
      orden: 1,
      incidencias: [],
      resultado: {
        decision,
        motivos: [],
        evidencias: { cn: '599970', sustitutos: [], sustitucionBloqueada: [], fraccion },
      },
    } as unknown as LineaEvaluada;
    return renderToString(
      <TarjetaLinea
        l={l}
        recetaId="r"
        receta={undefined}
        todas={[l]}
        sinFraccion={sinFraccion}
        onSinFraccion={vi.fn()}
      />,
    )
      .split(/<[^>]+>/)
      .join('');
  };
  const fraccion = {
    autorizada: true,
    porClasificar: 0,
    formatos: [formato(1, 'comprimido', 8), formato(2, 'blíster 10 comprimidos', 2), formato(3, 'sobre', 0)],
  };

  it('muestra cada formato con sus existencias y las dos opciones', () => {
    const t = pintar('DISPENSAR_FRACCION', fraccion);
    expect(t).toContain('comprimido: 8 · lote L1');
    expect(t).toContain('blíster 10 comprimidos: 2 · lote L2');
    expect(t).not.toContain('sobre');
    expect(t).toContain('Dispensar en fracción');
    expect(t).toContain('El propietario no quiere la fracción');
  });

  it('si el propietario no la quiere, se puede volver a ofrecer', () => {
    const t = pintar('PEDIR', fraccion, [1]);
    expect(t).toContain('Volver a ofrecer la fracción');
    expect(t).not.toContain('El propietario no quiere la fracción');
  });

  it('avisa de los productos por clasificar y da acceso a la relación', () => {
    const t = pintar('PEDIR', { ...fraccion, formatos: [], porClasificar: 1 });
    expect(t).toContain('Hay productos por clasificar como caja o fracción');
    expect(t).toContain('Clasificar productos');
  });
});
