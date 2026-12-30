import { describe, expect, it } from 'vitest';
import { Recorrido, type AvisoTraza } from '@mmx/shared';
import {
  ILEGIBLE,
  destinatariosDe,
  tablaAvisar,
  tablasTrazabilidad,
  trazarRecorrido,
  type Baja,
  type Entrada,
  type JustificacionStock,
  type Salida,
} from '../src';

/** Recorrido de un lote (specs/022). Datos inventados. */
let n = 0;
const entrada = (o: Partial<Entrada> = {}): Entrada => ({
  recepcionId: `rec-${++n}`,
  distribuidor: 'Distribuidora Uno',
  albaran: 'ALB-1',
  fechaCompra: '2026-01-02',
  nombreFarmaco: 'MED',
  principioActivo: null,
  forma: null,
  cn: '570016',
  lote: 'AB12',
  caducidad: '2027-06-30',
  unidades: 10,
  precioNetoCompra: null,
  ivaPct: null,
  rePct: null,
  precioCoste: null,
  seriales: [],
  origenDatos: 'cimavet',
  empleado: 'ana',
  ...o,
});
const salida = (o: Partial<Salida> = {}): Salida => ({
  id: `sal-${++n}`,
  canal: 'presencial',
  conReceta: false,
  nombreFarmaco: 'MED',
  principioActivo: null,
  forma: null,
  especie: null,
  fechaVenta: '2026-02-01',
  caducidad: '2027-06-30',
  lote: 'AB12',
  cn: '570016',
  unidades: 1,
  fechaReceta: null,
  numeroReceta: null,
  veterinario: null,
  numColegiado: null,
  clinica: null,
  direccionVeterinario: null,
  propietario: null,
  tipoReceta: null,
  plataforma: null,
  esSustitucion: false,
  forzado: false,
  defectosForzados: [],
  medicamentoPrescrito: null,
  autorizadoPor: null,
  empleado: 'ana',
  metodoCaptura: 'scanner',
  anulada: false,
  ...o,
});
const baja = (o: Partial<Baja> = {}): Baja => ({
  fecha: '2026-03-01',
  tipo: 'BAJA',
  cn: '570016',
  nombre: 'MED',
  nregistro: null,
  lote: 'AB12',
  unidades: 1,
  motivo: 'Rotura',
  nota: 'nota libre',
  referencia: 'uuid-justificacion',
  orden: 0,
  empleado: 'ana',
  ...o,
});
const retirada = (o: Partial<Baja> = {}) =>
  baja({ motivo: 'Caducado', referencia: 'RET-2026-0001', retiradaId: 'ret-1', ...o });
const alta = (o: Partial<JustificacionStock> = {}): JustificacionStock => ({
  ...baja(),
  tipo: 'ALTA',
  motivo: 'Corrección de inventario',
  ...o,
});

interface Datos {
  entradas?: Entrada[];
  salidas?: Salida[];
  bajas?: Baja[];
  altas?: JustificacionStock[];
}
const trazar = (d: Datos, lote: string | null = 'AB12') => {
  const t = trazarRecorrido({ cn: '570016', lote, entradas: [], salidas: [], bajas: [], altas: [], ...d })!;
  // Invariantes de data-model.md, en todos los casos.
  const suma = (xs: { unidades: number }[]) => xs.reduce((s, x) => s + x.unidades, 0);
  const de = (...g: string[]) => suma(t.destinos.filter((x) => g.includes(x.grupo)));
  expect(suma(t.origenes)).toBe(t.totales.entradas);
  expect(de('con_receta', 'sin_receta_presencial', 'sin_receta_online')).toBe(t.totales.salidas);
  expect(de('retirada', 'otra_baja')).toBe(t.totales.bajas);
  expect(new Set(t.movimientos.map((m) => m.id)).size).toBe(t.movimientos.length);
  if (!lote)
    for (const k of ['entradas', 'altas', 'salidas', 'bajas'] as const)
      expect(t.lotes.reduce((x, l) => x + l.totales[k], 0)).toBe(t.totales[k]);
  Recorrido.omit({ registrosDesde: true, generado: true }).parse(t);
  return t;
};
const codigos = (a: AvisoTraza[]) => a.map((x) => x.codigo);

