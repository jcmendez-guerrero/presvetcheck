import { describe, expect, it } from 'vitest';
import { Actividad, MovimientosAnalisis } from '@mmx/shared';
import {
  agregarActividad,
  agregarMovimientos,
  clasificar,
  huella,
  periodoAnterior,
  tramos,
  type MovimientoStock,
  type SalidaAnalisis,
} from '../src';

/** Panel de análisis (specs/026): reglas de recuento. Datos inventados. */
const P = { desde: '2026-11-01', hasta: '2026-11-30' };
let n = 0;
const salida = (o: Partial<SalidaAnalisis> = {}): SalidaAnalisis => {
  const dispensado = o.dispensado ?? { cn: '570016', nombre: 'Clavubay' };
  return {
    id: `s${++n}`,
    fecha: '2026-11-10',
    recetaId: `r${n}`,
    tipo: 'receta',
    dispensado,
    prescrito: dispensado,
    antibiotico: false,
    lote: 'L1',
    serie: null,
    envases: 1,
    cantidadTexto: null,
    fraccion: false,
    sustitucion: false,
    especie: 'Perro',
    ...o,
  };
};
const venta = (o: Partial<SalidaAnalisis> = {}) => salida({ recetaId: null, tipo: 'presencial', ...o });
const A = { cn: '111111', nombre: 'Medicamento A' };
const B = { cn: '222222', nombre: 'Medicamento B' };
const act = (filas: SalidaAnalisis[], filtros = {}, p = P) => {
  const r = agregarActividad(filas, p, filtros);
  // La respuesta cumple siempre el esquema cerrado.
  Actividad.parse({ generadoAt: 'x', ...r });
  return r;
};
const valores = (c: { filas: { nombre: string; valor: number }[] }) =>
  c.filas.map((f) => [f.nombre, f.valor] as const);

describe('utilidades', () => {
  it('huella: estable, de 16 hexadecimales y sin el texto', () => {
    expect(huella('Ana Vet', '28/1')).toBe(huella('Ana Vet', '28/1'));
    expect(huella('Ana Vet', '28/1')).toMatch(/^[0-9a-f]{16}$/);
    expect(huella('ab', 'c')).not.toBe(huella('a', 'bc'));
  });

  it('clasificar: valor, nombre, «Sin identificar» aparte y porcentaje sobre el total', () => {
    const r = clasificar([
      { clave: 'b', nombre: 'Beta', valor: 2 },
      { clave: null, nombre: '', valor: 4 },
      { clave: 'a', nombre: 'Álfa', valor: 2 },
      { clave: 'c', nombre: 'Cero', valor: 0 },
    ]);
    expect(r.filas.map((f) => [f.nombre, f.porcentaje])).toEqual([
      ['Álfa', 25],
      ['Beta', 25],
    ]);
    expect(r.sinIdentificar).toEqual({ valor: 4, porcentaje: 50 });
    expect(clasificar([])).toEqual({ filas: [], sinIdentificar: null });
  });

  it.each([
    ['2026-11-01', '2026-11-30', '2026-10-02', '2026-10-31'],
    ['2024-03-01', '2024-03-31', '2024-01-30', '2024-02-29'],
    ['2026-03-01', '2026-03-01', '2026-02-28', '2026-02-28'],
  ])('periodoAnterior %s..%s → %s..%s', (desde, hasta, d, h) => {
    expect(periodoAnterior({ desde, hasta })).toEqual({ desde: d, hasta: h });
  });

  it.each([
    ['31 días', '2026-10-01', '2026-10-31', 'dia', 31, '2026-10-01'],
    ['32 días, desde el lunes', '2026-10-01', '2026-11-01', 'semana', 5, '2026-09-28'],
    ['182 días', '2026-01-01', '2026-07-01', 'semana', 27, '2025-12-29'],
    ['183 días', '2026-01-01', '2026-07-02', 'mes', 7, '2026-01-01'],
  ])('tramos: %s', (_n, desde, hasta, granularidad, total, primero) => {
    const t = tramos({ desde, hasta });
    expect(t.granularidad).toBe(granularidad);
    expect(t.inicios).toHaveLength(total);
    expect(t.inicios[0]).toBe(primero);
  });
});

