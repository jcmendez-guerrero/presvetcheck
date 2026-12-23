import { describe, expect, it } from 'vitest';
import {
  avisoSinEfecto,
  conFiltro,
  errorPeriodo,
  leerAnalisis,
  nombreFiltro,
  parametros,
  periodoDe,
  periodos,
  primeros,
  urlDescarga,
  variacion,
  pantallaActiva,
} from './analisis';

const HOY = '2026-12-22';
const HUELLA = 'a1b2c3d4e5f60718';
const de = (hoy: string) => Object.fromEntries(periodos(hoy).map((p) => [p.id, `${p.desde} ${p.hasta}`]));

describe('periodos', () => {
  it.each([
    [
      '2026-12-22',
      '2026-12-01 2026-12-22',
      '2026-11-01 2026-11-30',
      '2026-10-01 2026-12-22',
      '2026-01-01 2026-12-22',
    ],
    [
      '2027-01-01',
      '2027-01-01 2027-01-01',
      '2026-12-01 2026-12-31',
      '2026-11-01 2027-01-01',
      '2026-02-01 2027-01-01',
    ],
    [
      '2028-02-29',
      '2028-02-01 2028-02-29',
      '2028-01-01 2028-01-31',
      '2027-12-01 2028-02-29',
      '2027-03-01 2028-02-29',
    ],
    [
      '2026-05-31',
      '2026-05-01 2026-05-31',
      '2026-04-01 2026-04-30',
      '2026-03-01 2026-05-31',
      '2025-06-01 2026-05-31',
    ],
  ])('%s', (hoy, mes, anterior, tres, anio) => {
    expect(de(hoy)).toEqual({ mes, anterior, '3meses': tres, anio });
  });

  it('sin fechas en la dirección: últimos 3 meses', () => {
    expect(periodoDe({}, HOY)).toEqual({ desde: '2026-10-01', hasta: HOY });
    expect(periodoDe({ desde: '2026-01-01', hasta: '2026-01-31' }, HOY).desde).toBe('2026-01-01');
  });

  it.each([
    ['', HOY, /dos fechas/],
    ['2026-02-01', '2026-01-01', /anterior a la inicial/],
    ['2026-12-01', '2026-12-23', /posterior a hoy/],
    ['2024-12-22', HOY, /2 años/],
    ['2024-12-23', HOY, null],
    ['2026-02-30', HOY, /./],
    ['2026-12-01', HOY, null],
  ])('errorPeriodo %s..%s', (desde, hasta, esperado) => {
    const e = errorPeriodo({ desde, hasta }, HOY);
    if (esperado) expect(e).toMatch(esperado);
    else expect(e).toBeNull();
  });
});

describe('filtros en la dirección', () => {
  it('lee los válidos, también un código que el router dio como número', () => {
    expect(
      leerAnalisis(
        {
          desde: '2026-01-01',
          hasta: '2026-01-31',
          medicamento: 570016,
          especie: HUELLA,
          tipo: 'online',
        },
        HOY,
      ),
    ).toEqual({
      desde: '2026-01-01',
      hasta: '2026-01-31',
      medicamento: '570016',
      especie: HUELLA,
      tipo: 'online',
    });
  });

  it('descarta lo que no vale: nombres, fechas imposibles y parámetros ajenos', () => {
    expect(
      leerAnalisis(
        {
          desde: '2026-02-01',
          hasta: '2026-01-01',
          localidadCentro: 'Getafe',
          centro: HUELLA,
          tipo: 'x',
          titular: 'Ana',
        },
        HOY,
      ),
    ).toEqual({});
  });

  it('cada consulta y descarga lleva solo los filtros que admite', () => {
    const p = { desde: '2026-01-01', hasta: '2026-01-31' };
    const f = { medicamento: '570016', especie: HUELLA };
    const base = 'desde=2026-01-01&hasta=2026-01-31';
    expect(parametros('actividad', p, f)).toBe(`${base}&medicamento=570016&especie=${HUELLA}`);
    expect(parametros('movimientos', p, f)).toBe(`${base}&medicamento=570016`);
    expect(parametros('localidades', p, f)).toBe(base);
    expect(urlDescarga('motivos', p, f)).toBe(
      `/api/analisis/descarga?bloque=motivos&${base}&medicamento=570016`,
    );
  });

  it('avisa de los que no afectan', () => {
    expect(avisoSinEfecto('actividad', { especie: HUELLA })).toBeNull();
    expect(avisoSinEfecto('movimientos', { medicamento: '570016' })).toBeNull();
    expect(avisoSinEfecto('movimientos', { especie: HUELLA })).toBe('El filtro de especie no se aplica aquí');
    expect(avisoSinEfecto('localidades', { medicamento: '570016', tipo: 'online', especie: HUELLA })).toBe(
      'Los filtros de medicamento, especie y tipo de salida no se aplican aquí',
    );
  });

  it('el filtro de localidad va solo, también en la dirección', () => {
    const b = { desde: '2026-01-01', hasta: '2026-01-31', medicamento: '570016', especie: HUELLA };
    const { desde, hasta } = b;
    const conLocalidad = conFiltro(b, 'localidadCliente', HUELLA);
    expect(conLocalidad).toEqual({ desde, hasta, localidadCliente: HUELLA });
    expect(conFiltro(conLocalidad, 'localidadCentro', HUELLA)).toEqual({
      desde,
      hasta,
      localidadCentro: HUELLA,
    });
    expect(conFiltro(conLocalidad, 'tipo', 'online')).toEqual({ desde, hasta, tipo: 'online' });
    expect(conFiltro(b, 'especie', undefined)).toEqual({ desde, hasta, medicamento: '570016' });
    expect(leerAnalisis({ medicamento: '570016', localidadCliente: HUELLA }, HOY)).toEqual({
      localidadCliente: HUELLA,
    });
  });

  it('nombre del filtro, o nulo si su clave no está en el periodo', () => {
    const lista = [{ clave: '570016', nombre: 'Clavubay' }];
    expect(nombreFiltro('570016', lista)).toBe('Clavubay');
    expect(nombreFiltro('5700161', [], lista)).toBe('Clavubay');
    expect(nombreFiltro(HUELLA, lista)).toBeNull();
  });
});

describe('cifras', () => {
  it.each([
    [112, 100, '+12 %'],
    [95, 100, '−5 %'],
    [7, null, 'Sin datos anteriores'],
    [7, 0, 'En el periodo anterior, 0'],
    [0, 0, 'Igual que en el periodo anterior'],
    [0, 4, '−100 %'],
    [1001, 1000, '+menos de 1 %'],
  ])('variación de %s con %s', (actual, anterior, texto) => {
    expect(variacion({ actual, anterior })).toBe(texto);
  });

  it('diez primeros y el resto', () => {
    const xs = Array.from({ length: 12 }, (_x, i) => i);
    expect(primeros(xs, false)).toEqual({ visibles: xs.slice(0, 10), resto: [10, 11] });
    expect(primeros(xs, true)).toEqual({ visibles: xs, resto: [] });
    expect(primeros(xs.slice(0, 10), false).resto).toEqual([]);
  });
});

it('el panel solo se ofrece si está activado; las demás pantallas, siempre', () => {
  expect(pantallaActiva('analisis', { analisisHabilitado: true })).toBe(true);
  expect(pantallaActiva('analisis', { analisisHabilitado: false })).toBe(false);
  expect(pantallaActiva('analisis', {})).toBe(false);
  expect(pantallaActiva('analisis', null)).toBe(false);
  expect(pantallaActiva('trazabilidad', null)).toBe(true);
});