describe('trazarRecorrido: totales y saldo', () => {
  it.each<[string, Datos, number, object]>([
    [
      '10 − 2 con receta − 1 sin receta − 3 retiradas',
      {
        entradas: [entrada()],
        salidas: [salida({ conReceta: true, unidades: 2 }), salida()],
        bajas: [retirada({ unidades: 3 })],
      },
      4,
      { entradas: 10, salidas: 3, bajas: 3, altas: 0 },
    ],
    [
      'una venta anulada se ve y no suma',
      {
        entradas: [entrada()],
        salidas: [salida({ unidades: 2, anulada: true, fechaAnulacion: '2026-02-03' })],
      },
      10,
      { salidas: 0 },
    ],
    [
      'una retirada anulada resta en su grupo',
      {
        entradas: [entrada()],
        bajas: [
          retirada({ unidades: 3 }),
          retirada({ unidades: 3, tipo: 'ANULACIÓN BAJA' }),
          baja({ unidades: 1 }),
        ],
      },
      9,
      { bajas: 1 },
    ],
    [
      'las altas suman al saldo y no son un origen',
      {
        entradas: [entrada()],
        altas: [alta({ unidades: 4 }), alta({ unidades: 1 }), alta({ unidades: 1, tipo: 'ANULACIÓN ALTA' })],
      },
      14,
      { entradas: 10, altas: 4 },
    ],
    [
      'una fracción se señala y no suma',
      {
        entradas: [entrada()],
        salidas: [salida({ unidades: 0, unidadesTexto: '10 comprimidos' })],
      },
      10,
      { salidas: 0, conFracciones: true },
    ],
  ])('%s', (_n, d, saldo, totales) => {
    const t = trazar(d);
    expect(t.saldo).toBe(saldo);
    expect(t.totales).toMatchObject(totales);
  });

  it('destinos por grupo, solo los que tienen movimientos', () => {
    const t = trazar({
      entradas: [entrada()],
      salidas: [salida({ canal: 'online' }), salida({ conReceta: true, unidades: 2 })],
      bajas: [retirada({ unidades: 3 }), retirada({ unidades: 3, tipo: 'ANULACIÓN BAJA' })],
    });
    expect(t.destinos).toEqual([
      { grupo: 'con_receta', unidades: 2, movimientos: 1, conFracciones: false },
      { grupo: 'sin_receta_online', unidades: 1, movimientos: 1, conFracciones: false },
      { grupo: 'retirada', unidades: 0, movimientos: 2, conFracciones: false },
    ]);
  });
});

describe('trazarRecorrido: identidad del lote y orígenes', () => {
  it('sin distinguir mayúsculas ni espacios; un guion es otro lote', () => {
    const d = {
      entradas: [
        entrada(),
        entrada({ lote: ' ab12 ', unidades: 5 }),
        entrada({ lote: 'AB-12', unidades: 7 }),
      ],
    };
    const t = trazar(d);
    expect(t.totales.entradas).toBe(15);
    expect(t.escrituras).toEqual(['AB12', 'ab12']);
    expect(trazar(d, 'ab-12').totales.entradas).toBe(7);
  });

  it('dos proveedores son dos orígenes', () => {
    const t = trazar({
      entradas: [entrada(), entrada({ distribuidor: 'Distribuidora Dos', albaran: null, unidades: 4 })],
    });
    expect(t.origenes.map((o) => [o.proveedor, o.albaran, o.unidades])).toEqual([
      ['Distribuidora Uno', 'ALB-1', 10],
      ['Distribuidora Dos', null, 4],
    ]);
  });

  it('nulo si el medicamento no tiene ese lote', () => {
    const datos = { entradas: [entrada()], salidas: [], bajas: [], altas: [] };
    expect(trazarRecorrido({ cn: '570016', lote: 'OTRO', ...datos })).toBeNull();
  });

  it.each<[string, string[][], boolean]>([
    ['su serie está en una sola entrada', [['S1', 'S2'], ['S3']], true],
    ['la serie se repite en dos entradas', [['S1'], ['S1']], false],
    ['la serie no consta', [['S2'], []], false],
  ])('número de serie: %s', (_n, seriales, atribuida) => {
    const t = trazar({
      entradas: seriales.map((s) => entrada({ seriales: s })),
      salidas: [salida({ serie: 'S1' })],
    });
    const venta = t.movimientos.find((m) => m.grupo === 'sin_receta_presencial')!;
    expect(venta.entradaId).toBe(atribuida ? t.origenes[0]!.id : null);
  });

  it('una serie repetida en otro lote no impide atribuir', () => {
    const t = trazar({
      entradas: [entrada({ seriales: ['S1'] }), entrada({ lote: 'OTRO', seriales: ['S1'] })],
      salidas: [salida({ serie: 'S1' })],
    });
    expect(t.movimientos[1]!.entradaId).toBe(t.origenes[0]!.id);
  });
});

