import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ConsultaStockRetrospectivoResponse } from '@mmx/shared';
import { envaseDesdeLote } from '../lib/lotes-vendidos';
import type { Envase } from '../paginas/dispensacion';
import { LotesVendidos } from './lotes-vendidos';

const LOTE = { lote: 'B2026', caducidad: '2027-06-30', unidades: 1, documentos: ['T-2026-000101'] };
const DATOS: ConsultaStockRetrospectivoResponse = {
  estado: 'OK',
  cn: '570016',
  fechaOriginal: '2026-12-01',
  unidadesEncontradas: 1,
  unidadesRequeridas: 1,
  movimientos: [],
  lotes: [LOTE],
  propuesto: LOTE,
  unidadesSinLote: 0,
  motivoSinLotes: null,
};
const pintar = (p: {
  datos?: ConsultaStockRetrospectivoResponse;
  cargando?: boolean;
  error?: boolean;
  envases?: Envase[];
}) =>
  renderToString(
    <LotesVendidos
      fechaOriginal="2026-12-01"
      datos={p.datos}
      cargando={p.cargando ?? false}
      error={p.error ?? false}
      envases={p.envases ?? []}
      onReintentar={() => undefined}
      onConfirmar={() => undefined}
    />,
  );

describe('LotesVendidos', () => {
  it('mientras consulta, lo indica', () => {
    expect(pintar({ cargando: true })).toContain('Consultando las ventas de ese día');
  });

  it('muestra el lote propuesto, su origen y que hay que comprobarlo', () => {
    const html = pintar({ datos: DATOS });
    for (const t of ['Lote vendido el 01/12/2026', 'B2026', '30/06/2027', 'T-2026-000101'])
      expect(html).toContain(t);
    expect(html).toContain('Comprueba que es el lote que se entregó');
    expect(html).toContain('Confirmar este lote');
    expect(html).not.toContain('disabled=""');
  });

  it('una vez confirmado no se puede volver a añadir', () => {
    const html = pintar({ datos: DATOS, envases: [envaseDesdeLote(LOTE, 1)] });
    expect(html).toContain('Lote confirmado');
    expect(html).toContain('disabled=""');
  });

  it('con un solo lote indica los envases vendidos, y la venta solo si tiene número', () => {
    expect(pintar({ datos: DATOS })).toContain('1 envase vendido · Venta: T-2026-000101');
    const lote = { ...LOTE, unidades: 2, documentos: [] };
    const html = pintar({ datos: { ...DATOS, lotes: [lote], propuesto: lote } });
    expect(html).toContain('2 envases vendidos');
    expect(html).not.toContain('Venta:');
  });

  it('sin caducidad en la venta, pide completarla', () => {
    const lote = { ...LOTE, caducidad: null };
    const html = pintar({ datos: { ...DATOS, lotes: [lote], propuesto: lote } });
    expect(html).toContain('La venta no indica la caducidad: complétala');
    expect(html).toContain('Confirmar este lote');
  });

  it('con varios lotes los muestra todos, sin ninguno elegido', () => {
    const otro = { lote: 'A2026', caducidad: '2027-01-31', unidades: 2, documentos: ['T-2026-000102'] };
    const datos = { ...DATOS, lotes: [otro, LOTE], propuesto: null };
    const html = pintar({ datos });
    for (const t of [
      'A2026',
      '31/01/2027',
      '2 envases vendidos',
      'T-2026-000102',
      'B2026',
      '1 envase vendido',
    ])
      expect(html).toContain(t);
    expect(html).toContain('aria-label="Elegir: lote A2026, caduca 31/01/2027"');
    expect(html).toContain('aria-label="Elegir: lote B2026, caduca 30/06/2027"');
    expect(html).not.toContain('disabled=""');
    expect(html).not.toContain('Confirmar este lote');

    const elegido = pintar({ datos, envases: [envaseDesdeLote(otro, 1)] });
    expect(elegido).toContain('aria-label="Elegido: lote A2026, caduca 31/01/2027"');
    expect(elegido).toContain('aria-label="Elegir: lote B2026, caduca 30/06/2027"');
  });

  it('mismo lote con y sin caducidad: solo sale elegido el que se eligió', () => {
    const sinCaducidad = { ...LOTE, caducidad: null };
    const html = pintar({
      datos: { ...DATOS, lotes: [LOTE, sinCaducidad], propuesto: null },
      envases: [envaseDesdeLote(LOTE, 1)],
    });
    expect(html).toContain('aria-label="Elegido: lote B2026, caduca 30/06/2027"');
    expect(html).toContain('aria-label="Elegir: lote B2026"');
  });

  it('un lote y otra venta sin lote: es una opción, no una propuesta', () => {
    const html = pintar({ datos: { ...DATOS, propuesto: null, unidadesSinLote: 1 } });
    expect(html).toContain('Elegir: lote B2026');
    expect(html).toContain('Hay 1 envase vendido ese día sin lote indicado');
    expect(html).not.toContain('Confirmar este lote');
  });

  it.each([
    ['SIN_VENTAS', 'No consta ninguna venta'],
    ['VENTAS_SIN_LOTE', 'la venta no indica el lote'],
    ['PRODUCTO_SIN_RELACION', 'no está relacionado con ningún artículo del TPV'],
    ['CONSULTA_NO_DISPONIBLE', 'no está disponible'],
  ] as const)('sin lotes explica la causa: %s', (motivoSinLotes, texto) => {
    const html = pintar({ datos: { ...DATOS, lotes: [], propuesto: null, motivoSinLotes } });
    expect(html).toContain(texto);
    expect(html).toContain('escribe el lote y la caducidad');
  });

  it('si la consulta falla, permite reintentar y no dice que no hubo ventas', () => {
    const html = pintar({ error: true });
    expect(html).toContain('No se han podido consultar las ventas');
    expect(html).toContain('Reintentar');
    expect(html).not.toContain('No consta ninguna venta');
  });
});
