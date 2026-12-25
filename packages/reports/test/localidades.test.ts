import { describe, expect, it } from 'vitest';
import { Actividad, Localidades } from '@mmx/shared';
import {
  actividadDeLocalidad,
  agregarLocalidades,
  claveLocalidad,
  mesesCompletos,
  municipioDe,
  type EntregaTitular,
  type SalidaAnalisis,
} from '../src';

/** Localidades sin datos personales (specs/026, US4). Personas y direcciones inventadas. */
describe('municipioDe', () => {
  it.each([
    ['C/ FALSA 1 - 28100, Madrid - Alcobendas', 'Alcobendas'],
    ['Calle Toledo 5, Madrid', 'Madrid'],
    ['Calle Falsa 1, 03002 Alicante', 'Alacant/Alicante'],
    ['Calle Falsa 1, ALACANT', 'Alacant/Alicante'],
    ['Rúa Falsa 2, Coruña, A', 'A Coruña'],
    ['Rúa Falsa 2, La Coruña', 'A Coruña'],
    ['Rúa Falsa 2 (A Coruña)', 'A Coruña'],
    ['Avda. Falsa 3, 01001 Vitoria-Gasteiz', 'Vitoria-Gasteiz'],
    // Nombre en dos provincias: lo decide el código postal o la provincia.
    ['Calle Falsa 1, Arroyomolinos', null],
    ['Calle Falsa 1, 28939 Arroyomolinos', 'Arroyomolinos (Madrid)'],
    ['Calle Falsa 1, Arroyomolinos, Madrid', 'Arroyomolinos (Madrid)'],
    ['Calle Falsa 1, 10161 Arroyomolinos', 'Arroyomolinos (Cáceres)'],
    // El código postal es de otra provincia, o no es de la capital.
    ['Calle Falsa 1, 28100 Toledo', null],
    ['Calle Falsa 1, 28100 Madrid', null],
    // Dos municipios posibles: no se adivina.
    ['Getafe, Leganés', null],
    ['Calle Falsa 5, 3º B', null],
    ['María Inventada Pérez, Madrid 5', null],
    ['', null],
    [null, null],
  ])('%s → %s', (direccion, esperado) => {
    expect(municipioDe(direccion)).toBe(esperado);
  });
});

describe('mesesCompletos', () => {
  it.each([
    ['2026-09-15', '2026-12-20', { desde: '2026-10-01', hasta: '2026-11-30' }],
    ['2026-09-01', '2026-09-30', { desde: '2026-09-01', hasta: '2026-09-30' }],
    ['2024-02-01', '2024-02-29', { desde: '2024-02-01', hasta: '2024-02-29' }],
    ['2026-12-01', '2027-01-31', { desde: '2026-12-01', hasta: '2027-01-31' }],
    ['2026-09-02', '2026-10-30', null],
    ['2026-09-01', '2026-09-29', null],
  ])('%s..%s', (desde, hasta, esperado) => {
    expect(mesesCompletos({ desde, hasta })).toEqual(esperado);
  });
});