describe('trazarRecorrido: avisos', () => {
  it.each<[string, Datos, string[]]>([
    ['sin avisos', { entradas: [entrada()] }, []],
    ['sin entrada y saldo negativo a la vez', { salidas: [salida()] }, ['SIN_ENTRADA', 'SALDO_NEGATIVO']],
    ['solo un alta: sigue sin constar la entrada', { altas: [alta()] }, ['SIN_ENTRADA']],
    [
      'caducidades distintas',
      { entradas: [entrada(), entrada({ caducidad: '2028-01-31' })] },
      ['CADUCIDADES_DISTINTAS'],
    ],
    [
      'movimientos sin lote',
      { entradas: [entrada(), entrada({ lote: null })], salidas: [salida({ lote: ' ' })] },
      ['MOVIMIENTOS_SIN_LOTE'],
    ],
  ])('%s', (_n, d, esperado) => {
    expect(codigos(trazar(d).avisos)).toEqual(esperado);
  });

  it('llevan sus datos', () => {
    const t = trazar({
      entradas: [entrada({ unidades: 1 }), entrada({ lote: null })],
      salidas: [salida({ unidades: 3, caducidad: '2028-01-31' })],
    });
    expect(t.avisos).toEqual([
      { codigo: 'SALDO_NEGATIVO', unidades: 2 },
      { codigo: 'CADUCIDADES_DISTINTAS', caducidades: ['2027-06-30', '2028-01-31'] },
      { codigo: 'MOVIMIENTOS_SIN_LOTE', movimientos: 1 },
    ]);
  });
});

