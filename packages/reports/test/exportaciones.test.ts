import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import {
  COLUMNAS_A,
  COLUMNAS_B,
  COLUMNAS_INTERNAS,
  COLUMNAS_PROPIETARIO,
  COLUMNAS_TODAS_SALIDAS,
  aCsv,
  aXlsx,
  fechaEs,
  plantillaDe,
  tablaBajas,
  tablaEntradas,
  tablaPsicotropos,
  tablaTodasSalidas,
  tablasSalidas,
  type Salida,
} from '../src';

const salida = (o: Partial<Salida> = {}): Salida => ({
  id: 'd1',
  canal: 'presencial',
  conReceta: true,
  nombreFarmaco: 'CLAVUBAY 400 mg/100 mg',
  principioActivo: 'amoxicilina 400 mg; ácido clavulánico 100 mg',
  forma: 'COMPRIMIDO',
  especie: 'Perros',
  fechaVenta: new Date('2026-10-14T21:30:00Z'),
  caducidad: '2027-05-31',
  lote: 'B2027',
  cn: '570016',
  unidades: 1,
  fechaReceta: '2026-10-13',
  numeroReceta: 'R-1',
  veterinario: 'Vet',
  numColegiado: '28/1',
  clinica: 'Clínica',
  direccionVeterinario: 'Calle 1',
  propietario: { nombre: 'Titular', movil: '600', dni: '****5678Z', direccion: 'Calle 2' },
  tipoReceta: 'papel',
  plataforma: null,
  esSustitucion: false,
  forzado: false,
  defectosForzados: [],
  medicamentoPrescrito: null,
  autorizadoPor: null,
  empleado: 'dev-empleado',
  metodoCaptura: 'camara',
  anulada: false,
  ...o,
});

describe('registro de salidas (SPEC §4.8)', () => {
  it('plantilla A: columnas exactas, sin propietario por defecto, internas al final', () => {
    const [t] = tablasSalidas([salida({ especieOriginal: 'canina' })], 'A', {
      incluirPropietario: false,
      internas: 'final',
    });
    expect(t!.columnas).toEqual([...COLUMNAS_A, ...COLUMNAS_INTERNAS]);
    expect(t!.filas[0]!.slice(0, 15)).toEqual([
      'CLAVUBAY 400 mg/100 mg',
      'amoxicilina 400 mg; ácido clavulánico 100 mg',
      'COMPRIMIDO',
      'Perros',
      '14/10/2026',
      '31/05/2027',
      'B2027',
      '570016',
      1,
      '13/10/2026',
      'R-1',
      'Vet',
      '28/1',
      'Clínica',
      'Calle 1',
    ]);
    expect(t!.filas[0]!.slice(15)).toEqual([
      'd1',
      'presencial',
      'papel',
      '',
      'N',
      'N',
      '',
      '',
      '',
      'dev-empleado',
      'camara',
      'N',
      'N', // ALTA MANUAL (S/N), specs/011
      '', // CONCILIACIÓN TPV (sin dato en la fila de ejemplo)
      '', // FECHA ALTA MANUAL
      '', // MOTIVO ALTA MANUAL
      '', // CUSTODIA DEL PAPEL
      'canina', // ESPECIE (TEXTO ORIGINAL), specs/037
    ]);
  });

  it('el texto original de la especie es la última columna interna y no sale sin ellas (specs/037)', () => {
    const TEXTO = 'ESPECIE (TEXTO ORIGINAL)';
    const s = salida({ especieOriginal: 'canina' });
    for (const p of ['A', 'B', 'C'] as const) {
      const datos = [
        { ...s, conReceta: p === 'A', canal: p === 'C' ? ('online' as const) : ('presencial' as const) },
      ];
      const con = (internas: 'final' | 'hoja' | 'ninguna') =>
        tablasSalidas(datos, p, { incluirPropietario: false, internas });
      for (const t of [con('final')[0]!, con('hoja')[1]!]) {
        expect(t.columnas.at(-1)).toBe(TEXTO);
        expect(t.filas[0]!.at(-1)).toBe('canina');
      }
      expect(con('ninguna')[0]!.columnas).not.toContain(TEXTO);
    }
    const todas = tablaTodasSalidas([s], { incluirPropietario: true });
    expect(todas.columnas.at(-5)).toBe(TEXTO);
    expect(todas.filas[0]!.at(-5)).toBe('canina');
  });

  it('plantilla A con propietario pedido expresamente', () => {
    const [t] = tablasSalidas([salida()], 'A', { incluirPropietario: true, internas: 'ninguna' });
    expect(t!.columnas).toEqual([...COLUMNAS_A, ...COLUMNAS_PROPIETARIO]);
    expect(t!.filas[0]!.slice(-4)).toEqual(['Titular', '600', '****5678Z', 'Calle 2']);
  });

  it('plantillas B y C; columnas internas en hoja "trazabilidad"', () => {
    const datos = [
      salida(),
      salida({ id: 'b', conReceta: false }),
      salida({
        id: 'c',
        conReceta: false,
        canal: 'online',
        forzado: true,
        defectosForzados: ['ENVASE_CADUCADO'],
      }),
    ];
    const [b, tb] = tablasSalidas(datos, 'B', { incluirPropietario: false, internas: 'hoja' });
    expect(b!.columnas).toEqual([...COLUMNAS_B]);
    expect(b!.filas).toHaveLength(1);
    expect(tb!.nombre).toBe('trazabilidad');
    const [c] = tablasSalidas(datos, 'C', { incluirPropietario: false, internas: 'final' });
    expect(c!.columnas).toEqual([...COLUMNAS_B, ...COLUMNAS_PROPIETARIO, ...COLUMNAS_INTERNAS]);
    expect(c!.filas[0]!.slice(9, 13)).toEqual(['', '', '', '']);
    expect(c!.filas[0]!.slice(13 + 5, 13 + 7)).toEqual(['S', 'ENVASE_CADUCADO']);
    expect(plantillaDe({ conReceta: false, canal: 'online' })).toBe('C');
  });

  it('sustitución: medicamento prescrito en internas', () => {
    const [t] = tablasSalidas(
      [salida({ esSustitucion: true, medicamentoPrescrito: 'NOROCLAV', autorizadoPor: 'garante' })],
      'A',
      { incluirPropietario: false, internas: 'final' },
    );
    expect(t!.filas[0]!.slice(15 + 4, 15 + 9)).toEqual(['S', 'N', '', 'NOROCLAV', 'garante']);
  });

  it('CSV para Excel (BOM, ;) y XLSX', async () => {
    const [t] = tablasSalidas([salida({ nombreFarmaco: 'X; "Y"', conReceta: false })], 'B', {
      incluirPropietario: false,
      internas: 'ninguna',
    });
    const csv = aCsv(t!);
    expect(csv.startsWith('﻿NOMBRE DEL FÁRMACO;PRINCIPIO ACTIVO')).toBe(true);
    expect(csv).toContain('"X; ""Y"""');
    const buf = await aXlsx([t!]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as never);
    expect(wb.worksheets[0]!.getRow(1).getCell(1).value).toBe('NOMBRE DEL FÁRMACO');
    expect(wb.worksheets[0]!.rowCount).toBe(2);
  });

  it('fechas en Europe/Madrid', () => {
    expect(fechaEs('2026-10-14T22:30:00Z')).toBe('15/10/2026');
    expect(fechaEs(null)).toBe('');
  });
});

