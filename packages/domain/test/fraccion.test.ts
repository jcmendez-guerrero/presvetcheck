import { describe, expect, it } from 'vitest';
import {
  clasificarProducto,
  compararFraccion,
  esVentaDeFraccion,
  parseFraccion,
  textoUnidadesDispensadas,
  tipoEnvase,
  unidadesEnvase,
  validarFraccion,
  type EntradaFraccion,
  type ParteFraccion,
} from '../src/fraccion';
import { politica } from './builders';

describe('dispensación fraccionada (guía §5.9, DUDA-10)', () => {
  // Textos reales de `fracciones_autorizadas` del Nomenclátor.
  it.each([
    ['fracción: 1 blister de 10 comprimidos', 10, 'comprimido', null],
    ['6 fracciones de 3 comprimidos', 3, 'comprimido', 6],
    ['fracciones de 4 jeringas', 4, 'jeringa', null],
    ['10 fracciones de 1 blister de 10 comprimidos', 10, 'comprimido', 10],
    ['fracción: una pipeta', 1, 'pipeta', null],
    ['21 fracciones de 1 pipeta', 1, 'pipeta', 21],
    ['Blister de 10 comprimidos', 10, 'comprimido', null],
    ['9 fracciones de 16 comprimidos (2 blísteres)', 16, 'comprimido', 9],
    ['2 blister de 7 comprimidos', 14, 'comprimido', null],
    ['fracción: 1 frasco', 1, 'frasco', null],
    ['1 fracción de 1 vial de 50 dosis y 1 vial de PP de 100 ml de disolvente', 1, 'vial', null],
    ['10 fracciones de 1 blister con 1 aplicador', 1, 'aplicador', 10],
    ['Sobres con 4 Jeringas ', 4, 'jeringa', null],
    ['10 fracciones de 10 tubos', 10, 'tubo', 10],
    ['fracción: 1 blister de  6 comprimidos', 6, 'comprimido', null],
    ['100 fracciones de 1 comprimido', 1, 'comprimido', 100],
    // Nombres de los productos de fracción de Siweb360 (specs/031).
    ['Blister 10 comprimidos', 10, 'comprimido', null],
    ['Comprimido', 1, 'comprimido', null],
    // Inventados: paréntesis sin cerrar o anidados.
    ['(1 comprimido', 1, 'comprimido', null],
    ['1 fracción de ((2) comprimidos)', 2, 'comprimido', null],
    ['3 comprimidos (1 blíster (de 3', 3, 'comprimido', null],
  ])('%s → %i %s', (texto, unidades, unidad, n) => {
    expect(parseFraccion(texto)).toEqual({
      unidades,
      unidad,
      fraccionesEnvase: n,
      blister: /bl[ií]ster/i.test(texto),
      texto,
    });
  });

  it.each([null, '', 'según ficha técnica', 'fracción: la mitad'])(
    'texto no interpretable (%s) → null (solo envases completos)',
    (t) => {
      expect(parseFraccion(t)).toBeNull();
    },
  );

  // Coste lineal con textos patológicos (CodeQL js/polynomial-redos).
  it.each([
    ['paréntesis de apertura', '('.repeat(100_000)],
    ['espacios tras «fraccion»', '1 fraccion' + ' '.repeat(100_000)],
    ['paréntesis de apertura y texto válido', '('.repeat(100_000) + '1 pipeta'],
  ])('%s: < 1 s con 100 000 caracteres', (_n, texto) => {
    const t = performance.now();
    parseFraccion(texto);
    expect(performance.now() - t).toBeLessThan(1000);
  });

  it('envase en ml con fracciones en pipetas (ADVOCATE 8,4 ml, 21 fracciones de 1 pipeta)', () => {
    const advocate = {
      fraccionable: true,
      fracciones: '21 fracciones de 1 pipeta',
      contenido: '8.4',
      unidadContenido: 'ml',
    };
    expect(unidadesEnvase(advocate, parseFraccion(advocate.fracciones)!)).toBe(21);
    expect(
      unidadesEnvase({ contenido: null, unidadContenido: null }, parseFraccion('fracción: una pipeta')!),
    ).toBeNull();
  });

  it.each([
    [
      'CLAVUBAY 400 mg / 100 mg COMPRIMIDOS, Caja de cartón con 2 Blisters con 5 Comprimidos (10 comprimidos)',
      'caja',
    ],
    ['OTIMAX, Frasco de 10 ml', 'frasco'],
    ['VACUNA X, 10 viales de 1 dosis', 'vial'],
    ['PRODUCTO, Bidón de 5 l', 'bidón'],
    ['PRODUCTO, 1 Blister de 10', 'blíster'],
    ['SIN COMA', 'envase'],
  ])('tipoEnvase(%s) = %s', (n, t) => expect(tipoEnvase(n)).toBe(t));

  it('texto de UNIDADES DISPENSADAS del registro de salidas', () => {
    const caja = {
      nombre: 'X 5 mg, Caja con 2 blisters de 10 comprimidos',
      contenido: '20',
      unidadContenido: 'Comprimido',
    };
    const frasco = { nombre: 'Y 1 mg/ml, Frasco de 10 ml', contenido: '10', unidadContenido: 'ml' };
    expect(textoUnidadesDispensadas(caja, { envases: 1 })).toBe('1 caja 20 comprimidos');
    expect(textoUnidadesDispensadas(caja, { envases: 2 })).toBe('2 cajas 20 comprimidos');
    expect(textoUnidadesDispensadas(frasco, { envases: 1 })).toBe('1 frasco 10 ml');
    expect(textoUnidadesDispensadas({ ...frasco, contenido: '8.4' }, { envases: 1 })).toBe('1 frasco 8,4 ml');
    expect(textoUnidadesDispensadas({ ...caja, contenido: '1' }, { envases: 1 })).toBe('1 caja 1 comprimido');
    expect(textoUnidadesDispensadas({ ...caja, contenido: null }, { envases: 3 })).toBe('3 cajas');
    expect(textoUnidadesDispensadas(caja, { unidadesForma: 10 })).toBe(
      '10 comprimidos (fracción de caja 20 comprimidos)',
    );
    expect(textoUnidadesDispensadas(frasco, { unidadesForma: 3, unidad: 'pipeta' })).toBe(
      '3 pipetas (fracción de frasco 10 ml)',
    );
    expect(textoUnidadesDispensadas({ ...caja, unidadContenido: null }, { unidadesForma: 1 })).toBe(
      '1 unidad (fracción de caja)',
    );
    expect(
      textoUnidadesDispensadas(
        { nombre: 'Z, 2 Collar', contenido: '2', unidadContenido: 'Collar' },
        { envases: 1 },
      ),
    ).toBe('1 envase 2 collares');
  });
});