describe('trazarRecorrido: movimientos', () => {
  it('por fecha; el mismo día, primero las entradas', () => {
    const t = trazar({
      salidas: [salida({ fechaVenta: '2026-01-02' }), salida({ fechaVenta: '2026-01-01' })],
      bajas: [retirada({ fecha: '2026-01-02' })],
      entradas: [entrada()],
    });
    expect(t.movimientos.map((m) => [m.fecha, m.tipo])).toEqual([
      ['2026-01-01', 'salida_presencial'],
      ['2026-01-02', 'entrada'],
      ['2026-01-02', 'salida_presencial'],
      ['2026-01-02', 'baja'],
    ]);
  });

  it('una anulación va junto a su original aunque sea de otra fecha, con la fecha de cada una (FR-010)', () => {
    const t = trazar(
      {
        entradas: [entrada()],
        salidas: [salida({ fechaVenta: '2026-03-01' }), salida({ fechaVenta: '2026-03-05', lote: 'CD34' })],
        bajas: [
          retirada({ orden: 1, unidades: 2 }),
          retirada({ orden: 1, unidades: 2, tipo: 'ANULACIÓN BAJA', fecha: '2026-03-20' }),
          retirada({ orden: 2, unidades: 3 }),
          retirada({ orden: 2, unidades: 3, tipo: 'ANULACIÓN BAJA', fecha: '2026-03-20' }),
          baja({ fecha: '2026-03-02' }),
        ],
        altas: [
          alta({ fecha: '2026-03-02', unidades: 4 }),
          alta({ fecha: '2026-03-04', unidades: 4, tipo: 'ANULACIÓN ALTA' }),
        ],
      },
      null,
    );
    expect(t.movimientos.map((m) => [m.fecha, m.tipo, m.unidades])).toEqual([
      ['2026-01-02', 'entrada', 10],
      ['2026-03-01', 'salida_presencial', 1],
      ['2026-03-01', 'baja', 2],
      ['2026-03-20', 'anulacion_baja', 2],
      ['2026-03-01', 'baja', 3],
      ['2026-03-20', 'anulacion_baja', 3],
      ['2026-03-02', 'alta', 4],
      ['2026-03-04', 'anulacion_alta', 4],
      ['2026-03-02', 'baja', 1],
      ['2026-03-05', 'salida_presencial', 1],
    ]);
    // El lote más reciente es el de la anulación, aunque no sea su última fila.
    expect(t.lotes.map((l) => l.lote)).toEqual(['AB12', 'CD34']);
  });

  it('el día es el de Madrid', () => {
    const t = trazar({ salidas: [salida({ fechaVenta: new Date('2026-06-30T22:30:00Z') })] });
    expect(t.movimientos[0]!.fecha).toBe('2026-07-01');
  });

  it.each<[string, Datos, object]>([
    [
      'entrada',
      { entradas: [entrada({ recepcionId: 'r1' })] },
      {
        referencia: 'ALB-1',
        motivo: null,
        proveedor: 'Distribuidora Uno',
        documento: { tipo: 'recepcion', id: 'r1' },
      },
    ],
    [
      'entrada importada: sin documento',
      { entradas: [entrada({ origenDatos: 'importado' })] },
      { importado: true, documento: null },
    ],
    [
      'con receta',
      { salidas: [salida({ conReceta: true, numeroReceta: 'R-1', recetaId: 'x1', altaManual: true })] },
      { referencia: 'R-1', motivo: null, documento: { tipo: 'receta', id: 'x1' }, altaManual: true },
    ],
    ['sin receta', { salidas: [salida()] }, { referencia: null, motivo: null, documento: null }],
    [
      'con receta importada: sin documento',
      { salidas: [salida({ conReceta: true, numeroReceta: 'R-2', metodoCaptura: 'importado' })] },
      { referencia: 'R-2', importado: true, documento: null },
    ],
    [
      'sustitución',
      { salidas: [salida({ esSustitucion: true, medicamentoPrescrito: 'OTRO MED' })] },
      { prescrito: 'OTRO MED' },
    ],
    [
      'venta anulada',
      { salidas: [salida({ anulada: true, fechaAnulacion: new Date('2026-02-03T10:00:00Z') })] },
      { anulado: true, fechaAnulacion: '2026-02-03' },
    ],
    [
      'retirada',
      { bajas: [retirada({ proveedor: 'Distribuidora Uno' })] },
      {
        grupo: 'retirada',
        referencia: 'RET-2026-0001',
        motivo: 'Caducado',
        proveedor: 'Distribuidora Uno',
        documento: { tipo: 'retirada', id: 'ret-1' },
      },
    ],
    [
      'anulación de retirada',
      { bajas: [retirada({ tipo: 'ANULACIÓN BAJA' })] },
      { tipo: 'anulacion_baja', grupo: 'retirada', referencia: 'RET-2026-0001', motivo: 'Caducado' },
    ],
    [
      'retirada importada: sin documento',
      { bajas: [retirada({ origen: 'importado' })] },
      { grupo: 'retirada', importado: true, documento: null },
    ],
    [
      'otra baja',
      { bajas: [baja()] },
      { grupo: 'otra_baja', referencia: null, motivo: 'Rotura', documento: null, empleado: 'ana' },
    ],
    [
      'alta',
      { altas: [alta()] },
      { grupo: 'alta', tipo: 'alta', referencia: null, motivo: 'Corrección de inventario' },
    ],
  ])('%s', (_n, d, esperado) => {
    expect(trazar(d).movimientos[0]).toMatchObject(esperado);
  });

  it('nunca lleva propietario ni notas', () => {
    const t = trazar({
      salidas: [
        salida({
          propietario: { nombre: 'Persona Inventada', movil: '600111222', dni: 'X', direccion: 'Calle' },
        }),
      ],
      bajas: [baja()],
    });
    const texto = JSON.stringify(t);
    for (const dato of ['Persona Inventada', '600111222', 'nota libre']) expect(texto).not.toContain(dato);
  });
});

