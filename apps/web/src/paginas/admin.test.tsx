import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Outbox, Siweb } from './admin';

/** Pantalla de administración del outbox con un coste de proveedor pendiente (specs/016). */
vi.mock('../lib/auth', () => ({ useAuth: () => ({ config: null }) }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: unknown }) => children }));
vi.mock('../componentes/layout', () => ({ Pagina: ({ children }: { children: unknown }) => children }));
vi.mock('../lib/api', () => ({
  ApiError: class extends Error {},
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
}));

let datos: Record<string, unknown> = {};
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: datos[queryKey[0] ?? ''], error: null }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const fila = (o: Record<string, unknown>) => ({
  id: 'o1',
  idempotencyKey: 'MMX-PRV-abc-L1',
  status: 'needs_supplier',
  lastError: 'SIN_COINCIDENCIA',
  operation: 'siweb_actualizar_coste_proveedor',
  distribuidor: { id: 'd1', nombre: 'Distribuidora Norte', cif: 'B12345678' },
  stockActual: null,
  proximaComprobacion: null,
  ...o,
});

beforeEach(() => {
  datos = {
    'siweb-proveedores': [
      { id: 41, nombre: 'Distribuidora Norte S.L.' },
      { id: 42, nombre: 'Cooperativa Sur' },
    ],
  };
});

describe('Outbox: coste de proveedor pendiente (specs/016)', () => {
  it('muestra el distribuidor, el motivo en español y el selector para vincular el proveedor', () => {
    datos['outbox'] = [fila({})];
    const html = renderToString(<Outbox />);
    expect(html).toContain('Falta vincular el proveedor en Siweb360');
    expect(html).toContain('Distribuidora Norte');
    expect(html).toContain('CIF B12345678');
    expect(html).toContain(
      'No se ha encontrado en Siweb360 ningún proveedor con el CIF de este distribuidor.',
    );
    expect(html).toContain('aria-label="Proveedor de Siweb360"');
    expect(html).toContain('Cooperativa Sur');
    expect(html).toContain('Vincular proveedor');
    // El motivo es un código interno: no se enseña tal cual.
    expect(html).not.toContain('SIN_COINCIDENCIA');
    // La confirmación por CIF distinto solo aparece tras el aviso del servidor.
    expect(html).not.toContain('vincular de todos modos');
  });

  it.each([
    ['SIN_CIF', 'no tiene CIF'],
    ['VARIAS_COINCIDENCIAS', 'varios proveedores'],
    ['PROVEEDOR_INEXISTENTE', 'ya no existe'],
    ['SIWEB_NO_DISPONIBLE', 'no respondió'],
  ])('traduce el motivo %s', (codigo, texto) => {
    datos['outbox'] = [fila({ lastError: codigo })];
    expect(renderToString(<Outbox />)).toContain(texto);
  });

  it('indica «sin CIF» si el distribuidor no lo tiene', () => {
    datos['outbox'] = [fila({ distribuidor: { id: 'd1', nombre: 'Sin CIF S.L.', cif: null } })];
    expect(renderToString(<Outbox />)).toContain('(sin CIF)');
  });

  it('una operación en revisión del coste de proveedor no habla de stock', () => {
    datos['outbox'] = [
      fila({ status: 'needs_reconciliation', lastError: 'Timeout', proximaComprobacion: null }),
    ];
    const html = renderToString(<Outbox />);
    expect(html).toContain('Comprueba en Siweb360 el coste de este proveedor');
    expect(html).not.toContain('Stock que tiene ahora');
  });
});

describe('«Otros productos» en Siweb360 (specs/019)', () => {
  it('un código de barras en revisión pregunta por el código, no por el stock', () => {
    datos['outbox'] = [
      fila({
        operation: 'siweb_anadir_codigo_barras',
        status: 'needs_reconciliation',
        lastError: null,
        payload: { sku: 'PIENSO-TEST', barcode: '8412345678905' },
      }),
    ];
    const html = renderToString(<Outbox />);
    expect(html).toContain(
      'Comprueba en Siweb360 si PIENSO-TEST ya tiene el código de barras 8412345678905.',
    );
    expect(html).not.toContain('stock actual');
  });

  it('las tareas y los productos sin SKU se leen sin hablar de código nacional', () => {
    datos['tareas'] = [
      { id: '1', tipo: 'codigo_barras', cn: null, propuesta: { sku: 'P1', ean: '8412345678905' } },
      { id: '2', tipo: 'iva', cn: null, propuesta: { sku: 'P2', ivaPct: 21, ivaSiweb: 10 } },
    ];
    datos['productos-sin-sku'] = [
      { id: 'l', nombre: 'Collar', unidades: 2, recepcionId: 'r', albaran: 'A-1', fechaCompra: '2026-10-14' },
    ];
    const texto = renderToString(<Siweb />)
      .split(/<[^>]+>/)
      .join('');
    expect(texto).toContain('Añadir código de barras 8412345678905 a P1');
    expect(texto).toContain('Cambiar el IVA de P2 a 21 % (ahora tiene 10 %)');
    expect(texto).toContain('Collar · 2 uds. · Recepción A-1');
    expect(texto).not.toContain('CN ');
  });
});