describe('productos de fracción de Siweb360 (specs/031)', () => {
  const HERMANOS = ['LAB-0001-CN591970.06', 'LAB-0001-CN591970.06-V1', 'LAB-0001-CN591970.06-V2'];
  it.each`
    sku              | nombre                              | atributo                                 | tipo          | formato                     | contenido
    ${HERMANOS[0]}   | ${'MED 15 MG'}                      | ${null}                                  | ${'caja'}     | ${null}                     | ${null}
    ${HERMANOS[1]}   | ${'x'}                              | ${'Fraccionada Comprimido'}              | ${'fraccion'} | ${'comprimido'}             | ${1}
    ${HERMANOS[2]}   | ${'x'}                              | ${'Fraccionada Blister 10 comprimidos'}  | ${'fraccion'} | ${'blíster 10 comprimidos'} | ${10}
    ${HERMANOS[2]}   | ${'x'}                              | ${'Fraccionada 1 blister 10 comprimdos'} | ${'fraccion'} | ${'blíster 10 comprimdos'}  | ${null}
    ${'OTRO'}        | ${'MED - Fraccionado 1 comprimido'} | ${null}                                  | ${'fraccion'} | ${'comprimido'}             | ${1}
    ${'OTRO'}        | ${'MED Fraccionada'}                | ${null}                                  | ${'fraccion'} | ${'fracción'}               | ${null}
    ${HERMANOS[1]}   | ${'MED 15 MG suelto'}               | ${'Suelto'}                              | ${null}       | ${null}                     | ${null}
    ${'CAMISETA-V1'} | ${'Talla M'}                        | ${'M'}                                   | ${'caja'}     | ${null}                     | ${null}
    ${null}          | ${null}                             | ${null}                                  | ${'caja'}     | ${null}                     | ${null}
  `('$sku «$atributo» → $tipo $formato', ({ sku, nombre, atributo, tipo, formato, contenido }) => {
    expect(clasificarProducto({ sku, nombre, atributo }, HERMANOS)).toEqual({ tipo, formato, contenido });
  });

  it.each([
    ['MED 15 MG CN591970 - Fraccionada Comprimido', true],
    ['med suelto  CN591970', true],
    ['MED 15 MG CN591970', false],
    [null, false],
  ])('línea de ticket «%s» → fracción %s', (nombre, esperado) => {
    expect(esVentaDeFraccion(nombre, new Set(['med suelto cn591970']))).toBe(esperado);
  });
});

