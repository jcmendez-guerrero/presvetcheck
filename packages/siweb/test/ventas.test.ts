import { describe, expect, it } from 'vitest';
import { TicketsSalesMovementsSource } from '../src/ventas';
import type { SiwebClient } from '../src/client';
import { normalizeText } from '@mmx/shared';

describe('TicketsSalesMovementsSource - resolución de CN en líneas', () => {
  const fakeClient = {} as SiwebClient;
  const source = new TicketsSalesMovementsSource(fakeClient, 'CN\\s?(\\d{6,7})');

  it('extrae el CN cuando la línea tiene el formato estándar CN123456', () => {
    expect(source.cnDeLinea('CLAVUBAY 400 mg/100 mg comprimidos CN570016')).toBe('570016');
    expect(source.cnDeLinea('BONQAT solución oral CN 590948')).toBe('590948');
  });

  it('extrae el CN si aparece como número de 6 dígitos aislado', () => {
    expect(source.cnDeLinea('BONQAT 50 mg/ml (590948) 2 ml')).toBe('590948');
    expect(source.cnDeLinea('Ref 590948 BONQAT gato')).toBe('590948');
  });

  it('resuelve el CN por nombre de variante en el mapa si la línea carece de CN explícito', () => {
    const mapaVariantes = new Map<string, string>([
      ['BONQAT 50 mg/ml SOLUCION ORAL PARA GATOS', '590948'],
      ['CLAVUBAY 400 mg', '570016'],
    ]);
    const lineaTicket =
      'BONQAT 50 mg/ml SOLUCION ORAL PARA GATOS, Caja con 1 Frasco de 2 ml y una jeringa - EU/2/21/273/001';
    expect(source.cnDeLinea(lineaTicket, mapaVariantes)).toBe('590948');
  });

  it('devuelve null si no es un medicamento identificable', () => {
    const mapaVariantes = new Map<string, string>([['BONQAT 50 mg/ml', '590948']]);
    expect(source.cnDeLinea('Pienso perro adulto 3 kg', mapaVariantes)).toBeNull();
    expect(source.cnDeLinea('', mapaVariantes)).toBeNull();
    expect(source.cnDeLinea(null, mapaVariantes)).toBeNull();
  });

  it('la venta de una fracción nunca cuenta como venta de una caja (specs/031)', async () => {
    const items = [
      { id: 1, nombre: 'FRACCIOVET 15 MG CN599970.06', cantidad: 1 },
      { id: 2, nombre: 'FRACCIOVET 15 MG CN599970.06 - Fraccionada Blister 10 comprimidos', cantidad: 2 },
      { id: 3, nombre: 'FRACCIOVET 6 MG CN599979.9 suelto', cantidad: 5 },
    ];
    const client = {
      tickets: async () => ({
        tickets: [{ id: 7, numero: 'T-7', fecha: '2026-12-01', items }],
        posiblementeIncompleto: false,
      }),
    } as unknown as SiwebClient;
    const s = new TicketsSalesMovementsSource(client, 'CN\\s?(\\d{6,7})');
    const cns = async (guardados: string[]) =>
      (await s.movimientos('2026-12-01', '2026-12-01', undefined, new Set(guardados))).map((m) => m.cn);
    expect(await cns(['fracciovet 6 mg cn599979.9 suelto'].map(normalizeText))).toEqual(['599970']);
    // Sin el nombre guardado, la línea que no dice «Fraccionada» no se puede distinguir de una caja.
    expect(await cns([])).toEqual(['599970', '599979']);
  });
  it.todo('nombre de la línea en un ticket real de fracción: falta un ejemplo en fixtures/siweb/ (T058)');
});