describe('tablasTrazabilidad: informe del lote', () => {
  const informe = (d: Datos) =>
    tablasTrazabilidad({
      ...trazar(d),
      registrosDesde: '2021-03-01',
      generado: { at: '2026-03-10T09:30:00.000Z', por: 'Ana Inventada' },
    });
  const hoja = (d: Datos, nombre: string) => {
    const t = informe(d).find((x) => x.nombre === nombre)!;
    return t.filas.map((f) => Object.fromEntries(t.columnas.map((c, i) => [c, f[i]])));
  };

  it('cuatro hojas y todas las filas con sus columnas', () => {
    const tablas = informe({ entradas: [entrada()], salidas: [salida()], bajas: [baja()] });
    expect(tablas.map((t) => t.nombre)).toEqual(['Resumen', 'Entradas', 'Salidas', 'Bajas']);
    for (const t of tablas) for (const f of t.filas) expect(f).toHaveLength(t.columnas.length);
  });

  it('el resumen lleva identificación, totales, avisos y quién y cuándo lo generó', () => {
    const t = informe({ salidas: [salida({ unidades: 2 })], bajas: [baja({ caducidad: '2028-01-31' })] });
    expect(t[0]!.filas).toEqual([
      ['Medicamento', 'MED'],
      ['Código nacional', '570016'],
      ['Lote', 'AB12'],
      ['Caducidad', '30/06/2027, 31/01/2028'],
      ['Entradas (envases)', 0],
      ['Altas justificadas (envases)', 0],
      ['Salidas (envases)', 2],
      ['Bajas (envases)', 1],
      ['Saldo según los registros (no es el stock actual)', -3],
      [
        'Aviso',
        'No consta la entrada en los registros conservados. No se puede saber de qué proveedor vino.',
      ],
      ['Aviso', 'Han salido 3 envases más de los que constan como entrados.'],
      ['Aviso', 'Este lote aparece con caducidades distintas: 30/06/2027, 31/01/2028.'],
      ['Registros conservados desde', '01/03/2021'],
      ['Generado por', 'Ana Inventada'],
      ['Generado el', '10/03/2026 10:30'],
    ]);
  });

  it('entradas: proveedor y albarán; las altas van en la misma hoja', () => {
    const filas = hoja({ entradas: [entrada()], altas: [alta()] }, 'Entradas');
    expect(filas).toMatchObject([
      {
        FECHA: '02/01/2026',
        MOVIMIENTO: 'Entrada',
        UNIDADES: 10,
        'PROVEEDOR O MOTIVO': 'Distribuidora Uno',
        REFERENCIA: 'ALB-1',
      },
      { MOVIMIENTO: 'Alta justificada', 'PROVEEDOR O MOTIVO': 'Corrección de inventario' },
    ]);
  });

  it.each<[string, Partial<Entrada>, string]>([
    ['con albarán', {}, 'el albarán ALB-1 de Distribuidora Uno'],
    ['sin albarán', { albaran: null }, 'la entrada del 02/01/2026 de Distribuidora Uno'],
  ])('salidas: de qué entrada salió el envase, %s', (_n, e, esperado) => {
    const d = {
      entradas: [entrada({ seriales: ['S1'], ...e })],
      salidas: [salida({ serie: 'S1' }), salida()],
    };
    expect(hoja(d, 'Salidas').map((f) => f['ENTRÓ CON'])).toEqual([esperado, null]);
  });

  it('una entrega registrada con posterioridad lleva su marca', () => {
    const d = { salidas: [salida({ conReceta: true, altaManual: true }), salida({ conReceta: true })] };
    expect(hoja(d, 'Salidas').map((f) => f.MOVIMIENTO)).toEqual([
      'Salida con receta · registrada después de la entrega',
      'Salida con receta',
    ]);
  });

  it('una salida anulada sale marcada, con su fecha, y sin contar en el total', () => {
    const d = { salidas: [salida({ anulada: true, fechaAnulacion: '2026-02-03', unidades: 5 }), salida()] };
    expect(hoja(d, 'Salidas').map((f) => f.ANULADA)).toEqual(['Sí, el 03/02/2026', 'No']);
    expect(informe(d)[0]!.filas).toContainEqual(['Salidas (envases)', 1]);
  });

  it('anulación de una retirada: en la hoja de bajas y con su nombre', () => {
    const d = { bajas: [retirada(), retirada({ tipo: 'ANULACIÓN BAJA' })] };
    expect(hoja(d, 'Bajas')).toMatchObject([
      { MOVIMIENTO: 'Retirada', REFERENCIA: 'RET-2026-0001' },
      { MOVIMIENTO: 'Anulación de retirada' },
    ]);
  });

  it('fracciones y sustitución, como en la pantalla', () => {
    const d = {
      salidas: [
        salida({ unidades: 0, unidadesTexto: '1/2', esSustitucion: true, medicamentoPrescrito: 'OTRO MED' }),
      ],
    };
    expect(hoja(d, 'Salidas')[0]).toMatchObject({ UNIDADES: '1/2', 'SE RECETÓ': 'OTRO MED' });
    expect(informe(d)[0]!.filas.map((f) => f[1])).toContain('0 y envases fraccionados');
  });

  it('incluye un movimiento de hace 4 años y 11 meses (FR-024)', () => {
    expect(hoja({ entradas: [entrada({ fechaCompra: '2021-04-10' })] }, 'Entradas')[0]!.FECHA).toBe(
      '10/04/2021',
    );
  });
});

