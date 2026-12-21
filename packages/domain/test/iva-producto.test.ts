import { describe, expect, it } from 'vitest';
import { loadRules } from '@mmx/shared/node';
import { elegirIvaProducto, necesitaTareaIva } from '../src/iva-producto';

const rules = loadRules().bundle.precios;

describe('elegirIvaProducto (specs/019)', () => {
  it.each([
    ['el documento manda sobre Siweb360', { documento: 21, siweb: 10 }, 21, 'documento', false],
    ['sin IVA en el documento, el de Siweb360', { documento: null, siweb: 10 }, 10, 'siweb', false],
    ['sin documento ni Siweb360, 21 %', {}, 21, 'defecto', false],
    ['lo cambiado a mano gana siempre', { manual: 4, documento: 21, siweb: 10 }, 4, 'manual', false],
    ['IVA leído no configurado: se marca', { documento: 12, siweb: 10 }, 12, 'documento', true],
    ['un 0 % leído también se marca', { documento: 0 }, 0, 'documento', true],
    ['IVA de Siweb360 no configurado: por defecto', { siweb: 7.5 }, 21, 'defecto', false],
  ])('%s', (_n, v, ivaPct, origen, revisar) => {
    const r = elegirIvaProducto(v, rules);
    expect(r.decision).toEqual({ ivaPct, origen, revisar });
    expect(r.reglaVersion).toBe('precios.v2');
    expect(r.motivos).toHaveLength(1);
  });
});

describe('necesitaTareaIva (specs/019)', () => {
  const doc = (ivaPct: number, revisar = false) => ({ ivaPct, origen: 'documento', revisar });
  it.each([
    ['distinto', [doc(21)], 10, 'CREAR', 'IVA_SIWEB_DISTINTO'],
    ['desconocido', [doc(21)], null, 'CREAR', 'IVA_SIWEB_DESCONOCIDO'],
    ['igual', [doc(21)], 21, 'NO', 'IVA_IGUAL'],
    ['dos líneas iguales', [doc(21), doc(21)], 10, 'CREAR', 'IVA_SIWEB_DISTINTO'],
    ['dos líneas distintas', [doc(21), doc(10)], 10, 'CONFLICTO', 'IVA_DISTINTO_ENTRE_LINEAS'],
    ['a mano', [{ ivaPct: 21, origen: 'manual', revisar: false }], 10, 'NO', 'SIN_IVA_DE_DOCUMENTO'],
    ['marcado para revisar', [doc(12, true)], 10, 'NO', 'SIN_IVA_DE_DOCUMENTO'],
  ])('%s', (_n, lineas, siweb, decision, motivo) => {
    expect(necesitaTareaIva(lineas, siweb, rules)).toMatchObject({ decision, motivos: [motivo] });
  });
});