describe('actividad y medicamentos (US1)', () => {
  it('sustitución: A suma en recetados y B en dispensados', () => {
    const r = act([salida({ prescrito: A, dispensado: B, sustitucion: true, envases: 3 })]);
    expect(valores(r.masRecetados)).toEqual([['Medicamento A', 1]]);
    expect(valores(r.masDispensados)).toEqual([['Medicamento B', 3]]);
    expect(r.sustituciones).toEqual({ si: 1, total: 1, sinClasificar: 0 });
  });

  it('receta con dos medicamentos y dos entregas: una receta, en el tramo de la primera', () => {
    const r = act([
      salida({ recetaId: 'x', fecha: '2026-11-20', dispensado: A }),
      salida({ recetaId: 'x', fecha: '2026-11-05', dispensado: A }),
      salida({ recetaId: 'x', fecha: '2026-11-05', dispensado: B }),
    ]);
    expect(r.cifras.recetas.actual).toBe(1);
    expect(r.evolucion.filter((t) => t.recetas)).toEqual([{ tramo: '2026-11-05', recetas: 1, envases: 2 }]);
    expect(r.evolucion).toHaveLength(30);
    expect(valores(r.masRecetados)).toEqual([
      ['Medicamento A', 1],
      ['Medicamento B', 1],
    ]);
    expect(r.masRecetados.filas.map((f) => [f.porcentaje, f.acumulado])).toEqual([
      [50, 50],
      [50, 100],
    ]);
  });

  it('una receta entregada antes del periodo cuenta en su primera entrega dentro del periodo', () => {
    const r = act([
      salida({ recetaId: 'x', fecha: '2026-10-30' }),
      salida({ recetaId: 'x', fecha: '2026-11-04' }),
    ]);
    expect(r.cifras.recetas).toEqual({ actual: 1, anterior: 1 });
    expect(r.evolucion.find((t) => t.recetas)?.tramo).toBe('2026-11-04');
  });

  it('fracción y cantidad en texto: la receta cuenta, los envases no, y se dice cuántas son', () => {
    const r = act([
      salida({ envases: 0, fraccion: true }),
      salida({ envases: null, sustitucion: null }),
      salida({ envases: null, sustitucion: null, fecha: '2026-10-15' }),
    ]);
    expect(r.cifras).toMatchObject({
      recetas: { actual: 2, anterior: 1 },
      envasesDispensados: { actual: 0, anterior: 0 },
      fracciones: 1,
      sinEnvases: { actual: 1, anterior: 1 },
    });
    expect(r.masDispensados.filas).toEqual([]);
  });

  it('sin código nacional: se agrupa por nombre', () => {
    const r = act([
      salida({ dispensado: { cn: null, nombre: 'Fármaco  Ñ' } }),
      salida({ dispensado: { cn: null, nombre: 'FARMACO Ñ' } }),
      salida({ dispensado: { cn: null, nombre: 'FARMACO Ñ' } }),
    ]);
    expect(r.masRecetados.filas).toHaveLength(1);
    expect(r.masRecetados.filas[0]).toMatchObject({ cn: null, nombre: 'FARMACO Ñ', valor: 3 });
  });

  it('empate: orden alfabético', () => {
    const r = act([salida({ dispensado: B }), salida({ dispensado: A })]);
    expect(valores(r.masRecetados).map((x) => x[0])).toEqual(['Medicamento A', 'Medicamento B']);
  });

  it('antibióticos: sí con una línea, sin clasificar si ninguna lo es y alguna no se conoce', () => {
    const r = act([
      salida({ recetaId: 'si', antibiotico: true }),
      salida({ recetaId: 'si', antibiotico: null }),
      salida({ recetaId: 'no' }),
      salida({ recetaId: 'nose', antibiotico: null }),
      salida({ recetaId: 'nose', antibiotico: false }),
      venta({ antibiotico: true }),
    ]);
    expect(r.antibioticos).toEqual({ si: 1, total: 2, sinClasificar: 1 });
  });

  it('las importadas no cuentan en el porcentaje de sustitución', () => {
    const r = act([salida({ sustitucion: true }), salida(), salida({ sustitucion: null })]);
    expect(r.sustituciones).toEqual({ si: 1, total: 2, sinClasificar: 1 });
  });

  it('filtro de medicamento: prescrito o dispensado; las opciones no cambian', () => {
    const filas = [salida({ prescrito: A, dispensado: B }), salida({ dispensado: B }), venta()];
    expect(act(filas, { medicamento: '111111' }).cifras.recetas.actual).toBe(1);
    const r = act(filas, { medicamento: '222222' });
    expect(r.cifras.recetas.actual).toBe(2);
    expect(r.opciones.medicamentos.map((o) => o.nombre)).toEqual([
      'Clavubay',
      'Medicamento A',
      'Medicamento B',
    ]);
  });

  it('filtro de medicamento con el código de siete cifras', () => {
    expect(act([salida({ dispensado: A })], { medicamento: '1111119' }).cifras.recetas.actual).toBe(1);
  });

  it('filtro de tipo de salida', () => {
    const filas = [salida(), venta({ envases: 2 }), venta({ tipo: 'online', envases: 5 })];
    expect(act(filas, { tipo: 'online' }).cifras.envasesDispensados.actual).toBe(5);
    expect(act(filas, { tipo: 'receta' }).cifras.envasesDispensados.actual).toBe(1);
  });

  it('anterior: nulo sin datos, cero si es el filtro el que no deja ninguno', () => {
    expect(act([salida()]).cifras.recetas).toEqual({ actual: 1, anterior: null });
    const filas = [salida({ dispensado: A }), salida({ dispensado: B, fecha: '2026-10-15' })];
    expect(act(filas, { medicamento: '111111' }).cifras.recetas).toEqual({ actual: 1, anterior: 0 });
  });

  it('periodo vacío y filtro sin datos: ceros, sin error', () => {
    const r = act([], { especie: huella('especie', 'nada') });
    expect(r.cifras.recetas).toEqual({ actual: 0, anterior: null });
    expect(r.masRecetados).toEqual({
      filas: [],
      sinIdentificar: null,
      agrupadas: null,
      cobertura: null,
    });
    expect(r.especies.cobertura).toBeNull();
  });
});

