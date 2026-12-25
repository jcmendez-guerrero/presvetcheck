import { columnaMedicamento, normalizeText, type FichaMedicamento, type TotalesFicha } from '@mmx/shared';
import { fecha } from './textos';

/** Tabla de Registros en pantalla (specs/020): filtrar, ordenar y copiar, sin E/S. */
export type Celda = string | number | null;
export interface Tabla {
  nombre: string;
  columnas: string[];
  filas: Celda[][];
  /** Por cada fila, el id de la salida si tiene algún DNI; solo lo recibe administración (specs/023). */
  salidasConDni?: (string | null)[];
}
export interface Filtros {
  general: string;
  /** Texto por índice de columna. */
  porColumna: Record<number, string>;
}
export interface Orden {
  columna: number;
  sentido: 'asc' | 'desc';
}
export const SIN_FILTROS: Filtros = { general: '', porColumna: {} };

const texto = (v: Celda | undefined) => String(v ?? '');

/** Texto normalizado de cada celda: se calcula una vez por tabla. */
export const indexar = (t: Tabla): string[][] => t.filas.map((f) => f.map((v) => normalizeText(texto(v))));

/** Índices de las filas que cumplen el buscador general y todos los filtros de columna. */
export function filtrar(indice: string[][], f: Filtros): number[] {
  const general = normalizeText(f.general);
  const columnas = Object.entries(f.porColumna)
    .map(([c, v]) => [Number(c), normalizeText(v)] as const)
    .filter(([, v]) => v);
  return indice.flatMap((fila, i) =>
    (!general || fila.some((c) => c.includes(general))) &&
    columnas.every(([c, v]) => (fila[c] ?? '').includes(v))
      ? [i]
      : [],
  );
}

/** Filtros que están actuando, la búsqueda primero (`columna: null`). Los que no filtran nada no cuentan. */
export function filtrosActivos(
  columnas: string[],
  f: Filtros,
): { columna: number | null; nombre: string; texto: string }[] {
  return [
    { columna: null, nombre: 'Búsqueda', texto: f.general },
    ...columnas.map((nombre, columna) => ({ columna, nombre, texto: f.porColumna[columna] ?? '' })),
  ].filter((x) => normalizeText(x.texto));
}

/** Índices que se pintan: el medicamento (o la primera columna, si no lo hay) y el resto sin las ocultas. */
export function enPantalla(columnas: string[], ocultas: string[]): number[] {
  const fija = Math.max(0, columnaMedicamento(columnas));
  return [fija, ...columnas.keys()].filter(
    (i, k) => k === 0 || (i !== fija && !ocultas.includes(columnas[i]!)),
  );
}

const FECHA = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const NUMERO = /^-?\d+(?:[.,]\d+)?$/;
const colador = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

/** Ordena los índices. El tipo se decide por columna entera para no comparar un número con un texto; vacías al final. */
export function ordenar(t: Tabla, indices: number[], orden: Orden | null): number[] {
  if (!orden) return indices;
  const valor = (i: number) => texto(t.filas[i]?.[orden.columna]);
  const llenas = indices.filter((i) => valor(i) !== '');
  const vacias = indices.filter((i) => valor(i) === '');
  const signo = orden.sentido === 'asc' ? 1 : -1;
  const por = (clave: (v: string) => number) => {
    const claves = new Map(llenas.map((i) => [i, clave(valor(i))]));
    return (a: number, b: number) => signo * (claves.get(a)! - claves.get(b)!);
  };
  const comparar = llenas.every((i) => FECHA.test(valor(i)))
    ? por((v) => Number(v.replace(FECHA, '$3$2$1')))
    : llenas.every((i) => NUMERO.test(valor(i)))
      ? por((v) => Number(v.replace(',', '.')))
      : (a: number, b: number) => signo * colador.compare(valor(a), valor(b));
  return [...llenas.sort(comparar), ...vacias];
}

/** Celda para pegar en una hoja de cálculo: en una sola celda y sin que se ejecute como fórmula. */
function celdaHoja(v: Celda): string {
  let s = texto(v);
  if (/^[=@]/.test(s) || /^[+-](?![\d\s.,]*$)/.test(s)) s = `'${s}`;
  return /["\t\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function filaParaHoja(columnas: string[], fila: Celda[], conCabecera: boolean): string {
  return (conCabecera ? [columnas, fila] : [fila]).map((f) => f.map(celdaHoja).join('\t')).join('\n');
}

export const filaComoTexto = (columnas: string[], fila: Celda[]): string =>
  columnas.map((c, i) => `${c}: ${texto(fila[i]) || '—'}`).join('\n');

/** «entradas 10, salidas 3, bajas 1»; las altas solo si las hay. */
export const textoTotales = (t: TotalesFicha): string =>
  [
    `entradas ${t.entradas}`,
    `salidas ${t.salidas}${t.conFracciones ? ' (y fracciones aparte)' : ''}`,
    `bajas ${t.bajas}`,
    ...(t.altas ? [`altas justificadas ${t.altas}`] : []),
  ].join(', ');

/** Datos del medicamento, en el orden en que se enseñan y se copian. */
export function datosFicha(f: FichaMedicamento): [string, string][] {
  const c = f.catalogo;
  return [
    ['Código nacional', f.cn],
    ...(c
      ? ([
          ['Número de registro', c.nregistro],
          ['Principio activo', c.principiosActivos ?? '—'],
          ['Forma farmacéutica', c.forma ?? '—'],
          ['Laboratorio titular', c.labtitular ?? '—'],
          ['Prescripción', c.receta ? 'Con receta' : 'Sin receta'],
          ['Psicótropo', c.psicotropo ? 'Sí' : 'No'],
          ['Estupefaciente', c.estupefaciente ? 'Sí' : 'No'],
          ['Datos del catálogo a fecha de', fecha(c.actualizadoAt)],
        ] satisfies [string, string][])
      : []),
  ];
}

export function fichaComoTexto(f: FichaMedicamento): string {
  return [
    f.nombre,
    ...datosFicha(f).map(([k, v]) => `${k}: ${v}`),
    '',
    `Movimientos del ${fecha(f.desde)} al ${fecha(f.hasta)} (no es el stock actual)`,
    ...f.lotes.map((l) => {
      const cad = l.caducidades.length ? ` (caducidad ${l.caducidades.map(fecha).join(', ')})` : '';
      return `${l.lote ? `Lote ${l.lote}` : 'Sin lote'}${cad}: ${textoTotales(l.totales)}`;
    }),
    `Total del periodo: ${textoTotales(f.totales)}`,
  ].join('\n');
}
