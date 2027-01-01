import { describe, expect, it } from 'vitest';
import {
  aCsv,
  aXlsx,
  COLUMNAS_RETIRADAS,
  agruparRetiradas,
  analizarEntradas,
  analizarRetiradas,
  analizarSalidas,
  fechaDe,
  importeDe,
  leerHoja,
  tablaEntradas,
  tablaTodasSalidas,
  tablasSalidas,
  type Entrada,
  type Salida,
} from '../src';

const entrada: Entrada = {
  recepcionId: 'r1',
  distribuidor: 'Distribuidora de Prueba',
  albaran: 'ALB-1',
  fechaCompra: '2025-03-14',
  fechaRecepcion: '2025-03-15',
  nombreFarmaco: 'CLAVUBAY 400 mg/100 mg',
  principioActivo: 'amoxicilina',
  forma: 'COMPRIMIDO',
  cn: '570016',
  lote: 'L1',
  caducidad: '2027-05-31',
  unidades: 3,
  precioNetoCompra: '6.8500',
  ivaPct: '10',
  rePct: '1.4',
  precioCoste: '6.9459',
  seriales: [],
  origenDatos: 'cimavet',
  empleado: 'x',
};
const salida = (o: Partial<Salida> = {}): Salida => ({
  id: 'd1',
  canal: 'presencial',
  conReceta: true,
  nombreFarmaco: 'CLAVUBAY 400 mg/100 mg',
  principioActivo: 'amoxicilina',
  forma: 'COMPRIMIDO',
  especie: 'Perros',
  fechaVenta: '2025-04-02',
  caducidad: '2027-05-31',
  lote: 'L1',
  cn: '570016',
  unidades: 1,
  unidadesTexto: '1 caja 10 comprimidos',
  fechaReceta: '2025-04-01',
  numeroReceta: 'R-1',
  veterinario: 'Vet Prueba',
  numColegiado: '28/1',
  clinica: 'Clínica',
  direccionVeterinario: 'Calle 1',
  propietario: null,
  tipoReceta: 'papel',
  plataforma: null,
  esSustitucion: false,
  forzado: false,
  defectosForzados: [],
  medicamentoPrescrito: null,
  autorizadoPor: null,
  empleado: 'x',
  metodoCaptura: 'camara',
  anulada: false,
  ...o,
});