describe('especies (US3)', () => {
  it('solo recetas, sin distinguir la grafía, y sin especie aparte', () => {
    const r = act([
      salida(),
      salida({ especie: 'PERRO ' }),
      salida({ especie: 'perro' }),
      salida({ especie: 'Gato' }),
      salida({ especie: null }),
      venta({ especie: 'Perro, Gato, Conejo' }),
    ]);
    expect(r.especies.filas.map((f) => [f.valor, f.porcentaje])).toEqual([
      [3, 60],
      [1, 20],
    ]);
    expect(r.especies).toMatchObject({ sinIdentificar: { valor: 1, porcentaje: 20 }, cobertura: 80 });
  });

  it('el filtro cambia los recetados y deja fuera las ventas sin receta', () => {
    const filas = [
      salida({ especie: 'Gato', dispensado: A }),
      salida({ dispensado: B }),
      venta({ especie: 'Gato' }),
    ];
    const gato = act(filas).especies.filas.find((f) => f.nombre === 'Gato')!.clave;
    const r = act(filas, { especie: gato });
    expect(valores(r.masRecetados)).toEqual([['Medicamento A', 1]]);
    expect(r.cifras.envasesDispensados.actual).toBe(1);
  });
});

describe('entradas, salidas y retiradas (US5)', () => {
  const mov = (
    medicamento: MovimientoStock['medicamento'],
    envases: number,
    grupo: string,
    fecha = '2026-11-10',
  ) => ({ fecha, medicamento, envases, grupo });
  const movs = (
    o: {
      entradas?: MovimientoStock[];
      bajas?: MovimientoStock[];
      salidas?: SalidaAnalisis[];
      salidasAntes?: boolean;
    },
    filtro?: string,
  ) => {
    const r = agregarMovimientos(
      {
        entradas: o.entradas ?? [],
        bajas: o.bajas ?? [],
        dispensados: (o.salidas ?? []).map((s) => ({
          medicamento: s.dispensado,
          envases: s.envases ?? 0,
          sinEnvases: s.envases === null ? 1 : 0,
        })),
        salidasAntes: o.salidasAntes ?? false,
      },
      P,
      filtro ? { medicamento: filtro } : {},
    );
    MovimientosAnalisis.parse({ generadoAt: 'x', ...r });
    return r;
  };
  const C = { cn: '333333', nombre: 'Medicamento C' };

  it('baja sin nombre en el catálogo: nunca una fila en blanco', () => {
    const sinNombre = (cn: string) => mov({ cn, nombre: '' }, 1, 'Caducado');
    const r = movs({
      entradas: [mov({ cn: '570016', nombre: 'Clavubay' }, 1, 'Distribuidor')],
      bajas: [sinNombre('570016'), sinNombre('570099'), sinNombre('')],
    });
    expect(r.porMedicamento.map((m) => m.nombre).sort()).toEqual(['570099', 'Clavubay', 'Sin nombre']);
  });

  it('cifras, evolución y medicamentos con un solo tipo de movimiento', () => {
    const r = movs({
      entradas: [mov(A, 10, 'Dist 1'), mov(A, 4, 'Dist 1', '2026-10-15')],
      salidas: [salida({ dispensado: B, envases: 3 })],
      bajas: [mov(C, 2, 'Caducado')],
    });
    expect(r.cifras).toEqual({
      envasesRecibidos: { actual: 10, anterior: 4 },
      envasesRetirados: { actual: 2, anterior: 0 },
    });
    expect(r.evolucion.find((t) => t.tramo === '2026-11-10')).toEqual({
      tramo: '2026-11-10',
      recibidos: 10,
      retirados: 2,
    });
    expect(r.porMedicamento.map((m) => [m.nombre, m.recibidos, m.dispensados, m.retirados])).toEqual([
      ['Medicamento A', 10, 0, 0],
      ['Medicamento B', 0, 3, 0],
      ['Medicamento C', 0, 0, 2],
    ]);
  });

  it('une por las seis primeras cifras', () => {
    const r = movs({
      entradas: [mov({ cn: '1111119', nombre: 'Medicamento A' }, 5, 'D')],
      salidas: [salida({ dispensado: A, envases: 2 })],
    });
    expect(r.porMedicamento).toHaveLength(1);
    expect(r.porMedicamento[0]).toMatchObject({ clave: '111111', recibidos: 5, dispensados: 2 });
  });

  it('proveedores y motivos por envases', () => {
    const r = movs({
      entradas: [mov(A, 1, 'Uno'), mov(B, 9, 'Dos'), mov(B, 0, 'Tres')],
      bajas: [mov(A, 1, 'Rotura'), mov(A, 3, 'Caducado')],
    });
    expect(valores(r.proveedores)).toEqual([
      ['Dos', 9],
      ['Uno', 1],
    ]);
    expect(valores(r.motivos)).toEqual([
      ['Caducado', 3],
      ['Rotura', 1],
    ]);
    expect(r.proveedores.cobertura).toBeNull();
  });

  it('el filtro de medicamento afecta a las tres columnas, a proveedores y a motivos', () => {
    const r = movs(
      {
        entradas: [mov(A, 1, 'Uno'), mov(B, 9, 'Dos')],
        salidas: [salida({ dispensado: A }), salida({ dispensado: B })],
        bajas: [mov(B, 3, 'Caducado')],
      },
      '111111',
    );
    expect(r.porMedicamento).toHaveLength(1);
    expect(r.porMedicamento[0]).toMatchObject({ recibidos: 1, dispensados: 1, retirados: 0 });
    expect(valores(r.proveedores)).toEqual([['Uno', 1]]);
    expect(r.motivos.filas).toEqual([]);
  });

  it('avisa de las salidas sin cantidad numérica; sin datos anteriores es nulo', () => {
    const r = movs({ salidas: [salida({ envases: null }), salida()] });
    expect(r.sinEnvases).toBe(1);
    expect(r.cifras.envasesRecibidos).toEqual({ actual: 0, anterior: null });
    // Con salidas antes, sí hay periodo con el que comparar: 0 recibidos.
    expect(movs({ salidasAntes: true }).cifras.envasesRecibidos).toEqual({ actual: 0, anterior: 0 });
  });
});