describe('trazarRecorrido sin lote: todo el medicamento (FR-007b)', () => {
  const d: Datos = {
    entradas: [
      entrada(),
      entrada({ lote: 'CD34', caducidad: '2028-01-31', unidades: 5 }),
      entrada({ lote: null, caducidad: null, unidades: 4, origenDatos: 'importado' }),
    ],
    salidas: [
      salida({ lote: 'ab12 ', unidades: 2 }),
      salida({ lote: 'SIN-ENTRADA', fechaVenta: '2026-05-01' }),
      salida({ lote: ' ', caducidad: null, unidades: 3 }),
    ],
    bajas: [retirada({ lote: 'CD34' })],
  };

  it('suma todos los lotes y los movimientos que no lo tienen', () => {
    const t = trazar(d, null);
    expect(t).toMatchObject({ lote: null, escrituras: [], saldo: 12 });
    expect(t.movimientos).toHaveLength(7);
    expect(t.movimientos.filter((m) => m.lote === null)).toHaveLength(2);
  });

  it('resume cada lote, el más reciente primero y los que no lo tienen al final', () => {
    expect(trazar(d, null).lotes).toMatchObject([
      { lote: 'SIN-ENTRADA', saldo: -1, totales: { entradas: 0, salidas: 1 } },
      { lote: 'CD34', caducidades: ['2028-01-31'], saldo: 4 },
      { lote: 'AB12', caducidades: ['2027-06-30'], saldo: 8 },
      { lote: null, caducidades: [], saldo: 1 },
    ]);
  });

  it('cada lote da lo mismo que su propio recorrido', () => {
    for (const l of trazar(d, null).lotes.filter((x) => x.lote)) {
      const { totales, saldo } = trazar(d, l.lote);
      expect(l).toMatchObject({ totales, saldo });
    }
  });

  it('no avisa de caducidades distintas ni de movimientos sin lote: la tabla de lotes ya lo muestra', () => {
    expect(codigos(trazar(d, null).avisos)).toEqual([]);
    expect(codigos(trazar({ salidas: [salida({ lote: '' })] }, null).avisos)).toEqual([
      'SIN_ENTRADA',
      'SALDO_NEGATIVO',
    ]);
  });

  it('el recorrido de un lote no lleva resumen por lotes', () => {
    expect(trazar(d).lotes).toEqual([]);
  });

  it('sin ningún movimiento, nada', () => {
    const vacio = { entradas: [], salidas: [], bajas: [], altas: [] };
    expect(trazarRecorrido({ cn: '570016', lote: null, ...vacio })).toBeNull();
  });

  it('el informe añade la hoja Lotes', () => {
    const tablas = tablasTrazabilidad({
      ...trazar(d, null),
      registrosDesde: null,
      generado: { at: '2026-03-10T09:30:00.000Z', por: 'Ana Inventada' },
    });
    expect(tablas.map((t) => t.nombre)).toEqual(['Resumen', 'Lotes', 'Entradas', 'Salidas', 'Bajas']);
    expect(tablas[0]!.filas).toContainEqual(['Lote', 'Todos']);
    expect(tablas[1]!.columnas).toEqual([
      'LOTE',
      'CADUCIDAD',
      'ENTRADAS',
      'ALTAS',
      'SALIDAS',
      'BAJAS',
      'SALDO',
      'AVISO',
    ]);
    expect(tablas[1]!.filas[0]).toEqual([
      'SIN-ENTRADA',
      '30/06/2027',
      0,
      0,
      1,
      0,
      -1,
      'No consta la entrada',
    ]);
    expect(tablas[1]!.filas.at(-1)).toEqual(['Sin lote', '', 4, 0, 3, 0, 1, '']);
  });

  it('la hoja Lotes señala los envases fraccionados', () => {
    const tablas = tablasTrazabilidad({
      ...trazar({ entradas: [entrada()], salidas: [salida({ unidades: 0, unidadesTexto: '1/2' })] }, null),
      registrosDesde: null,
      generado: { at: '2026-03-10T09:30:00.000Z', por: 'Ana Inventada' },
    });
    expect(tablas[1]!.filas[0]![4]).toBe('0 y envases fraccionados');
  });
});