describe('validar una entrega en fracción (specs/031, R7)', () => {
  /** Contenido en mg, como en el Nomenclátor: las unidades salen de las fracciones. */
  const PRES = {
    fraccionable: true as boolean | null,
    fracciones: '3 fracciones de 10 comprimidos (1 blister)' as string | null,
    contenido: '450',
    unidadContenido: 'mg',
  };
  const comp = (cantidad: number): ParteFraccion => ({
    variantId: 1,
    formato: 'comprimido',
    cantidad,
    contenido: 1,
  });
  const blister = (cantidad: number, contenido: number | null = 10): ParteFraccion => ({
    variantId: 2,
    formato: 'blíster 10 comprimidos',
    cantidad,
    contenido,
  });
  const caja = (cantidad: number): ParteFraccion => ({
    variantId: null,
    formato: 'comprimido',
    cantidad,
    contenido: 1,
  });
  const entrada = (o: Partial<EntradaFraccion> = {}): EntradaFraccion => ({
    presentacion: PRES,
    partes: [blister(1)],
    prescrito: { envases: 1, unidadesForma: 30 },
    entregado: { envases: 0, unidadesForma: 0, comparable: true },
    psicotropo: false,
    ...o,
  });
  const soloCajas = { envases: 1, unidadesForma: null };
  const sinTexto = { ...PRES, fracciones: null };

  it.each<[string, Partial<EntradaFraccion>, boolean, string[], string[]]>([
    ['un blíster autorizado', {}, false, [], []],
    [
      'no autorizada',
      { presentacion: { ...PRES, fraccionable: false } },
      false,
      ['NO_FRACCIONABLE'],
      ['FRACCION_NO_AUTORIZADA'],
    ],
    [
      'no consta',
      { presentacion: { ...PRES, fraccionable: null } },
      false,
      ['SIN_DATO_AUTORIZACION'],
      ['FRACCION_AUTORIZACION_NO_CONSTA'],
    ],
    [
      'comprimidos sueltos que suman un blíster',
      { partes: [comp(10)] },
      false,
      [],
      ['FRACCION_DISTINTA_AUTORIZADA'],
    ],
    ['menos que la fracción autorizada', { partes: [comp(4)] }, false, [], ['FRACCION_DISTINTA_AUTORIZADA']],
    [
      'varias partes: 1 blíster y 4 comprimidos',
      { partes: [blister(1), comp(4)] },
      false,
      [],
      ['FRACCION_DISTINTA_AUTORIZADA'],
    ],
    [
      'supera lo recetado',
      { prescrito: { envases: 1, unidadesForma: 15 }, partes: [blister(2)] },
      false,
      ['SUPERA_PRESCRITAS'],
      ['UNIDADES_SUPERAN_PRESCRITAS'],
    ],
    [
      'confirmar no permite superar lo recetado',
      { prescrito: { envases: 1, unidadesForma: 15 }, partes: [blister(2)] },
      true,
      ['SUPERA_PRESCRITAS'],
      ['UNIDADES_SUPERAN_PRESCRITAS'],
    ],
    [
      'supera con lo ya entregado',
      { entregado: { envases: 0, unidadesForma: 25, comparable: true } },
      false,
      ['SUPERA_PRESCRITAS'],
      ['UNIDADES_SUPERAN_PRESCRITAS'],
    ],
    [
      'receta en cajas: se compara con su contenido',
      { prescrito: soloCajas },
      false,
      [],
      ['FRACCION_RECETA_SIN_UNIDADES'],
    ],
    [
      'receta de 2 cajas con 1 entregada',
      {
        prescrito: { envases: 2, unidadesForma: null },
        entregado: { envases: 1, unidadesForma: 0, comparable: true },
        partes: [blister(3)],
      },
      false,
      [],
      ['FRACCION_RECETA_SIN_UNIDADES'],
    ],
    [
      'contenido del formato desconocido sin confirmar',
      { partes: [blister(1, null)] },
      false,
      ['CONFIRMAR_CANTIDAD'],
      ['UNIDADES_SUPERAN_PRESCRITAS', 'FRACCION_DISTINTA_AUTORIZADA'],
    ],
    [
      'contenido del formato desconocido confirmado',
      { partes: [blister(1, null)] },
      true,
      [],
      ['FRACCION_DISTINTA_AUTORIZADA'],
    ],
    [
      'entrega previa sin contenido conocido',
      { entregado: { envases: 0, unidadesForma: 1, comparable: false } },
      false,
      ['CONFIRMAR_CANTIDAD'],
      ['UNIDADES_SUPERAN_PRESCRITAS'],
    ],
    [
      'receta en cajas y caja desconocida',
      { presentacion: sinTexto, prescrito: soloCajas },
      true,
      [],
      ['FRACCION_DISTINTA_AUTORIZADA', 'FRACCION_RECETA_SIN_UNIDADES'],
    ],
    [
      'caja entregada de contenido desconocido',
      { presentacion: sinTexto, entregado: { envases: 1, unidadesForma: 0, comparable: true } },
      false,
      ['CONFIRMAR_CANTIDAD'],
      ['UNIDADES_SUPERAN_PRESCRITAS', 'FRACCION_DISTINTA_AUTORIZADA'],
    ],
    ['tomada de una caja', { partes: [caja(20)] }, false, [], []],
    ['tomada de una caja, la caja entera', { partes: [caja(30)] }, false, ['SUPERA_ENVASE'], []],
    ['psicótropo dentro de un envase', { psicotropo: true, partes: [blister(3)] }, false, [], []],
    [
      'psicótropo por encima de un envase',
      { psicotropo: true, prescrito: { envases: 1, unidadesForma: 60 }, partes: [blister(4)] },
      false,
      [],
      ['PSICOTROPO_MAS_DE_UN_ENVASE'],
    ],
    [
      'psicótropo con un envase más pequeño ya entregado',
      {
        psicotropo: true,
        partes: [blister(1)],
        entregado: { envases: 1, unidadesForma: 0, comparable: true, equivalentes: 10 },
      },
      false,
      [],
      ['PSICOTROPO_MAS_DE_UN_ENVASE'],
    ],
    [
      'otros tamaños ya entregados, dentro de lo recetado',
      {
        partes: [blister(1)],
        entregado: { envases: 2, unidadesForma: 0, comparable: true, equivalentes: 20 },
      },
      false,
      [],
      [],
    ],
    [
      'otros tamaños ya entregados, sin poder calcularlos',
      {
        partes: [blister(1)],
        entregado: { envases: 2, unidadesForma: 0, comparable: true, equivalentes: null },
      },
      false,
      ['CONFIRMAR_CANTIDAD'],
      ['UNIDADES_SUPERAN_PRESCRITAS'],
    ],
    [
      'psicótropo no comparable, aunque se confirme',
      { psicotropo: true, partes: [blister(1, null)] },
      true,
      [],
      ['PSICOTROPO_MAS_DE_UN_ENVASE', 'FRACCION_DISTINTA_AUTORIZADA'],
    ],
  ])('%s', (_n, o, confirmaNoSupera, rechazos, codigos) => {
    const r = validarFraccion({ ...entrada(o), confirmaNoSupera, politica: politica(), linea: 1 });
    expect(r.rechazos).toEqual(rechazos);
    expect(r.incidencias.map((i) => i.code)).toEqual(codigos);
    expect(r.incidencias.every((i) => i.linea === 1)).toBe(true);
  });

  it('sin línea, las incidencias son de la receta; la comparación da las unidades', () => {
    const r = validarFraccion({
      ...entrada({ partes: [comp(4)] }),
      confirmaNoSupera: false,
      politica: politica(),
    });
    expect(r.incidencias[0]?.ambito).toBe('receta');
    expect(compararFraccion(entrada())).toMatchObject({ prescritas: 30, unidadesCaja: 30, total: 10 });
  });

  it.each([
    ['comprimido', 10, '10 comprimidos (fracción de caja 30 comprimidos)'],
    ['blíster 10 comprimidos', 1, '1 blíster de 10 comprimidos (fracción de caja 30 comprimidos)'],
    ['blíster 10 comprimidos', 2, '2 blísteres de 10 comprimidos (fracción de caja 30 comprimidos)'],
    ['tira pequeña', 1, '1 tira pequeña (fracción de caja 30 comprimidos)'],
  ])('texto del registro: %s × %i', (formato, cantidad, texto) => {
    expect(
      textoUnidadesDispensadas(
        { nombre: 'MED, Caja con 3 blisters', contenido: '30', unidadContenido: 'Comprimido' },
        { formato, cantidad },
      ),
    ).toBe(texto);
  });
});
