import { describe, expect, it } from 'vitest';
import {
  ajusteCierre,
  calcularInformeAnual,
  estadoLinea,
  exigeMotivo,
  existenciasConfirmadas,
  explicacionPropuesta,
  saldoLote,
  type MovimientoInforme,
} from '../src/informe-anual';

const mov = (o: Partial<MovimientoInforme>): MovimientoInforme => ({
  fecha: '2026-06-15',
  cn: '570016',
  lote: 'L1',
  tipo: 'entrada',
  unidades: 1,
  ...o,
});
const calcular = (movimientos: MovimientoInforme[], iniciales: number | null = 0) =>
  calcularInformeAnual({ anio: 2026, iniciales, movimientos });
const codigos = (movimientos: MovimientoInforme[]) => calcular(movimientos).avisos.map((a) => a.codigo);
const fraccion = (o: Partial<MovimientoInforme> = {}, serie: string | null = 'S1') =>
  mov({ tipo: 'salida', unidades: 1, fraccion: { serie }, ...o });

describe('calcularInformeAnual (specs/030)', () => {
  it('caso de la historia 1: 0, 150, 50, 100 y 11 no conformes', () => {
    const r = calcular([
      mov({ unidades: 150 }),
      mov({ tipo: 'salida', unidades: 40 }),
      mov({
        tipo: 'alta',
        motivo: 'DEVOLUCION_CLIENTE',
        dispensacion: { fecha: '2026-06-01', anulada: false },
      }),
      mov({ tipo: 'baja', motivo: 'CADUCADO', unidades: 3 }),
      mov({ tipo: 'baja', motivo: 'ROTURA', unidades: 2 }),
      mov({ tipo: 'baja', motivo: 'ALERTA_SANITARIA', unidades: 1 }),
      mov({ tipo: 'baja', motivo: 'DEVOLUCION_PROVEEDOR', unidades: 4 }),
    ]);
    expect(r.balance).toEqual({ iniciales: 0, entradas: 150, salidas: 50, total: 100 });
    expect(r.noConformes).toEqual({
      caducados: 3,
      rotos: 2,
      retiradosMercado: 1,
      devolucionesProveedor: 4,
      errorDispensacion: 1,
      total: 11,
    });
    expect(r.avisos).toEqual([]);
  });

  it('sin movimientos, todo a 0', () => {
    const r = calcular([]);
    expect(r.balance).toEqual({ iniciales: 0, entradas: 0, salidas: 0, total: 0 });
    expect(r.noConformes.total).toBe(0);
    expect(r.fraccionadas).toEqual({ entregas: 0, cajas: 0 });
  });

  it('sin existencias iniciales conocidas no hay total', () => {
    expect(calcular([mov({ unidades: 5 })], null).balance).toEqual({
      iniciales: null,
      entradas: 5,
      salidas: 0,
      total: null,
    });
  });

  it.each([
    ['entrada', { tipo: 'entrada' }, 3, 0, {}],
    ['salida', { tipo: 'salida' }, 0, 3, {}],
    ['caducado', { tipo: 'baja', motivo: 'CADUCADO' }, 0, 3, { caducados: 3 }],
    ['rotura', { tipo: 'baja', motivo: 'ROTURA' }, 0, 3, { rotos: 3 }],
    ['alerta', { tipo: 'baja', motivo: 'ALERTA_SANITARIA' }, 0, 3, { retiradosMercado: 3 }],
    ['a proveedor', { tipo: 'baja', motivo: 'DEVOLUCION_PROVEEDOR' }, 0, 3, { devolucionesProveedor: 3 }],
    ['robo', { tipo: 'baja', motivo: 'ROBO_PERDIDA' }, 0, 3, { roboPerdida: 3 }],
    ['otra baja', { tipo: 'baja', motivo: 'OTRO' }, 0, 3, { otros: 3 }],
    ['otra alta', { tipo: 'alta', motivo: 'OTRO' }, 3, 0, {}],
    ['revisión, baja', { tipo: 'baja', motivo: 'REVISION_INVENTARIO' }, 0, 0, { revSalidas: 3 }],
    ['revisión, alta', { tipo: 'alta', motivo: 'REVISION_LOTE' }, 0, 0, { revEntradas: 3 }],
    ['ya devuelta', { tipo: 'baja', motivo: 'CADUCADO', devueltoPorCliente: true }, 0, 0, {}],
  ] satisfies [string, Partial<MovimientoInforme>, number, number, Record<string, number>][])(
    'regla: %s',
    (_, m, entradas, salidas, otras) => {
      const plano = (r: ReturnType<typeof calcular>) => {
        const { total: _t, ...nc } = r.noConformes;
        return {
          entradas: r.balance.entradas,
          salidas: r.balance.salidas,
          ...nc,
          ...r.otrasSalidas,
          revEntradas: r.revisiones.entradas,
          revSalidas: r.revisiones.salidas,
        };
      };
      const cero = plano(calcular([]));
      const uno = mov({ unidades: 3, ...m });
      expect(plano(calcular([uno]))).toEqual({ ...cero, entradas, salidas, ...otras });
      // La anulación es lo mismo con el signo contrario.
      if (uno.tipo === 'baja' || uno.tipo === 'alta') {
        const anulada = mov({ ...uno, tipo: `anulacion_${uno.tipo}` });
        expect(plano(calcular([uno, anulada]))).toEqual(cero);
      }
    },
  );

  it.each([
    ['vigente, del mismo año', { fecha: '2026-01-01', anulada: false }, 0, 0],
    ['anulada', { fecha: '2026-01-01', anulada: true }, 0, 2],
    ['vigente, de un año anterior', { fecha: '2025-12-31', anulada: false }, 2, 2],
    ['sin indicar', null, 0, 0],
  ])('devolución de cliente de una dispensación %s', (_, dispensacion, entradas, salidas) => {
    const devolucion = mov({ tipo: 'alta', motivo: 'DEVOLUCION_CLIENTE', unidades: 2, dispensacion });
    const r = calcular([devolucion], 9);
    expect(r.balance).toMatchObject({ entradas, salidas });
    expect(r.noConformes).toMatchObject({ errorDispensacion: 2, total: 2 });
    expect(r.avisos).toEqual(dispensacion ? [] : [{ codigo: 'DEVOLUCIONES_SIN_DISPENSACION', cantidad: 1 }]);
    // Sustituida por otro motivo: ni cuenta ni avisa.
    const nada = calcular([devolucion, { ...devolucion, tipo: 'anulacion_alta' }]);
    expect(nada.noConformes.total).toBe(0);
    expect(nada.avisos).toEqual([]);
  });

  it('las entregas de una misma caja cuentan como una caja; otra serie u otro lote, aparte', () => {
    const r = calcular([
      mov({ unidades: 9 }),
      fraccion(),
      fraccion({ fecha: '2026-07-01', lote: ' l1 ' }),
      fraccion({}, 'S2'),
      fraccion({ lote: 'L2' }),
    ]);
    expect(r.fraccionadas).toEqual({ entregas: 4, cajas: 3 });
    expect(r.balance.salidas).toBe(3);
    expect(r.avisos).toEqual([]);
  });

  it('sin número de serie, cada entrega es una caja y se avisa', () => {
    const r = calcular([mov({ unidades: 9 }), fraccion({}, null), fraccion({}, null)]);
    expect(r.fraccionadas).toEqual({ entregas: 2, cajas: 2 });
    expect(r.avisos).toEqual([{ codigo: 'FRACCIONES_SIN_SERIE', cantidad: 2 }]);
  });

  it('una caja abierta el año anterior: 1 entrega y 0 cajas', () => {
    const r = calcular([fraccion({ fecha: '2026-01-02' }), fraccion({ fecha: '2025-12-30' })]);
    expect(r.fraccionadas).toEqual({ entregas: 1, cajas: 0 });
    expect(r.balance.salidas).toBe(0);
  });

  it('avisa si un lote con fracciones tiene también bajas, salvo que se anularan o ya constaran', () => {
    const baja = mov({ tipo: 'baja', motivo: 'CADUCADO' });
    const base = [mov({ unidades: 9 }), fraccion()];
    expect(calcular([...base, baja]).avisos).toEqual([{ codigo: 'FRACCIONES_CON_RETIRADA', cantidad: 1 }]);
    expect(codigos([...base, { ...baja, lote: 'L2' }])).toEqual([]);
    expect(codigos([...base, baja, { ...baja, tipo: 'anulacion_baja' }])).toEqual([]);
    expect(codigos([...base, { ...baja, devueltoPorCliente: true }])).toEqual([]);
  });

  it.each([
    ['1 caja 20 comprimidos', 1],
    ['2 envases', 2],
    ['3 CAJAS', 3],
    ['10 comprimidos', 1],
    ['4 jeringas', 1],
    ['10 sobres', 1],
    ['1 vial', 1],
    ['2,5 cajas', 1],
    ['una caja', 1],
  ])('cantidad en texto «%s» → %i', (unidadesTexto, salidas) => {
    const r = calcular([mov({ unidades: 9 }), mov({ tipo: 'salida', unidades: 0, unidadesTexto })]);
    expect(r.balance.salidas).toBe(salidas);
    expect(r.fraccionadas.entregas).toBe(0);
    expect(r.avisos).toEqual([{ codigo: 'CANTIDADES_EN_TEXTO', cantidad: 1 }]);
  });

  it('una retirada anulada otro año resta en el año de la anulación y se avisa de la cifra negativa', () => {
    const baja = mov({ tipo: 'baja', motivo: 'CADUCADO', unidades: 2, fecha: '2025-12-31' });
    const r = calcular([baja, { ...baja, tipo: 'anulacion_baja', fecha: '2026-01-01' }], 5);
    expect(r.balance).toEqual({ iniciales: 5, entradas: 0, salidas: -2, total: 7 });
    expect(r.noConformes).toMatchObject({ caducados: -2, total: -2 });
    expect(r.avisos).toEqual([{ codigo: 'CIFRA_NEGATIVA' }]);
  });

  it('un total negativo se muestra sin corregir', () => {
    const r = calcular([mov({ tipo: 'salida', unidades: 4 })]);
    expect(r.balance.total).toBe(-4);
    expect(r.avisos).toEqual([{ codigo: 'CIFRA_NEGATIVA' }]);
  });

  it('solo cuenta el año: el 31 de diciembre sí, el 1 de enero siguiente no', () => {
    const r = calcular([
      mov({ fecha: '2025-12-31' }),
      mov({ fecha: '2026-01-01', unidades: 10 }),
      mov({ fecha: '2026-12-31', unidades: 100 }),
      mov({ fecha: '2027-01-01', unidades: 1000 }),
    ]);
    expect(r.balance.entradas).toBe(110);
  });
});

