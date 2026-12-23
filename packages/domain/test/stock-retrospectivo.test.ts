import { describe, expect, it } from 'vitest';
import {
  buscarLoteVendido,
  evaluarMovimientosRetrospectivos,
  lotesVendidos,
  type MovimientoStockSimple,
} from '../src/conciliacion';

describe('evaluarMovimientosRetrospectivos', () => {
  const movsValidos: MovimientoStockSimple[] = [
    {
      id: 101,
      variantId: 8812,
      quantity: -2,
      reason: 'sale_shipment',
      date: '2026-10-30',
    },
    {
      id: 102,
      variantId: 8812,
      quantity: -1,
      reason: 'sale_shipment',
      date: '2026-10-30',
    },
    {
      id: 103,
      variantId: 8812,
      quantity: 5,
      reason: 'purchase_receipt', // positive entry, not a sale
      date: '2026-10-30',
    },
    {
      id: 104,
      variantId: 8812,
      quantity: -1,
      reason: 'damage', // not a sale
      date: '2026-10-30',
    },
  ];

  it('determina OK si los movimientos de venta (sale_shipment) cubren las unidades requeridas', () => {
    const res = evaluarMovimientosRetrospectivos({
      cn: '570016',
      fechaOriginal: '2026-10-30',
      hoy: '2026-11-06',
      unidadesRequeridas: 3,
      movimientos: movsValidos,
    });

    expect(res.estado).toBe('OK');
    expect(res.unidadesEncontradas).toBe(3);
    expect(res.incidencias.length).toBe(0);
  });

  it('determina MOVIMIENTO_PARCIAL si hay ventas pero menos de las pedidas', () => {
    const res = evaluarMovimientosRetrospectivos({
      cn: '570016',
      fechaOriginal: '2026-10-30',
      hoy: '2026-11-06',
      unidadesRequeridas: 5,
      movimientos: movsValidos,
    });

    expect(res.estado).toBe('MOVIMIENTO_PARCIAL');
    expect(res.unidadesEncontradas).toBe(3);
    expect(res.incidencias.some((i) => i.code === 'SIN_MOVIMIENTO_STOCK_RETROSPECTIVO')).toBe(true);
    expect(res.incidencias.find((i) => i.code === 'SIN_MOVIMIENTO_STOCK_RETROSPECTIVO')?.severidad).toBe(
      'BLOQUEANTE_FORMA',
    );
  });

  it('determina SIN_MOVIMIENTO si no hay ventas en esa fecha', () => {
    const res = evaluarMovimientosRetrospectivos({
      cn: '570016',
      fechaOriginal: '2026-10-30',
      hoy: '2026-11-06',
      unidadesRequeridas: 2,
      movimientos: [],
    });

    expect(res.estado).toBe('SIN_MOVIMIENTO');
    expect(res.unidadesEncontradas).toBe(0);
    expect(res.incidencias.some((i) => i.code === 'SIN_MOVIMIENTO_STOCK_RETROSPECTIVO')).toBe(true);
  });

  it('emite AVISO si la fecha original tiene más de maxAgeDays de antigüedad', () => {
    const res = evaluarMovimientosRetrospectivos({
      cn: '570016',
      fechaOriginal: '2026-06-01',
      hoy: '2026-11-06',
      maxAgeDays: 90,
      unidadesRequeridas: 2,
      movimientos: [{ id: 1, variantId: 1, quantity: -2, reason: 'sale_shipment', date: '2026-06-01' }],
    });

    expect(res.estado).toBe('OK');
    expect(res.incidencias.some((i) => i.code === 'AVISO_FECHA_RETROSPECTIVA_ANTIGUA')).toBe(true);
  });
});

describe('lotesVendidos (specs/021)', () => {
  const venta = (
    lote: string | null,
    caducidad: string | null,
    quantity = -1,
    documento: string | null = null,
    reason = 'sale_shipment',
  ): MovimientoStockSimple => ({
    id: 1,
    variantId: 1,
    quantity,
    reason,
    date: '2026-10-01',
    lote,
    caducidad,
    documento,
  });
  const op = (lote: string, caducidad: string | null, unidades = 1, documentos: string[] = []) => ({
    lote,
    caducidad,
    unidades,
    documentos,
  });
  const CAD = '2027-06-30';

  it.each([
    ['un lote', [venta('B2026', CAD, -1, 'T-1')], [op('B2026', CAD, 1, ['T-1'])], true, 0],
    [
      'el mismo lote en varias ventas suma y no repite documentos',
      [venta('B2026', CAD, -1, 'T-1'), venta('B2026', CAD, -2, 'T-1'), venta('B2026', CAD, -1, 'T-2')],
      [op('B2026', CAD, 4, ['T-1', 'T-2'])],
      true,
      0,
    ],
    ['dos lotes, en orden', [venta('B', CAD), venta('A', CAD)], [op('A', CAD), op('B', CAD)], false, 0],
    [
      'mismo lote con caducidades distintas, sin caducidad al final',
      [venta('B', null), venta('B', '2028-01-31'), venta('B', CAD)],
      [op('B', CAD), op('B', '2028-01-31'), op('B', null)],
      false,
      0,
    ],
    ['espacios y mayúsculas', [venta('b2026 ', CAD), venta('B2026', CAD)], [op('b2026', CAD, 2)], true, 0],
    ['ventas sin lote', [venta(null, CAD), venta('  ', null, -2)], [], false, 3],
    ['un lote y otra venta sin lote', [venta('B', CAD), venta(null, null)], [op('B', CAD)], false, 1],
    ['lote sin caducidad', [venta('B', null)], [op('B', null)], true, 0],
    ['caducidad con hora', [venta('B', `${CAD}T00:00:00`)], [op('B', CAD)], true, 0],
    [
      'lo que no es venta se ignora',
      [
        venta('B', CAD, 1),
        venta('C', CAD, 5, null, 'purchase_receipt'),
        ...['damage', 'expiry', 'theft', 'adjustment_negative', 'transfer_out'].map((x) =>
          venta('D', CAD, -1, null, x),
        ),
      ],
      [],
      false,
      0,
    ],
    ['sin movimientos', [], [], false, 0],
  ] as const)('%s', (_n, movs, lotes, propone, sinLote) => {
    const r = lotesVendidos([...movs]);
    expect(r.lotes).toEqual(lotes);
    expect(r.propuesto).toEqual(propone ? lotes[0] : null);
    expect(r.unidadesSinLote).toBe(sinLote);
  });

  it.each([
    ['misma caducidad', 'B', CAD, op('B', CAD)],
    ['sin distinguir mayúsculas ni espacios', ' b ', CAD, op('B', CAD)],
    ['otra caducidad: la opción que no la trae', 'B', '2030-01-31', op('B', null)],
    ['otra caducidad sin opción abierta', 'A', '2030-01-31', null],
    ['otro lote', 'Z', CAD, null],
  ] as const)('buscarLoteVendido: %s', (_n, lote, caducidad, esperado) => {
    const lotes = [op('A', CAD), op('B', CAD), op('B', null)];
    expect(buscarLoteVendido(lotes, { lote, caducidad })).toEqual(esperado);
  });
});
