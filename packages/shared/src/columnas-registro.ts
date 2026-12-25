/**
 * Qué columnas de los registros son el medicamento, las esenciales y las numéricas (specs/025). Va por nombre porque
 * la API solo manda nombres; `packages/reports/test/columnas-registro.test.ts` lo compara con los registros reales.
 */
const UNIDADES = [
  'UNIDADES',
  'UNIDADES DISPENSADAS',
  'ENTRADAS',
  'SALIDAS',
  'SALDO',
  'ENTRADA (UDS.)',
  'SALIDA (UDS.)',
];
const MEDICAMENTO = new Set(['NOMBRE DEL FÁRMACO', 'MEDICAMENTO']);
const NUMERICAS = new Set([
  ...UNIDADES,
  'PRECIO NETO COMPRA (sin IVA ni RE)',
  'IVA %',
  'RE %',
  'PRECIO COSTE',
]);
const ESENCIALES = new Set([
  ...MEDICAMENTO,
  ...UNIDADES,
  'CÓDIGO NACIONAL',
  'LOTE',
  'CADUCIDAD',
  'FECHA',
  'FECHA VENTA',
  'FECHA COMPRA',
  'FECHA RECEPCIÓN',
  'TIPO DE SALIDA',
  'MOVIMIENTO',
  'MOTIVO',
  'Nº RECETA',
  'Nº ALBARÁN',
  'DOCUMENTO',
  'REFERENCIA',
  'ANULADA (S/N)',
]);

/** Índice de la columna del medicamento; -1 si no la hay. */
export const columnaMedicamento = (columnas: readonly string[]): number =>
  columnas.findIndex((c) => MEDICAMENTO.has(c));

export const esNumerica = (columna: string): boolean => NUMERICAS.has(columna);

/** Las que oculta «Solo lo esencial». */
export const noEsenciales = (columnas: readonly string[]): string[] =>
  columnas.filter((c) => !ESENCIALES.has(c));