describe('entradas y psicótropos', () => {
  it('tabla de entradas', () => {
    const t = tablaEntradas([
      {
        recepcionId: 'r',
        distribuidor: 'D',
        albaran: 'A1',
        fechaCompra: '2026-10-14',
        nombreFarmaco: 'X',
        principioActivo: 'pa',
        forma: 'f',
        cn: '1',
        lote: 'L',
        caducidad: '2027-01-31',
        unidades: 3,
        precioNetoCompra: '10.0000',
        ivaPct: '10',
        rePct: '1.4',
        precioCoste: '10.1400',
        seriales: ['s1'],
        origenDatos: 'cimavet',
        empleado: 'e',
        fechaRecepcion: '2026-10-15',
      },
    ]);
    expect(t.filas[0]).toEqual([
      'X',
      'pa',
      'f',
      '14/10/2026',
      '31/01/2027',
      'L',
      '1',
      3,
      'D',
      'A1',
      '10.0000',
      '10',
      '1.4',
      '10.1400',
      's1',
      'cimavet',
      'e',
      '15/10/2026',
    ]);
    expect(t.columnas.at(-1)).toBe('FECHA RECEPCIÓN');
    expect(t.columnas).toContain('PRECIO NETO COMPRA (sin IVA ni RE)');
  });
  it('altas de psicótropos (specs/011, FR-009e): suman al saldo y su anulación lo resta', () => {
    const base = { cn: '570681', nombre: 'DOLETHAL', lote: 'L1', unidades: 2 };
    const t = tablaPsicotropos([
      { ...base, fecha: '2026-10-01T10:00:00Z', tipo: 'ENTRADA', unidades: 5, referencia: 'REC-1' },
      { ...base, fecha: '2026-10-02T10:00:00Z', tipo: 'ALTA', referencia: 'J-1' },
      { ...base, fecha: '2026-10-02T10:00:01Z', tipo: 'ANULACIÓN ALTA', referencia: 'J-1' },
    ]);
    expect(t.filas.map((f) => [f[4], f[5], f[6], f[7]])).toEqual([
      ['ENTRADA', 5, '', 5],
      ['ALTA', 2, '', 7],
      ['ANULACIÓN ALTA', '', 2, 5],
    ]);
  });
  it('bajas de stock (specs/011): restan del saldo y su anulación lo devuelve; tabla de bajas', () => {
    const mov = (o: Partial<Parameters<typeof tablaPsicotropos>[0][number]>) => ({
      fecha: '2026-10-01T10:00:00Z',
      tipo: 'ENTRADA' as const,
      cn: '570681',
      nombre: 'DOLETHAL',
      lote: 'L1',
      unidades: 5,
      referencia: 'REC-1',
      ...o,
    });
    const t = tablaPsicotropos([
      mov({}),
      mov({ fecha: '2026-10-02T10:00:00Z', tipo: 'BAJA', unidades: 1, referencia: 'J-1' }),
      mov({ fecha: '2026-10-02T10:00:00Z', tipo: 'ANULACIÓN BAJA', unidades: 1, referencia: 'J-1' }),
      mov({ fecha: '2026-10-02T10:00:01Z', tipo: 'BAJA', unidades: 1, referencia: 'J-2' }),
    ]);
    // MOVIMIENTO, ENTRADAS, SALIDAS, SALDO
    expect(t.filas.map((f) => [f[4], f[5], f[6], f[7]])).toEqual([
      ['ENTRADA', 5, '', 5],
      ['BAJA', '', 1, 4],
      ['ANULACIÓN BAJA', 1, '', 5],
      ['BAJA', '', 1, 4],
    ]);
    const b = tablaBajas([
      {
        fecha: '2026-10-02T10:00:00Z',
        tipo: 'BAJA',
        cn: '570681',
        nombre: 'DOLETHAL',
        nregistro: null,
        lote: 'L1',
        unidades: 1,
        motivo: 'Rotura',
        nota: 'Caja rota',
        referencia: 'J-1',
        orden: 0,
      },
    ]);
    expect(b.nombre).toBe('Bajas');
    // Un movimiento justificado deja CADUCIDAD y PROVEEDOR vacíos.
    expect(b.filas[0]).toEqual([
      '02/10/2026',
      'BAJA',
      '570681',
      'DOLETHAL',
      'L1',
      '',
      1,
      'Rotura',
      '',
      'Caja rota',
      'J-1',
    ]);
  });

  it('bajas de retiradas (specs/018): caducidad, proveedor, importadas marcadas y la baja antes de su anulación', () => {
    const base = {
      tipo: 'BAJA' as const,
      cn: '570016',
      nombre: 'CLAVUBAY',
      nregistro: null,
      lote: 'R1',
      caducidad: '2026-11-30',
      unidades: 2,
      motivo: 'Caducado',
      proveedor: 'Distribuidora Uno',
      nota: null,
      orden: 1,
    };
    const b = tablaBajas([
      {
        ...base,
        tipo: 'ANULACIÓN BAJA',
        fecha: '2026-10-05T09:00:00Z',
        referencia: 'RET-2026-0001',
        origen: 'app',
      },
      { ...base, fecha: '2026-10-03', referencia: 'RET-2026-0002', origen: 'importado' },
      { ...base, fecha: '2026-10-02', referencia: 'RET-2026-0001', origen: 'app' },
    ]);
    expect(b.columnas).toEqual([
      'FECHA',
      'MOVIMIENTO',
      'CÓDIGO NACIONAL',
      'MEDICAMENTO',
      'LOTE',
      'CADUCIDAD',
      'UNIDADES',
      'MOTIVO',
      'PROVEEDOR',
      'NOTA',
      'REFERENCIA',
    ]);
    expect(b.filas.map((f) => [f[0], f[1], f[5], f[8], f[10]])).toEqual([
      ['02/10/2026', 'BAJA', '30/11/2026', 'Distribuidora Uno', 'RET-2026-0001'],
      ['03/10/2026', 'BAJA', '30/11/2026', 'Distribuidora Uno', 'RET-2026-0002 (importado)'],
      ['05/10/2026', 'ANULACIÓN BAJA', '30/11/2026', 'Distribuidora Uno', 'RET-2026-0001'],
    ]);
  });
  it('registro de psicótropos: una retirada importada se marca', () => {
    const baja = { tipo: 'BAJA', cn: '570681', nombre: 'DOLETHAL', lote: 'L1', unidades: 1 } as const;
    const t = tablaPsicotropos([
      { ...baja, fecha: '2026-10-01', referencia: 'RET-2026-0001', origen: 'importado' },
      { ...baja, fecha: '2026-10-02', referencia: 'RET-2026-0002', origen: 'app' },
    ]);
    expect(t.filas.map((f) => f[8])).toEqual(['RET-2026-0001 (importado)', 'RET-2026-0002']);
  });
  it('registro de psicótropos con saldo por medicamento y lote', () => {
    const t = tablaPsicotropos([
      {
        fecha: '2026-10-01T10:00:00Z',
        tipo: 'ENTRADA',
        cn: '570681',
        nombre: 'DOLETHAL',
        lote: 'L1',
        unidades: 3,
        referencia: 'REC-1',
      },
      {
        fecha: '2026-10-02T10:00:00Z',
        tipo: 'SALIDA',
        cn: '570681',
        nombre: 'DOLETHAL',
        lote: 'L1',
        unidades: 1,
        referencia: 'DIS-1',
      },
      {
        fecha: '2026-10-03T10:00:00Z',
        tipo: 'ANULACIÓN SALIDA',
        cn: '570681',
        nombre: 'DOLETHAL',
        lote: 'L1',
        unidades: 1,
        referencia: 'DIS-1',
      },
    ]);
    expect(t.filas.map((f) => [f[4], f[7]])).toEqual([
      ['ENTRADA', 3],
      ['SALIDA', 2],
      ['ANULACIÓN SALIDA', 3],
    ]);
  });
});