describe('saldo y ajuste de un lote', () => {
  it('saldo de todos sus movimientos, con cada caja empezada una sola vez', () => {
    const movs = [
      mov({ unidades: 5, fecha: '2025-03-01' }),
      fraccion(),
      fraccion(),
      mov({ tipo: 'salida', unidades: 2 }),
    ];
    expect(saldoLote(movs)).toEqual({ saldo: 2, incompleto: false });
  });

  it.each([
    ['sin ninguna entrada', [mov({ tipo: 'alta', motivo: 'REVISION_LOTE' })], 0],
    ['negativo', [mov({}), mov({ tipo: 'salida', unidades: 3 })], -2],
  ])('incompleto: %s', (_, movs, saldo) => {
    expect(saldoLote(movs)).toEqual({ saldo, incompleto: true });
  });

  it('el ajuste son las salidas menos las entradas posteriores al 31 de diciembre', () => {
    expect(
      ajusteCierre(2026, [
        mov({ unidades: 50, fecha: '2026-12-31' }),
        mov({ tipo: 'salida', unidades: 3, fecha: '2027-01-01' }),
        mov({ unidades: 1, fecha: '2027-01-02' }),
      ]),
    ).toBe(2);
    // Una caja empezada en diciembre no vuelve a salir en enero.
    expect(ajusteCierre(2026, [fraccion({ fecha: '2026-12-30' }), fraccion({ fecha: '2027-01-02' })])).toBe(
      0,
    );
    expect(ajusteCierre(2026, [])).toBe(0);
  });
});