describe('agregarLocalidades', () => {
  const P = { desde: '2026-10-01', hasta: '2026-11-30' };
  let n = 0;
  const entrega = (o: Partial<EntregaTitular> = {}): EntregaTitular => ({
    id: `e${++n}`,
    fecha: '2026-10-10',
    dni: `DNI${n}`,
    nombre: 'Persona Inventada',
    telefono: '600000000',
    direccion: 'Calle Falsa 1, Getafe',
    recetaId: `r${n}`,
    prescriptor: { numColegiado: `28/${n}`, centro: `Centro ${n}`, direccion: null },
    ...o,
  });
  const varias = (total: number, direccion: string) =>
    Array.from({ length: total }, () => entrega({ direccion: `Calle Falsa 1, ${direccion}` }));
  const loc = (xs: EntregaTitular[], p = P) => {
    const r = agregarLocalidades(xs, p);
    Localidades.parse({ generadoAt: 'x', ...r });
    return { meses: r.meses, ...r.clientes };
  };

  it('4 titulares no se nombran, y arrastran a la siguiente para que la resta no los delate', () => {
    const r = loc([...varias(5, 'Getafe'), ...varias(4, 'Leganés'), entrega({ direccion: null })]);
    expect(r).toEqual({
      meses: P,
      filas: [],
      otras: { valor: 9, porcentaje: 100 },
      ocultas: false,
      cobertura: 90,
    });
    expect(loc(varias(5, 'Getafe')).filas).toEqual([{ nombre: 'Getafe', valor: 5, porcentaje: 100 }]);
    expect(loc(varias(4, 'Getafe'))).toMatchObject({
      filas: [],
      otras: null,
      ocultas: true,
      cobertura: null,
    });
  });

  it('un solo veterinario: tampoco se nombra la localidad de sus clientes (US2/AC2)', () => {
    const prescriptor = { numColegiado: '28/1', centro: 'Centro', direccion: null };
    const xs = varias(9, 'Getafe').map((e) => ({ ...e, prescriptor }));
    expect(loc(xs)).toMatchObject({ filas: [], ocultas: true });
  });

  it('«Otras localidades» con 5 o más titulares: con su cifra y con cobertura', () => {
    const r = loc([
      ...varias(6, 'Getafe'),
      ...varias(2, 'Leganés'),
      ...varias(4, 'Alcobendas'),
      ...varias(4, 'Calle sin localidad 5'),
    ]);
    expect(r.filas).toEqual([{ nombre: 'Getafe', valor: 6, porcentaje: 50 }]);
    expect(r).toMatchObject({ otras: { valor: 6, porcentaje: 50 }, ocultas: false, cobertura: 75 });
    expect(JSON.stringify(r)).not.toMatch(/Legan|Alcobendas/);
  });

  it('tres medicamentos en una visita: tres entregas y un titular', () => {
    const misma = [1, 2, 3].map(() => entrega({ dni: '1234' }));
    expect(loc(misma)).toMatchObject({ filas: [], ocultas: true });
    expect(loc([...misma, ...varias(4, 'Getafe')]).filas[0]).toMatchObject({ valor: 7 });
  });

  it('la misma persona con y sin DNI cuenta una vez', () => {
    const persona = { nombre: 'Ana Inventada', telefono: '+34 611 111 111' };
    const r = loc([
      ...varias(3, 'Getafe'),
      entrega({ ...persona, dni: '12.345.678-z' }),
      entrega({ ...persona, dni: null, nombre: 'ANA INVENTADA', telefono: '611111111' }),
    ]);
    expect(r).toMatchObject({ filas: [], ocultas: true });
  });

  it.each([
    ['M. J. Inventada', 'M J Inventada'],
    ['M. J. Inventada', 'MJ Inventada'],
    ["Ana O'Inventada", 'Ana OInventada'],
  ])('los signos no duplican a una persona sin DNI: «%s» y «%s»', (uno, otro) => {
    const persona = { dni: null, telefono: '611111111' };
    const r = loc([
      ...varias(3, 'Getafe'),
      entrega({ ...persona, nombre: uno }),
      entrega({ ...persona, nombre: otro }),
    ]);
    expect(r).toMatchObject({ filas: [], ocultas: true });
  });

  it('sin datos que distingan al titular: suma la entrega, no ayuda al mínimo', () => {
    const anonimas = [1, 2, 3].map(() => entrega({ dni: null, telefono: null }));
    expect(loc([...varias(4, 'Getafe'), ...anonimas]).filas).toEqual([]);
    expect(loc([...varias(5, 'Getafe'), ...anonimas]).filas[0]?.valor).toBe(8);
  });

  it('sin localidades reconocidas: vacío, sin decir que hay ocultas', () => {
    expect(loc([entrega({ direccion: 'Calle Falsa 1' })])).toMatchObject({
      filas: [],
      otras: null,
      ocultas: false,
      cobertura: 0,
    });
    expect(loc([])).toMatchObject({ cobertura: null, ocultas: false });
  });

  it('solo cuentan los meses completos', () => {
    const xs = [...varias(5, 'Getafe'), ...varias(9, 'Getafe').map((e) => ({ ...e, fecha: '2026-12-02' }))];
    expect(loc(xs, { desde: '2026-09-15', hasta: '2026-12-10' })).toMatchObject({
      meses: P,
      filas: [{ valor: 5 }],
    });
    expect(loc(xs, { desde: '2026-10-02', hasta: '2026-10-31' })).toEqual({
      meses: null,
      filas: [],
      otras: null,
      ocultas: false,
      cobertura: null,
    });
  });
});