describe('DNI de quien retira (specs/023)', () => {
  it('solo aparece, al final, si se pide; las columnas de siempre no cambian', () => {
    const s = salida({ dniRetira: 'X1234567L', tieneDni: true });
    const normal = tablaTodasSalidas([s], { incluirPropietario: true });
    expect(normal.columnas).toEqual([...COLUMNAS_TODAS_SALIDAS, ...COLUMNAS_PROPIETARIO]);
    const dni = tablaTodasSalidas([s], { incluirPropietario: true, dniRetira: true });
    expect(dni.columnas).toEqual([...normal.columnas, 'DNI DE QUIEN RETIRA']);
    expect(dni.filas[0]).toEqual([...normal.filas[0]!, 'X1234567L']);
    for (const p of ['A', 'B', 'C'] as const)
      expect(
        JSON.stringify(
          tablasSalidas([{ ...s, conReceta: p === 'A', canal: p === 'C' ? 'online' : 'presencial' }], p, {
            incluirPropietario: true,
            internas: 'final',
          }),
        ),
      ).not.toContain('X1234567L');
  });

  it('el contacto de una venta sin receta en la tienda no sale; en la exportación justificada, sí (specs/036)', () => {
    const prop = (o: Partial<Salida>, dniRetira = false) =>
      tablaTodasSalidas([salida(o)], { incluirPropietario: true, dniRetira }).filas[0]!.slice(
        COLUMNAS_TODAS_SALIDAS.length,
        COLUMNAS_TODAS_SALIDAS.length + COLUMNAS_PROPIETARIO.length,
      );
    const datos = ['Titular', '600', '****5678Z', 'Calle 2'];
    expect(prop({ conReceta: false })).toEqual(['', '', '', '']);
    expect(prop({ conReceta: true })).toEqual(datos);
    expect(prop({ conReceta: false, canal: 'online' })).toEqual(datos);
    expect(prop({ conReceta: false }, true)).toEqual(datos);
  });

  it('salidasConDni sigue el orden de las filas y no sale en los ficheros', async () => {
    const id = 'id-que-no-sale';
    const tarde = salida({ id, lote: 'TARDE', tieneDni: true, fechaVenta: '2026-10-20' });
    const pronto = salida({ id: 'd2', lote: 'PRONTO', tieneDni: false, fechaVenta: '2026-10-01' });
    const t = tablaTodasSalidas([tarde, pronto]);
    const iLote = t.columnas.indexOf('LOTE');
    expect(t.filas.map((f) => f[iLote])).toEqual(['PRONTO', 'TARDE']);
    expect(t.salidasConDni).toEqual([null, id]);
    const o = { incluirPropietario: false, internas: 'ninguna' } as const;
    expect(tablasSalidas([tarde, pronto], 'A', o)[0]!.salidasConDni).toEqual([id, null]);
    expect(tablasSalidas([tarde, pronto], 'A', { ...o, internas: 'final' })[0]!.salidasConDni).toEqual([
      id,
      null,
    ]);

    const { salidasConDni: _, ...sin } = t;
    expect(aCsv(t)).toBe(aCsv(sin));
    expect(aCsv(t)).not.toContain(id);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await aXlsx([t])) as never);
    expect(JSON.stringify(wb.worksheets.map((w) => w.getSheetValues()))).not.toContain(id);
  });
});