describe('confirmación de existencias (specs/030)', () => {
  const linea = {
    origen: 'siweb' as const,
    loteSiweb: 'L1' as string | null,
    caducidadSiweb: '2027-01-31' as string | null,
    unidadesSiweb: 10 as number | null,
    ajusteLista: 0,
    lote: 'l1 ',
    caducidad: '2027-01-31',
    unidades: 10,
    ajuste: 0,
  };
  it.each([
    ['coincide', {}, false],
    ['otra cantidad', { unidades: 9 }, true],
    ['lote añadido', { origen: 'manual' as const }, true],
    ['lote corregido', { lote: 'L2' }, true],
    ['caducidad corregida', { caducidad: '2027-02-28' }, true],
    ['lote y caducidad que Siweb360 no tiene', { loteSiweb: null, caducidadSiweb: null }, false],
    ['stock ilimitado', { unidadesSiweb: null }, true],
    ['una venta desde que se trajo la lista', { unidades: 9, ajuste: 1 }, false],
    ['la venta ya estaba en la lista', { unidadesSiweb: 8, ajusteLista: 2, unidades: 8, ajuste: 2 }, false],
    ['falta una además de la venta', { unidades: 8, ajuste: 1 }, true],
  ])('motivo obligatorio: %s → %s', (_, cambios, esperado) => {
    expect(exigeMotivo({ ...linea, ...cambios })).toBe(esperado);
  });

  it('8 contadas en enero tras 2 ventas son 10 a 31 de diciembre', () => {
    const ajuste = ajusteCierre(2026, [
      mov({ unidades: 10 }),
      mov({ tipo: 'salida', unidades: 2, fecha: '2027-01-02' }),
    ]);
    expect(8 + ajuste).toBe(10);
  });

  it.each([
    ['sin confirmar', { confirmadaAt: null }, 'sin_confirmar'],
    ['igual', {}, 'confirmada'],
    ['venta de enero registrada', { unidadesSiweb: 9, ajusteLista: 1 }, 'confirmada'],
    ['bajada sin registro', { unidadesSiweb: 9 }, 'por_revisar'],
    ['ya no es ilimitado', { referenciaConfirmada: null }, 'por_revisar'],
    ['sigue ilimitado', { unidadesSiweb: null, referenciaConfirmada: null }, 'confirmada'],
    ['no es un medicamento', { cn: null, unidadesSiweb: 3, noEsMedicamento: true }, 'confirmada'],
    ['no lo era, y después se relaciona con uno', { noEsMedicamento: true }, 'por_revisar'],
  ])('estado: %s → %s', (_, cambios, esperado) => {
    const l = {
      cn: '570016',
      unidadesSiweb: 10,
      ajusteLista: 0,
      confirmadaAt: '2027-01-03T10:00:00Z',
      referenciaConfirmada: 10,
      noEsMedicamento: false,
    };
    expect(estadoLinea({ ...l, ...cambios })).toBe(esperado);
  });

  const propuesta = {
    nombre: 'MED A',
    lote: 'L1',
    motivo: 'ROBO_PERDIDA' as const,
    nota: null,
    noEsMedicamento: false,
    unidadesCierre: 3,
    unidadesSiweb: 5,
    ajusteLista: 0,
  };
  it('lo que no es un medicamento no suma', () => {
    expect(
      existenciasConfirmadas([
        propuesta,
        { ...propuesta, noEsMedicamento: true },
        { ...propuesta, unidadesCierre: 10 },
      ]),
    ).toBe(13);
  });

  it('propone la explicación con los motivos de cada lote', () => {
    expect(explicacionPropuesta(0, [propuesta])).toBeNull();
    expect(explicacionPropuesta(null, [propuesta])).toBeNull();
    expect(explicacionPropuesta(-2, [propuesta, { ...propuesta, motivo: null }])).toBe(
      'Faltan 2 unidades.\nMED A, lote L1: 2 menos que en Siweb360 (Robo o pérdida).',
    );
    expect(
      explicacionPropuesta(2, [
        { ...propuesta, unidadesCierre: 7, motivo: 'OTRO' as const, nota: 'Caja traspapelada' },
      ]),
    ).toBe('Sobran 2 unidades.\nMED A, lote L1: 2 más que en Siweb360 (Caja traspapelada).');
    expect(explicacionPropuesta(-1, [])).toBe('Falta 1 unidad.');
    const larga = explicacionPropuesta(
      -2,
      Array.from({ length: 100 }, () => propuesta),
    )!;
    expect(larga.length).toBeLessThanOrEqual(2000);
    expect(larga).toMatch(/Y \d+ lotes más\.$/);
  });
});