/** Persona destinataria (specs/036). */
const persona = (o: Partial<NonNullable<Salida['propietario']>> = {}) => ({
  nombre: 'Persona Inventada',
  movil: '600111222',
  dni: '****5678Z',
  direccion: 'Calle Inventada 1',
  ...o,
});
const VACIO = { nombre: null, movil: null, dni: null, direccion: null };

describe('destinatariosDe', () => {
  const de = (salidas: Salida[], resto: Datos = {}) =>
    destinatariosDe(trazar({ salidas, ...resto }).movimientos, salidas);
  const receta = { conReceta: true };

  it.each<[string, Partial<Salida>, object | undefined, boolean]>([
    [
      'con receta: teléfono y sin dirección',
      { ...receta, propietario: persona() },
      { nombre: 'Persona Inventada', telefono: '600111222', direccion: null, rega: null, borrable: false },
      true,
    ],
    ['online', { canal: 'online', propietario: persona() }, { telefono: '600111222', borrable: false }, true],
    ['tienda sin datos', {}, undefined, false],
    ['tienda con contacto', { propietario: persona() }, { telefono: '600111222', borrable: true }, true],
    [
      'tienda, solo el documento de antes: se puede borrar',
      { propietario: { ...VACIO, dni: '****5678Z' } },
      { nombre: null, telefono: null, direccion: null, borrable: true },
      false,
    ],
    ['importada', { metodoCaptura: 'importado', propietario: persona() }, { borrable: false }, true],
    [
      'solo dirección',
      { ...receta, propietario: persona({ movil: null }) },
      { telefono: null, direccion: 'Calle Inventada 1' },
      true,
    ],
    [
      'solo nombre',
      { ...receta, propietario: { ...VACIO, nombre: 'Persona Inventada' } },
      { nombre: 'Persona Inventada', telefono: null, direccion: null },
      false,
    ],
    ['solo el código REGA', { ...receta, rega: 'ES123' }, { nombre: null, rega: 'ES123' }, false],
    [
      'teléfono dañado: se dice, y se da la dirección',
      { ...receta, propietario: persona({ movil: ILEGIBLE }) },
      { telefono: ILEGIBLE, direccion: 'Calle Inventada 1' },
      true,
    ],
    [
      'todo dañado',
      { ...receta, propietario: persona({ nombre: ILEGIBLE, movil: ILEGIBLE, direccion: ILEGIBLE }) },
      { nombre: ILEGIBLE },
      false,
    ],
  ])('%s', (_n, o, esperado, localizable) => {
    const s = salida(o);
    const r = de([s]);
    if (esperado) expect(r.destinatarios[s.id]).toMatchObject(esperado);
    else expect(r.destinatarios).toEqual({});
    expect([r.localizables.entregas, r.sinLocalizar.entregas]).toEqual(localizable ? [1, 0] : [0, 1]);
    expect(JSON.stringify(r)).not.toMatch(/dni|5678Z/);
  });

  it('cuentan todas las entregas vigentes del lote, y nada más (SC-003)', () => {
    const anulada = salida({ propietario: persona(), anulada: true, unidades: 7 });
    const otroLote = salida({ lote: 'ZZ99', propietario: persona() });
    const salidas = [
      salida({ ...receta, unidades: 2, propietario: persona() }),
      salida({ ...receta, unidades: 0, unidadesTexto: '1/2', propietario: persona(), lote: ' ab12 ' }),
      salida(),
      anulada,
      otroLote,
    ];
    const r = de(salidas, { entradas: [entrada()], bajas: [baja(), retirada()] });
    expect(r.localizables).toEqual({ entregas: 2, unidades: 2, conFracciones: true });
    expect(r.sinLocalizar).toEqual({ entregas: 1, unidades: 1, conFracciones: false });
    expect(r.destinatarios).toHaveProperty(anulada.id);
    expect(r.destinatarios).not.toHaveProperty(otroLote.id);
  });
});

