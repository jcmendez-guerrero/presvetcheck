import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { EspecieOfrecidaDto } from '@mmx/shared';
import { SelectorEspecie, filtrarEspecies } from './selector-especie';

const e = (id: number, nombre: string, habitual = false): EspecieOfrecidaDto => ({
  id,
  nombre,
  habitual,
  produccion: null,
});
const ESPECIES = [e(14, 'Perros', true), e(1, 'Bovino', true), e(116, 'Cobayas'), e(27, 'Équidos')];

const pintar = (datos: EspecieOfrecidaDto[] | undefined, p: { valor?: number; nombre?: string } = {}) => {
  const qc = new QueryClient();
  if (datos) qc.setQueryData(['especies'], datos);
  return renderToString(
    <QueryClientProvider client={qc}>
      <SelectorEspecie
        etiqueta="Especie"
        valor={p.valor ?? null}
        nombre={p.nombre}
        onElegir={() => undefined}
      />
    </QueryClientProvider>,
  );
};

describe('filtrarEspecies', () => {
  it.each([
    ['cob', ['Cobayas']],
    ['COB', ['Cobayas']],
    ['equi', ['Équidos']],
    ['', ['Perros', 'Bovino', 'Cobayas', 'Équidos']],
    ['zzz', []],
  ])('«%s»', (t, nombres) =>
    expect(filtrarEspecies(ESPECIES, t, null).map((x) => x.nombre)).toEqual(nombres),
  );
  it('la especie elegida sigue en la lista', () => {
    expect(filtrarEspecies(ESPECIES, 'cob', 14).map((x) => x.nombre)).toEqual(['Perros', 'Cobayas']);
  });
});

describe('SelectorEspecie', () => {
  it('agrupa las habituales antes que el resto', () => {
    const html = pintar(ESPECIES);
    expect(html.indexOf('label="Habituales"')).toBeLessThan(html.indexOf('label="Todas"'));
    expect(html).toContain('Buscar especie');
  });
  it('muestra una especie guardada que CIMAVet ha retirado', () => {
    expect(pintar(ESPECIES, { valor: 900, nombre: 'Especie retirada' })).toContain('Especie retirada');
  });
  it('si la lista llega vacía, avisa y no ofrece otra', () => {
    const html = pintar([]);
    expect(html).toContain('Aún no se han cargado las especies');
    expect(html).not.toContain('Perros');
  });
});
