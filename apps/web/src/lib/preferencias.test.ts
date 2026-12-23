import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardarPreferencia, leerPreferencia } from './preferencias';

const ESTADOS = ['plegado', 'desplegado'] as const;
const leer = () => leerPreferencia('mmx-menu-lateral', ESTADOS, 'desplegado');

afterEach(() => vi.unstubAllGlobals());

describe('preferencias de presentación', () => {
  it('guarda y recupera un valor conocido', () => {
    const datos = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
    });
    expect(leer()).toBe('desplegado');
    guardarPreferencia('mmx-menu-lateral', 'plegado');
    expect(leer()).toBe('plegado');
  });

  it('con un valor desconocido usa el valor por defecto', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'otro' });
    expect(leer()).toBe('desplegado');
  });

  it('con el almacenamiento bloqueado no lanza', () => {
    const bloqueado = () => {
      throw new Error('SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: bloqueado, setItem: bloqueado });
    expect(leer()).toBe('desplegado');
    expect(() => guardarPreferencia('mmx-menu-lateral', 'plegado')).not.toThrow();
  });

  it('sin almacenamiento no lanza', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(leer()).toBe('desplegado');
    expect(() => guardarPreferencia('mmx-menu-lateral', 'plegado')).not.toThrow();
  });
});