describe('importar registros anteriores: lo que exporta la app se puede volver a importar', () => {
  it.each(['csv', 'xlsx'])('entradas en %s', async (formato) => {
    const t = tablaEntradas([entrada]);
    const bytes = formato === 'csv' ? new TextEncoder().encode(aCsv(t)) : new Uint8Array(await aXlsx([t]));
    const h = await leerHoja(bytes, `entradas.${formato}`);
    const a = analizarEntradas(h.cabecera, h.filas);
    expect(a.errores).toEqual([]);
    expect(a.filas).toEqual([
      {
        fila: 2,
        fecha: '2025-03-14',
        fechaRecepcion: '2025-03-15',
        distribuidor: 'Distribuidora de Prueba',
        albaran: 'ALB-1',
        nombreFarmaco: 'CLAVUBAY 400 mg/100 mg',
        principioActivo: 'amoxicilina',
        forma: 'COMPRIMIDO',
        cn: '570016',
        lote: 'L1',
        caducidad: '2027-05-31',
        unidades: 3,
        precioNetoCompra: '6.8500',
        ivaPct: '10',
        rePct: '1.4',
        precioCoste: '6.9459',
      },
    ]);
    // Columnas de trazabilidad de la app (empleado, origen…) se ignoran.
    expect(a.ignoradas).toEqual(expect.arrayContaining(['empleado', 'origen datos']));
  });

  it('salidas: «Todas las salidas» trae el tipo por fila; la plantilla A se importa eligiendo A', async () => {
    const todas = tablaTodasSalidas([
      salida(),
      salida({
        conReceta: false,
        numeroReceta: null,
        fechaReceta: null,
        veterinario: null,
        numColegiado: null,
      }),
    ]);
    const h1 = await leerHoja(new TextEncoder().encode(aCsv(todas)), 'todas.csv');
    const a1 = analizarSalidas(h1.cabecera, h1.filas, null);
    expect(a1.errores).toEqual([]);
    expect(a1.filas.map((f) => f.plantilla)).toEqual(['A', 'B']);
    expect(a1.filas[0]).toMatchObject({
      fecha: '2025-04-02',
      cn: '570016',
      unidades: 1,
      unidadesTexto: '1 caja 10 comprimidos',
      numeroReceta: 'R-1',
      veterinario: 'Vet Prueba',
    });
    const [tA] = tablasSalidas([salida()], 'A', { incluirPropietario: false, internas: 'ninguna' });
    const h2 = await leerHoja(new Uint8Array(await aXlsx([tA!])), 'a.xlsx');
    expect(analizarSalidas(h2.cabecera, h2.filas, null).errores[0]?.mensajes[0]).toMatch(
      /Indica la plantilla/,
    );
    expect(analizarSalidas(h2.cabecera, h2.filas, 'A').filas[0]).toMatchObject({
      plantilla: 'A',
      numColegiado: '28/1',
      clinica: 'Clínica',
    });
  });

  it('errores por fila y columnas obligatorias', () => {
    const cab = [
      'FECHA COMPRA',
      'NOMBRE DEL FÁRMACO',
      'UNIDADES',
      'DISTRIBUIDOR',
      'CÓDIGO NACIONAL',
      'CADUCIDAD',
      'PRECIO NETO COMPRA (sin IVA)',
    ];
    const a = analizarEntradas(cab, [
      ['31/02/2025', 'X', '0', '', '12AB', 'mañana', '1,2,3'],
      ['01/03/2025', 'Y', '2', 'Dist', '570016', '31/12/2026', '12,50'],
      [null, null, null, null, null, null, null],
    ]);
    expect(a.errores).toEqual([
      {
        fila: 2,
        mensajes: [
          'Fecha de compra no válida (usa dd/mm/aaaa)',
          'Caducidad no válida (usa dd/mm/aaaa)',
          'Falta el distribuidor',
          'Unidades no válidas (número entero de 1 o más)',
          'Código nacional no válido (6 o 7 cifras)',
          'Importe no válido en precio neto',
        ],
      },
    ]);
    expect(a.filas).toEqual([
      expect.objectContaining({
        fila: 3,
        nombreFarmaco: 'Y',
        precioNetoCompra: '12.50',
        caducidad: '2026-12-31',
      }),
    ]);
    expect(analizarEntradas(['LOTE'], []).errores[0]?.mensajes[0]).toMatch(
      /Faltan columnas obligatorias: NOMBRE DEL FÁRMACO, FECHA COMPRA, UNIDADES, DISTRIBUIDOR/,
    );
  });

  it.each([
    ['14/03/2025', '2025-03-14'],
    ['14-03-25', '2025-03-14'],
    ['2025-03-14', '2025-03-14'],
    ['29/02/2025', null],
    ['', null],
  ])('fecha %s → %s', (t, v) => expect(fechaDe(t)).toBe(v));

  it.each([
    ['12,50', '12.50'],
    ['1.234,5', '1234.5'],
    [12.5, '12.5'],
    ['12 €', '12'],
    ['doce', undefined],
    [null, null],
  ])('importe %s → %s', (t, v) => expect(importeDe(t as never)).toBe(v));
});

