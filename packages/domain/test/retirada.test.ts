import { describe, expect, it } from 'vitest';
import { DomainError } from '@mmx/shared';
import {
  claveProveedor,
  normalizarCaducidad,
  numeroRetirada,
  reasonSiweb,
  validarRetirada,
  type LineaRetiradaRegla,
} from '../src/retirada';

const base: LineaRetiradaRegla = { motivo: 'CADUCADO', unidades: 2, proveedor: null };

function codigo(f: () => void): string | null {
  try {
    f();
    return null;
  } catch (e) {
    return e instanceof DomainError ? e.code : 'OTRO_ERROR';
  }
}

describe('validarRetirada (specs/018)', () => {
  it.each<[string, LineaRetiradaRegla[], string | null]>([
    ['caducado sin proveedor es válida', [base], null],
    ['sin líneas', [], 'VALIDACION'],
    ['unidades 0', [{ ...base, unidades: 0 }], 'VALIDACION'],
    ['unidades negativas', [{ ...base, unidades: -1 }], 'VALIDACION'],
    ['unidades decimales', [{ ...base, unidades: 1.5 }], 'VALIDACION'],
    ['alerta sin referencia', [{ ...base, motivo: 'ALERTA_SANITARIA' }], 'RETIRADA_REFERENCIA_ALERTA'],
    [
      'alerta con referencia en blanco',
      [{ ...base, motivo: 'ALERTA_SANITARIA', referenciaAlerta: '   ' }],
      'RETIRADA_REFERENCIA_ALERTA',
    ],
    [
      'alerta con referencia',
      [{ ...base, motivo: 'ALERTA_SANITARIA', referenciaAlerta: 'AEMPS 12/2026' }],
      null,
    ],
    ['otro sin nota', [{ ...base, motivo: 'OTRO' }], 'RETIRADA_NOTA_OBLIGATORIA'],
    ['otro con nota', [{ ...base, motivo: 'OTRO', nota: 'Envase abierto' }], null],
    [
      'devolución sin proveedor',
      [{ ...base, motivo: 'DEVOLUCION_PROVEEDOR' }],
      'RETIRADA_PROVEEDOR_OBLIGATORIO',
    ],
    [
      'devolución con proveedor',
      [{ ...base, motivo: 'DEVOLUCION_PROVEEDOR', proveedor: { distribuidorId: 'a' } }],
      null,
    ],
    [
      'devolución y otra línea sin proveedor',
      [{ ...base, motivo: 'DEVOLUCION_PROVEEDOR', proveedor: { distribuidorId: 'a' } }, base],
      'RETIRADA_PROVEEDOR_OBLIGATORIO',
    ],
    [
      'devolución con dos proveedores',
      [
        { ...base, motivo: 'DEVOLUCION_PROVEEDOR', proveedor: { distribuidorId: 'a' } },
        { ...base, proveedor: { distribuidorId: 'b' } },
      ],
      'RETIRADA_PROVEEDOR_MIXTO',
    ],
    [
      'devolución, mismo proveedor en todas',
      [
        { ...base, motivo: 'DEVOLUCION_PROVEEDOR', proveedor: { distribuidorId: 'a' } },
        { ...base, proveedor: { distribuidorId: 'a' } },
      ],
      null,
    ],
    [
      'sin devolución, proveedores distintos admitidos',
      [
        { ...base, proveedor: { distribuidorId: 'a' } },
        { ...base, proveedor: { texto: 'Otro' } },
      ],
      null,
    ],
  ])('%s', (_n, lineas, esperado) => {
    expect(codigo(() => validarRetirada(lineas))).toBe(esperado);
  });
});

describe('claveProveedor', () => {
  it.each([
    [null, null],
    [{ distribuidorId: 'x' }, 'd:x'],
    [{ texto: '  Cooperativa ' }, 't:cooperativa'],
    [{ texto: 'Distribución Álava' }, 't:distribucion alava'],
  ] as const)('%j → %s', (p, k) => {
    expect(claveProveedor(p)).toBe(k);
  });
});

describe('normalizarCaducidad', () => {
  it.each([
    ['2026-11-30', '2026-11-30'],
    ['2026-11-00', '2026-11-30'],
    ['2026-02-00', '2026-02-28'],
    ['2028-02-00', '2028-02-29'],
    ['2026-12', '2026-12-31'],
    ['2026-13-01', null],
    ['2026-02-30', null],
    ['30/11/2026', null],
    ['', null],
  ])('%s → %s', (entrada, salida) => {
    expect(normalizarCaducidad(entrada)).toBe(salida);
  });
});

describe('numeroRetirada', () => {
  it.each([
    [2026, 1, 'RET-2026-0001'],
    [2026, 42, 'RET-2026-0042'],
    [2027, 12345, 'RET-2027-12345'],
  ])('%i/%i → %s', (anio, sec, num) => {
    expect(numeroRetirada(anio, sec)).toBe(num);
  });
});

describe('reasonSiweb', () => {
  it.each([
    ['CADUCADO', 'expiry'],
    ['ROTURA', 'damage'],
    ['ROBO_PERDIDA', 'theft'],
    ['DEVOLUCION_PROVEEDOR', 'return_supplier'],
    ['ALERTA_SANITARIA', 'adjustment_negative'],
    ['OTRO', 'adjustment_negative'],
  ] as const)('%s → %s', (motivo, reason) => {
    expect(reasonSiweb(motivo)).toBe(reason);
  });
});