describe('localidad del centro y filtro de localidad (FR-030 a FR-032)', () => {
  const P = { desde: '2026-10-01', hasta: '2026-11-30' };
  let n = 0;
  type Caso = { titular?: number; vet?: number; centro?: number; cliente?: string; lugar?: string };
  /** Una receta; por defecto, con titular, veterinario y centro propios. */
  const caso = (c: Caso = {}, o: Partial<SalidaAnalisis> = {}): [SalidaAnalisis, EntregaTitular] => {
    const i = ++n;
    const med = { cn: '111111', nombre: 'Medicamento A' };
    const fecha = o.fecha ?? '2026-10-10';
    return [
      {
        id: `s${i}`,
        fecha,
        recetaId: `r${i}`,
        tipo: 'receta',
        dispensado: o.prescrito ?? med,
        prescrito: med,
        antibiotico: false,
        lote: null,
        serie: null,
        envases: 1,
        cantidadTexto: null,
        fraccion: false,
        sustitucion: false,
        especie: 'Perro',
        ...o,
      },
      {
        id: `s${i}`,
        fecha,
        dni: `DNI${c.titular ?? i}`,
        nombre: 'Persona Inventada',
        telefono: '600000000',
        direccion: `Calle Falsa ${i}, ${c.cliente ?? 'Getafe'}`,
        recetaId: o.recetaId === undefined ? `r${i}` : o.recetaId,
        prescriptor: {
          numColegiado: `28/${c.vet ?? 1000 + i}`,
          centro: `Centro ${c.centro ?? i}`,
          direccion: `Calle Falsa ${i}, ${c.lugar ?? 'Madrid'}`,
        },
      },
    ];
  };
  const casos = (total: number, c: (i: number) => Caso = () => ({}), o: Partial<SalidaAnalisis> = {}) =>
    Array.from({ length: total }, (_x, i) => caso(c(i), o));
  type Casos = ReturnType<typeof casos>;
  const loc = (xs: Casos) =>
    agregarLocalidades(
      xs.map((x) => x[1]),
      P,
    );
  const ver = (
    xs: Casos,
    f: 'localidadCliente' | 'localidadCentro' = 'localidadCliente',
    lugar = 'Getafe',
  ) => {
    const r = actividadDeLocalidad(
      xs.map((x) => x[0]),
      xs.map((x) => x[1]),
      P,
      { [f]: claveLocalidad(lugar) },
    );
    if (r) Actividad.parse({ generadoAt: 'x', ...r });
    return r;
  };
  const B = { cn: '222222', nombre: 'Medicamento B' };
  const C = { cn: '333333', nombre: 'Medicamento C' };

  it('con cinco de cada: la localidad del centro se nombra y las dos se pueden filtrar', () => {
    const r = loc(casos(5));
    expect(r.centros).toMatchObject({
      filas: [{ nombre: 'Madrid', valor: 5, porcentaje: 100 }],
      ocultas: false,
    });
    expect(r.opciones).toEqual({
      clientes: [{ clave: claveLocalidad('Getafe'), nombre: 'Getafe' }],
      centros: [{ clave: claveLocalidad('Madrid'), nombre: 'Madrid' }],
    });
    expect(ver(casos(5))?.cifras.recetas).toEqual({ actual: 5, anterior: null });
    expect(ver(casos(5), 'localidadCentro', 'Madrid')?.cifras.recetas.actual).toBe(5);
  });

  it.each([
    ['un solo veterinario', () => ({ vet: 7 })],
    ['cuatro veterinarios', (i: number) => ({ vet: i % 4 })],
    ['cuatro centros', (i: number) => ({ centro: i % 4 })],
    ['cuatro clientes', (i: number) => ({ titular: i % 4 })],
  ])('con %s en 20 recetas: ni se nombra ni se puede filtrar', (_n, c) => {
    const xs = casos(20, c);
    const r = loc(xs);
    expect(r.centros).toEqual({ filas: [], otras: null, ocultas: true, cobertura: null });
    expect(r.opciones).toEqual({ clientes: [], centros: [] });
    expect(ver(xs)).toBeNull();
    expect(ver(xs, 'localidadCentro', 'Madrid')).toBeNull();
  });

  it('el mismo número de colegiado escrito de dos formas es una persona', () => {
    const xs = casos(5);
    const p = xs[1]![1].prescriptor!;
    p.numColegiado = xs[0]![1].prescriptor!.numColegiado!.replace('28/', '0');
    expect(ver(xs)).toBeNull();
  });

  it('la misma clínica escrita de varias formas por un veterinario es un centro', () => {
    // Cinco veterinarios en cuatro centros; el primero escribe el suyo de otra forma en otra receta.
    const xs = casos(6, (i) => ({ vet: i % 5, centro: i === 5 ? 9 : i % 4 }));
    expect(ver(xs)).toBeNull();
  });

  it('las filas por debajo del mínimo se agrupan, y con ellas la siguiente si juntas no llegan', () => {
    const xs = [
      ...casos(9),
      ...casos(6, undefined, { prescrito: B }),
      ...casos(2, undefined, { prescrito: C, especie: 'Conejo' }),
    ];
    const r = ver(xs)!;
    // C (2) no llega; con B (6) sí: A se ve y nada permite calcular C.
    expect(r.masRecetados.filas.map((f) => [f.nombre, f.valor, f.acumulado])).toEqual([
      ['Medicamento A', 9, 52.9],
    ]);
    expect(r.masRecetados.agrupadas).toEqual({ valor: 8, porcentaje: 47.1 });
    // Con solo Perro y Conejo no queda ninguna.
    expect(r.especies).toEqual({
      filas: [],
      sinIdentificar: null,
      agrupadas: { valor: 17, porcentaje: 100 },
      cobertura: null,
    });
    expect(JSON.stringify([r.masRecetados, r.masDispensados, r.especies])).not.toMatch(
      /Medicamento C|Conejo/,
    );
  });

  it('el acumulado no delata una fila agrupada entre dos visibles', () => {
    const xs = [
      ...casos(9),
      // 8 recetas de un solo cliente: por orden iría segunda.
      ...casos(8, () => ({ titular: 1 }), { prescrito: C }),
      ...casos(6, undefined, { prescrito: B }),
      ...casos(5, undefined, { prescrito: { cn: '444444', nombre: 'Medicamento D' } }),
    ];
    const r = ver(xs)!;
    expect(r.masRecetados.filas.map((f) => [f.nombre, f.acumulado])).toEqual([
      ['Medicamento A', 32.1],
      ['Medicamento B', 53.6],
    ]);
    expect(r.masRecetados.agrupadas?.valor).toBe(13);
  });

  it('sustituciones, antibióticos y evolución: enteros o nada', () => {
    const nov = { fecha: '2026-11-05' };
    const r = ver([
      ...casos(9),
      ...casos(5, undefined, nov),
      ...casos(1, undefined, { ...nov, sustitucion: true }),
    ])!;
    expect(r).toMatchObject({ sustituciones: null, antibioticos: { si: 0, total: 15 } });
    expect(r.cifras).toMatchObject({ fracciones: null, sinEnvases: null });
    const bien = ver([...casos(5), ...casos(5, undefined, { sustitucion: true, fecha: '2026-11-05' })])!;
    expect(bien.sustituciones).toEqual({ si: 5, total: 10, sinClasificar: 0 });
    expect(bien.evolucion.map((t) => t.recetas)).toEqual([5, 5]);
  });

  it('una entrega posterior de pocas recetas no oculta que en ese mes cuentan menos', () => {
    const primeras = casos(5);
    // En noviembre: 5 segundas entregas y una sola receta nueva.
    const segundas = primeras.map(([s, t]): Casos[number] => [
      { ...s, id: `${s.id}b`, fecha: '2026-11-05' },
      { ...t, id: `${t.id}b`, fecha: '2026-11-05' },
    ]);
    expect(ver([...primeras, ...segundas, caso({}, { fecha: '2026-11-06' })])!.evolucion).toEqual([]);
  });

  it('una localidad pequeña no se deduce restando del total: la siguiente se agrupa con ella', () => {
    const xs = [
      ...casos(9),
      ...casos(6, () => ({ lugar: 'Alcobendas', cliente: 'Alcobendas' })),
      ...casos(2, () => ({ lugar: 'Leganés', cliente: 'Leganés' })),
    ];
    const r = loc(xs);
    expect(r.centros).toEqual({
      filas: [{ nombre: 'Madrid', valor: 9, porcentaje: 52.9 }],
      otras: { valor: 8, porcentaje: 47.1 },
      ocultas: false,
      cobertura: 100,
    });
    expect(r.opciones.clientes.map((o) => o.nombre)).toEqual(['Getafe']);
    expect(r.opciones.centros.map((o) => o.nombre)).toEqual(['Madrid']);
    // Tampoco con la clave escrita a mano, aunque por sí sola reúna el mínimo.
    expect(ver(xs, 'localidadCliente', 'Alcobendas')).toBeNull();
    expect(ver(xs, 'localidadCentro', 'Alcobendas')).toBeNull();
    expect(ver(xs)!.cifras.recetas.actual).toBe(9);
  });

  it('un mes oculto no se deduce restando periodos: ni la localidad ni sus filas (FR-031)', () => {
    const nov = { fecha: '2026-11-10' };
    const en = (xs: Casos, desde: string, hasta: string) => {
      const p = { desde, hasta };
      const del = xs.filter(([s]) => s.fecha >= desde && s.fecha <= hasta);
      const [s, t] = [del.map((x) => x[0]), del.map((x) => x[1])];
      return {
        l: agregarLocalidades(t, p),
        a: actividadDeLocalidad(s, t, p, { localidadCliente: claveLocalidad('Getafe') }),
      };
    };
    // Octubre basta; noviembre son tres recetas de un solo veterinario.
    const uno = [...casos(5), ...casos(3, () => ({ vet: 1, centro: 1 }), nov)];
    expect(en(uno, '2026-10-01', '2026-10-31').a?.cifras.recetas.actual).toBe(5);
    expect(en(uno, '2026-11-01', '2026-11-30').a).toBeNull();
    const dos = en(uno, '2026-10-01', '2026-11-30');
    expect(dos.a).toBeNull();
    expect(dos.l).toMatchObject({
      clientes: { filas: [], otras: null, ocultas: true },
      centros: { filas: [], otras: null, ocultas: true },
      opciones: { clientes: [], centros: [] },
    });
    // La localidad basta los dos meses, pero el medicamento B no en noviembre.
    const fila = [
      ...casos(9),
      ...casos(9, undefined, { prescrito: B }),
      ...casos(9, undefined, nov),
      ...casos(1, undefined, { ...nov, prescrito: B }),
      ...casos(6, undefined, { ...nov, prescrito: C }),
    ];
    const nombres = (desde: string, hasta: string) =>
      en(fila, desde, hasta).a!.masRecetados.filas.map((f) => f.nombre);
    expect(nombres('2026-10-01', '2026-10-31')).toEqual(['Medicamento A', 'Medicamento B']);
    expect(nombres('2026-11-01', '2026-11-30')).toEqual(['Medicamento A']);
    expect(nombres('2026-10-01', '2026-11-30')).toEqual(['Medicamento A']);
  });

  it('el bloque y el filtro ocultan las mismas localidades: si no, la resta daría la pequeña (SC-004)', () => {
    // Con ventas sin receta, Alcobendas tiene más entregas que Getafe pero menos recetas.
    const ventas = casos(4, () => ({ cliente: 'Alcobendas' })).map(([s, t]): Casos[number] => [
      { ...s, recetaId: null, tipo: 'presencial' },
      { ...t, recetaId: null, prescriptor: null },
    ]);
    const xs = [
      ...casos(9),
      ...casos(8, () => ({ cliente: 'Alcobendas' })),
      ...ventas,
      ...casos(1, () => ({ cliente: 'Leganés' })),
    ];
    const { clientes, opciones } = loc(xs);
    expect(clientes.filas.map((f) => f.nombre)).toEqual(['Alcobendas']);
    expect(opciones.clientes.map((o) => o.nombre)).toEqual(['Alcobendas']);
    expect(ver(xs, 'localidadCliente', 'Getafe')).toBeNull();
    expect(ver(xs, 'localidadCliente', 'Alcobendas')!.cifras.recetas.actual).toBe(8);
  });

  it('las ventas sin receta no cuentan', () => {
    const ventas = casos(3, undefined, { recetaId: null, tipo: 'presencial' });
    expect(ver([...casos(5), ...ventas])!.cifras.envasesDispensados.actual).toBe(5);
    expect(ver([...casos(4), ...ventas])).toBeNull();
  });
});