describe('importar retiradas anteriores (specs/018)', () => {
  const cab = [...COLUMNAS_RETIRADAS];
  const fila = (
    o: Partial<Record<(typeof COLUMNAS_RETIRADAS)[number], string | number | Date | null>> = {},
  ) =>
    cab.map(
      (c) =>
        ({
          FECHA: '03/10/2026',
          'CÓDIGO NACIONAL': '570016',
          LOTE: 'L1',
          CADUCIDAD: '30/11/2026',
          UNIDADES: 2,
          MOTIVO: 'Caducado',
          PROVEEDOR: null,
          'REFERENCIA ALERTA': null,
          NOTA: null,
          ...o,
        })[c] ?? null,
    );

  it('reconoce la plantilla y el motivo como código o como texto visible, en cualquier orden', () => {
    const a = analizarRetiradas([...cab].reverse(), [
      fila({ MOTIVO: 'DEVOLUCION_PROVEEDOR', PROVEEDOR: 'Distribuidora Uno' }).reverse(),
      fila({ MOTIVO: 'devolución a proveedor', CADUCIDAD: null }).reverse(),
    ]);
    expect(a.errores).toEqual([]);
    expect(a.ignoradas).toEqual([]);
    expect(a.filas.map((f) => [f.fila, f.fecha, f.motivo, f.caducidad, f.proveedor])).toEqual([
      [2, '2026-10-03', 'DEVOLUCION_PROVEEDOR', '2026-11-30', 'Distribuidora Uno'],
      [3, '2026-10-03', 'DEVOLUCION_PROVEEDOR', null, null],
    ]);
  });

  it('«Lo devolvió un cliente» es opcional y por defecto no (specs/030)', () => {
    const conColumna = (v: string | null) =>
      analizarRetiradas([...cab, 'Lo devolvió un cliente'], [[...fila({}), v]]);
    expect(analizarRetiradas(cab, [fila({})]).filas[0]!.devueltoPorCliente).toBe(false);
    for (const [v, esperado] of [
      ['Sí', true],
      ['SI', true],
      ['No', false],
      [null, false],
    ] as const)
      expect(conColumna(v).filas[0]!.devueltoPorCliente).toBe(esperado);
    expect(conColumna('quizá').errores[0]!.mensajes.join()).toMatch(/Sí o No/);
  });

  it('faltan columnas obligatorias → un solo error en la fila 1', () => {
    const a = analizarRetiradas(['FECHA', 'LOTE'], [['03/10/2026', 'L1']]);
    expect(a.errores).toEqual([
      { fila: 1, mensajes: ['Faltan columnas obligatorias: CÓDIGO NACIONAL, UNIDADES, MOTIVO'] },
    ]);
  });

  it.each<[string, Parameters<typeof fila>[0], RegExp]>([
    ['fecha no válida', { FECHA: '31/02/2026' }, /Fecha no válida/],
    ['unidades 0', { UNIDADES: 0 }, /Unidades no válidas/],
    ['unidades decimales', { UNIDADES: '1,5' }, /Unidades no válidas/],
    ['código nacional corto', { 'CÓDIGO NACIONAL': '123' }, /Código nacional no válido/],
    ['sin lote', { LOTE: null }, /Falta el lote/],
    ['caducidad imposible', { CADUCIDAD: '13/2027' }, /Caducidad no válida/],
    ['motivo desconocido', { MOTIVO: 'Regalo' }, /Motivo no reconocido: «Regalo»/],
    ['alerta sin referencia', { MOTIVO: 'Alerta sanitaria' }, /referencia de la alerta/],
    ['otro sin nota', { MOTIVO: 'OTRO' }, /nota es obligatoria/],
  ])('%s → error de la fila', (_n, o, msg) => {
    const a = analizarRetiradas(cab, [fila(o)]);
    expect(a.filas).toEqual([]);
    expect(a.errores[0]?.fila).toBe(2);
    expect(a.errores[0]?.mensajes.join(' ')).toMatch(msg);
  });

  it.each([
    ['11/2027', '2027-11'],
    ['00/11/2027', '2027-11'],
    ['2027-11', '2027-11'],
    ['2027-11-00', '2027-11'],
    ['30/11/2027', '2027-11-30'],
  ])('caducidad «%s» → %s', (txt, iso) => {
    expect(analizarRetiradas(cab, [fila({ CADUCIDAD: txt })]).filas[0]?.caducidad).toBe(iso);
  });

  it('agrupa por (FECHA, PROVEEDOR) sin distinguir mayúsculas ni tildes', () => {
    const g = agruparRetiradas(
      [
        { fecha: '2026-10-04', p: 'Uno' },
        { fecha: '2026-10-03', p: 'Distribución' },
        { fecha: '2026-10-03', p: 'DISTRIBUCION' },
        { fecha: '2026-10-03', p: null },
      ],
      (f) => f.p,
    );
    expect(g.map((x) => x.map((f) => f.p))).toEqual([['Distribución', 'DISTRIBUCION'], [null], ['Uno']]);
  });
});

describe('texto original de la especie (specs/037)', () => {
  it('al volver a importar una exportación se lee ESPECIE, no el texto original', async () => {
    const t = tablaTodasSalidas([salida({ especie: 'Perros', especieOriginal: 'CANINA' })]);
    const h = await leerHoja(new Uint8Array(await aXlsx([t])), 'x.xlsx');
    const r = analizarSalidas(h.cabecera, h.filas, null);
    expect(r.filas[0]!.especie).toBe('Perros');
    expect(r.ignoradas).toContain('especie texto original');
  });
});
