/** Panel de análisis (specs/026): periodo y filtros en la dirección, y textos de las cifras. Funciones puras. */
import {
  ActividadQuery,
  BLOQUES_ANALISIS,
  FILTROS_LOCALIDAD,
  FILTROS_SIN_EFECTO,
  type BloqueAnalisis,
  type FiltrosAnalisis,
  type PeriodoAnalisis,
} from '@mmx/shared';

export type ConsultaAnalisis = keyof typeof FILTROS_SIN_EFECTO;
export type Filtro = keyof FiltrosAnalisis;
export type BusquedaAnalisis = Partial<PeriodoAnalisis> & FiltrosAnalisis;

export const NOMBRE_FILTRO: Record<Filtro, string> = {
  medicamento: 'medicamento',
  especie: 'especie',
  tipo: 'tipo de salida',
  localidadCliente: 'localidad del cliente',
  localidadCentro: 'localidad del centro',
};
export const FILTROS = Object.keys(NOMBRE_FILTRO) as Filtro[];
const esLocalidad = (f: Filtro) => (FILTROS_LOCALIDAD as readonly Filtro[]).includes(f);

/** Pone o quita un filtro. El de localidad va solo: al ponerlo se quitan los demás, y al revés. */
export function conFiltro(b: BusquedaAnalisis, f: Filtro, valor: string | undefined): BusquedaAnalisis {
  const r = { ...b };
  for (const k of FILTROS) if (k === f || (valor && (esLocalidad(f) || esLocalidad(k)))) delete r[k];
  return valor ? { ...r, [f]: valor } : r;
}

// ── Periodo ──────────────────────────────────────────────────────────────────
const iso = (d: Date) => d.toISOString().slice(0, 10);
const masDias = (dia: string, n: number) => iso(new Date(Date.parse(dia) + n * 86_400_000));
/** Día 1 de `n` meses antes. */
const inicioMes = (dia: string, n = 0) =>
  iso(new Date(Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) - 1 - n, 1)));

/** Periodos predefinidos (research R11): meses completos más el actual hasta `hoy` (día en Madrid). */
export function periodos(hoy: string) {
  const mes = inicioMes(hoy);
  return [
    { id: 'mes', texto: 'Mes actual', desde: mes, hasta: hoy },
    { id: 'anterior', texto: 'Mes anterior', desde: inicioMes(hoy, 1), hasta: masDias(mes, -1) },
    { id: '3meses', texto: 'Últimos 3 meses', desde: inicioMes(hoy, 2), hasta: hoy },
    { id: 'anio', texto: 'Último año', desde: inicioMes(hoy, 11), hasta: hoy },
  ] as const;
}

/** Por qué no vale un periodo, o nulo. Las mismas reglas que la API. */
export function errorPeriodo(p: PeriodoAnalisis, hoy: string): string | null {
  const r = ActividadQuery.safeParse({ desde: p.desde, hasta: p.hasta });
  if (!p.desde || !p.hasta) return 'Indica las dos fechas';
  if (p.hasta > hoy) return 'La fecha final no puede ser posterior a hoy';
  return r.success ? null : (r.error.issues[0]?.message ?? 'Las fechas no son válidas');
}

/** Lee la dirección; lo que no es válido se ignora sin avisar. */
export function leerAnalisis(s: Record<string, unknown>, hoy: string): BusquedaAnalisis {
  let r: BusquedaAnalisis = {};
  const periodo = { desde: String(s.desde ?? ''), hasta: String(s.hasta ?? '') };
  if (!errorPeriodo(periodo, hoy)) Object.assign(r, periodo);
  for (const f of FILTROS) {
    // El router convierte en número un código nacional escrito a mano en la dirección.
    const v = ActividadQuery.safeParse({ desde: hoy, hasta: hoy, [f]: String(s[f] ?? '') });
    if (v.success && v.data[f]) r = conFiltro(r, f, v.data[f]);
  }
  return r;
}

export function periodoDe(b: BusquedaAnalisis, hoy: string): PeriodoAnalisis {
  if (b.desde && b.hasta) return { desde: b.desde, hasta: b.hasta };
  const { desde, hasta } = periodos(hoy).find((p) => p.id === '3meses')!;
  return { desde, hasta };
}

/** Parámetros de una consulta: solo los filtros que admite. */
export function parametros(c: ConsultaAnalisis, p: PeriodoAnalisis, f: FiltrosAnalisis): string {
  const q = new URLSearchParams({ desde: p.desde, hasta: p.hasta });
  const fuera = FILTROS_SIN_EFECTO[c] as readonly Filtro[];
  for (const k of FILTROS) if (f[k] && !fuera.includes(k)) q.set(k, f[k]);
  return q.toString();
}
export const urlDescarga = (b: BloqueAnalisis, p: PeriodoAnalisis, f: FiltrosAnalisis) =>
  `/api/analisis/descarga?bloque=${b}&${parametros(BLOQUES_ANALISIS[b], p, f)}`;

/** Aviso de los filtros activos que no afectan a una consulta, o nulo. */
export function avisoSinEfecto(c: ConsultaAnalisis, f: FiltrosAnalisis): string | null {
  const xs = (FILTROS_SIN_EFECTO[c] as readonly Filtro[]).filter((k) => f[k]).map((k) => NOMBRE_FILTRO[k]);
  if (!xs.length) return null;
  return xs.length === 1
    ? `El filtro de ${xs[0]} no se aplica aquí`
    : `Los filtros de ${xs.slice(0, -1).join(', ')} y ${xs.at(-1)} no se aplican aquí`;
}

// ── Cifras ───────────────────────────────────────────────────────────────────
const NUMERO = new Intl.NumberFormat('es-ES');
export const numero = (n: number) => NUMERO.format(n);
export const cuantas = (n: number, una: string, varias: string) => `${numero(n)} ${n === 1 ? una : varias}`;
export const pct = (n: number) => `${NUMERO.format(n)} %`;
/** Porcentaje con un decimal, como los de la API. */
export const pctDe = (parte: number, total: number) => pct(Math.round((parte / total) * 1000) / 10);

/** Variación con signo; sin juicio: subir no es bueno ni malo por sí mismo. */
export function variacion({ actual, anterior }: { actual: number; anterior: number | null }): string {
  if (anterior === null) return 'Sin datos anteriores';
  if (actual === anterior) return 'Igual que en el periodo anterior';
  if (anterior === 0) return 'En el periodo anterior, 0';
  const v = (Math.abs(actual - anterior) / anterior) * 100;
  return `${actual > anterior ? '+' : '−'}${v < 1 ? 'menos de 1' : numero(Math.round(v))} %`;
}

export const PRIMEROS = 10;
/** Los diez primeros y cuántos quedan para «Otros». */
export function primeros<T>(filas: T[], todos: boolean): { visibles: T[]; resto: T[] } {
  return todos || filas.length <= PRIMEROS
    ? { visibles: filas, resto: [] }
    : { visibles: filas.slice(0, PRIMEROS), resto: filas.slice(PRIMEROS) };
}

/** Nombre de un filtro activo; nulo si no hay datos con esa clave en el periodo. */
export const nombreFiltro = (clave: string, ...listas: { clave: string; nombre: string }[][]) =>
  listas.flat().find((o) => o.clave === clave || (/^\d{7}$/.test(clave) && o.clave === clave.slice(0, 6)))
    ?.nombre ?? null;

/** El menú y «Ir a una pantalla» ocultan el panel si está desactivado, además de por rol. */
export const pantallaActiva = (id: string, config: { analisisHabilitado?: boolean } | null) =>
  id !== 'analisis' || Boolean(config?.analisisHabilitado);
