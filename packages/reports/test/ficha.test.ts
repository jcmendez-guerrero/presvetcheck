import { describe, expect, it } from 'vitest';
import { agruparPorLote, type Baja, type Entrada, type MovimientoPsicotropo, type Salida } from '../src';

const entrada = (o: Partial<Entrada> = {}) =>
  ({
    nombreFarmaco: 'Med',
    cn: '570016',
    lote: 'A',
    caducidad: '2027-06-30',
    unidades: 10,
    albaran: 'ALB-1',
    fechaCompra: '2026-12-01',
    fechaRecepcion: '2026-12-02',
    origenDatos: 'manual',
    ...o,
  }) as Entrada;
const salida = (o: Partial<Salida> = {}) =>
  ({
    nombreFarmaco: 'Med',
    cn: '570016',
    lote: 'A',
    caducidad: '2027-06-30',
    unidades: 1,
    conReceta: true,
    canal: 'presencial',
    numeroReceta: 'R-1',
    fechaVenta: '2026-12-05',
    metodoCaptura: 'escaner',
    anulada: false,
    ...o,
  }) as Salida;
const baja = (o: Partial<Baja> = {}) =>
  ({
    fecha: '2026-12-06',
    tipo: 'BAJA',
    nombre: 'Med',
    cn: '570016',
    lote: 'A',
    unidades: 2,
    motivo: 'Rotura',
    nota: 'nota libre',
    ...o,
  }) as Baja;
const agrupar = (o: {
  entradas?: Entrada[];
  salidas?: Salida[];
  bajas?: Baja[];
  altas?: MovimientoPsicotropo[];
}) => agruparPorLote({ entradas: [], salidas: [], bajas: [], altas: [], ...o });

describe('agruparPorLote', () => {
  it('suma por lote y en total, con los movimientos por fecha', () => {
    const r = agrupar({
      entradas: [entrada(), entrada({ lote: 'B', unidades: 4 })],
      salidas: [salida({ unidades: 3 }), salida({ lote: 'B' })],
      bajas: [baja({ fecha: '2026-12-03' })],
    });
    expect(r.lotes.map((l) => l.lote)).toEqual(['A', 'B']);
    expect(r.lotes[0]!.totales).toEqual({
      entradas: 10,
      salidas: 3,
      bajas: 2,
      altas: 0,
      conFracciones: false,
    });
    expect(r.lotes[0]!.movimientos.map((m) => m.tipo)).toEqual(['entrada', 'baja', 'salida_con_receta']);
    expect(r.lotes[0]!.movimientos.map((m) => m.referencia)).toEqual(['ALB-1', 'Rotura', 'R-1']);
    expect(r.totales).toMatchObject({ entradas: 14, salidas: 4, bajas: 2 });
    expect(JSON.stringify(r)).not.toContain('nota libre');
  });

  it.each([
    [{ conReceta: true }, 'salida_con_receta'],
    [{ conReceta: false }, 'salida_presencial'],
    [{ conReceta: false, canal: 'online' as const }, 'salida_online'],
  ])('tipo de salida %j', (o, tipo) => {
    expect(agrupar({ salidas: [salida(o)] }).lotes[0]!.movimientos[0]!.tipo).toBe(tipo);
  });

  it('lo anulado se ve pero no suma', () => {
    const r = agrupar({
      salidas: [salida({ anulada: true, unidades: 0, unidadesTexto: '5 comprimidos' }), salida()],
      bajas: [baja(), baja({ tipo: 'ANULACIÓN BAJA' })],
    });
    expect(r.totales).toEqual({ entradas: 0, salidas: 1, bajas: 0, altas: 0, conFracciones: false });
    expect(r.lotes[0]!.movimientos).toHaveLength(4);
    expect(r.lotes[0]!.movimientos[0]!.anulado).toBe(true);
  });

  it('una fracción no suma envases y se avisa', () => {
    const r = agrupar({ salidas: [salida({ unidades: 0, unidadesTexto: '5 comprimidos' })] });
    expect(r.totales).toMatchObject({ salidas: 0, conFracciones: true });
  });

  it('las altas van aparte y lo importado se marca', () => {
    const alta = { fecha: '2026-12-04', tipo: 'ALTA', cn: '1', nombre: 'Med', lote: 'A', unidades: 3 };
    const r = agrupar({
      entradas: [entrada({ origenDatos: 'importado' })],
      salidas: [salida({ metodoCaptura: 'importado' })],
      altas: [
        { ...alta, referencia: 'j1' } as MovimientoPsicotropo,
        { ...alta, tipo: 'ANULACIÓN ALTA', unidades: 1, referencia: 'j1' } as MovimientoPsicotropo,
      ],
    });
    expect(r.totales).toMatchObject({ entradas: 10, altas: 2 });
    expect(r.lotes[0]!.movimientos.map((m) => m.importado)).toEqual([true, false, false, true]);
  });

  it('una retirada aporta su caducidad y se marca si es importada', () => {
    const r = agrupar({ bajas: [baja({ caducidad: '2027-03-31', origen: 'importado' }), baja()] });
    expect(r.lotes[0]!.caducidades).toEqual(['2027-03-31']);
    expect(r.lotes[0]!.movimientos.map((m) => m.importado)).toEqual([true, false]);
  });

  it('no une lotes parecidos, deja «sin lote» al final y enseña todas las caducidades', () => {
    const r = agrupar({
      entradas: [
        entrada({ lote: null }),
        entrada({ lote: 'a' }),
        entrada({ lote: ' A ' }),
        entrada({ lote: 'A', caducidad: '2027-01-31' }),
      ],
    });
    expect(r.lotes.at(-1)!.lote).toBe('');
    expect(r.lotes).toHaveLength(3);
    expect(r.lotes.find((l) => l.lote === 'A')!.caducidades).toEqual(['2027-01-31', '2027-06-30']);
  });

  it.each([
    ['2026-12-05T23:30:00Z', '2026-12-06'],
    ['2026-12-05T22:30:00Z', '2026-12-05'],
    ['2026-07-05T22:30:00Z', '2026-07-06'],
  ])('%s cuenta el día %s en Madrid', (instante, dia) => {
    const r = agrupar({ salidas: [salida({ fechaVenta: new Date(instante) })] });
    expect(r.lotes[0]!.movimientos[0]!.fecha).toBe(dia);
  });

  it('el nombre es el del movimiento más reciente', () => {
    const r = agrupar({
      entradas: [entrada({ nombreFarmaco: 'Antiguo' })],
      salidas: [salida({ nombreFarmaco: 'Nuevo' })],
    });
    expect(r.nombre).toBe('Nuevo');
    expect(agrupar({}).nombre).toBeNull();
  });
});