describe('lista e informe con destinatarios', () => {
  const salidas = [
    salida({ conReceta: true, numeroReceta: 'R-1', unidades: 2, propietario: persona(), rega: 'ES123' }),
    salida({ canal: 'online', fechaVenta: '2026-02-02', propietario: persona() }),
    salida({ fechaVenta: '2026-02-03' }),
    salida({ fechaVenta: '2026-02-04', propietario: persona({ nombre: 'Anulada' }), anulada: true }),
  ];
  const r = {
    ...trazar({ entradas: [entrada()], salidas, bajas: [baja()] }),
    registrosDesde: null,
    generado: { at: '2026-03-10T09:30:00.000Z', por: 'Ana Inventada' },
  };
  const { destinatarios } = destinatariosDe(r.movimientos, salidas);

  it('la lista lleva las vigentes, con y sin contacto, y una fila por entrega', () => {
    const t = tablaAvisar(r.movimientos, destinatarios);
    expect(t.columnas).toEqual([
      'FECHA',
      'UNIDADES',
      'REFERENCIA',
      'MOVIMIENTO',
      'NOMBRE',
      'TELÉFONO',
      'DIRECCIÓN',
      'CÓDIGO REGA',
      'CONTACTO',
    ]);
    expect(t.filas).toEqual([
      ['01/02/2026', 2, 'R-1', 'Salida con receta', 'Persona Inventada', '600111222', null, 'ES123', 'Sí'],
      [
        '02/02/2026',
        1,
        null,
        'Salida sin receta (online)',
        'Persona Inventada',
        '600111222',
        null,
        null,
        'Sí',
      ],
      [
        '03/02/2026',
        1,
        null,
        'Salida sin receta (presencial)',
        'Persona no identificada',
        null,
        null,
        null,
        'Sin datos de contacto',
      ],
    ]);
  });

  it('el informe solo los lleva si se piden, en las últimas columnas de «Salidas»', () => {
    const sin = tablasTrazabilidad(r);
    const con = tablasTrazabilidad(r, destinatarios);
    expect(JSON.stringify(sin)).not.toMatch(/Persona|600111222|personales/);
    const salidasCon = con.find((t) => t.nombre === 'Salidas')!;
    const salidasSin = sin.find((t) => t.nombre === 'Salidas')!;
    expect(salidasCon.columnas).toEqual([...salidasSin.columnas, 'DESTINATARIO', 'CONTACTO', 'CÓDIGO REGA']);
    expect(salidasCon.filas[0]!.slice(-3)).toEqual(['Persona Inventada', '600111222', 'ES123']);
    expect(salidasCon.filas[2]!.slice(-3)).toEqual([
      'Persona no identificada',
      'Sin datos de contacto',
      null,
    ]);
    expect(con[0]!.filas).toContainEqual(['Aviso', 'Contiene datos personales']);
    expect(con[1]).toEqual(sin[1]);
  });
});
