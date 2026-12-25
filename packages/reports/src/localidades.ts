import type {
  Actividad,
  BloqueAnalisis,
  Clasificacion,
  FilaClasificacion,
  FiltrosAnalisis,
  Localidades,
  PeriodoAnalisis,
  RepartoLocalidades,
} from '@mmx/shared';
import {
  agregarActividad,
  clasificar,
  claseReceta,
  claveNombre,
  claveTexto,
  huella,
  memo,
  porcentaje,
  primeraEntrega,
  recetasDistintas,
  refEspecie,
  refMedicamento,
  type SalidaAnalisis,
} from './analisis';
import { fechaEs, type Tabla } from './formato';
import INE from './municipios-ine.json';
import { sumarDias } from './semanal';

/**
 * Localidades de las entregas sin datos personales (specs/026, US4). Los datos del titular solo se usan aquí, en
 * memoria: no se registran, no se guardan y no salen en ningún error.
 */
export interface EntregaTitular {
  /** El de su `SalidaAnalisis`. */
  id: string;
  /** Día en Madrid. */
  fecha: string;
  dni: string | null;
  nombre: string | null;
  telefono: string | null;
  direccion: string | null;
  recetaId: string | null;
  /** Solo para contar cuántos hay y deducir la localidad del centro: nunca sale de aquí (FR-013). */
  prescriptor: { numColegiado: string | null; centro: string | null; direccion: string | null } | null;
}

/** Titulares, veterinarios o centros distintos que debe haber detrás de una cifra de una localidad (FR-020, FR-031). */
const MIN_TITULARES = 5;

// ── Municipios (INE) ─────────────────────────────────────────────────────────
/** Provincias que no se llaman como su capital: en ellas, el nombre de la capital solo puede ser el municipio. */
const PROVINCIA: Record<string, string> = {
  '01': 'Álava',
  '07': 'Illes Balears',
  '20': 'Gipuzkoa',
  '26': 'La Rioja',
  '31': 'Navarra',
  '33': 'Asturias',
  '35': 'Las Palmas',
  '39': 'Cantabria',
  '48': 'Bizkaia',
};
/** Capitales que dan nombre a su provincia. */
const CAPITALES = new Set(
  (
    '02003 03014 04013 05019 06015 08019 09059 10037 11012 12040 13034 14021 15030 16078 17079 18087 19130 21041 ' +
    '22125 23050 24089 25120 27028 28079 29067 30030 32054 34120 36038 37274 38038 40194 41091 42173 43148 44216 ' +
    '45168 46250 47186 49275 50297 51001 52001'
  ).split(' '),
);

const NOMBRES = new Map(INE.municipios as [string, string][]);
/** «Coruña, A» → «A Coruña»; «Hospitalet de Llobregat, L'» → «L'Hospitalet de Llobregat». */
const enOrden = (n: string) =>
  n.replace(/^(.+), (\S+)$/, (_t, resto: string, art: string) =>
    art.endsWith("'") ? `${art}${resto}` : `${art} ${resto}`,
  );
const nombreOficial = (n: string) => n.split('/').map(enOrden).join('/');

const EXACTOS = new Map<string, Set<string>>();
/** Nombre sin su artículo: solo si no hay coincidencia exacta («Coruña», «La Coruña»). */
const SIN_ARTICULO = new Map<string, Set<string>>();
const anotar = (m: Map<string, Set<string>>, texto: string, codigo: string) => {
  const k = claveTexto(texto);
  m.set(k, (m.get(k) ?? new Set()).add(codigo));
};
for (const [codigo, nombre] of NOMBRES) {
  for (const v of new Set([nombre, ...nombre.split('/')])) {
    anotar(EXACTOS, enOrden(v), codigo);
    const articulo = /^(.+), \S+$/.exec(v);
    if (articulo) anotar(SIN_ARTICULO, articulo[1]!, codigo);
  }
}

const buscar = (segmento: string): Set<string> | undefined => {
  const k = claveTexto(segmento);
  return EXACTOS.get(k) ?? SIN_ARTICULO.get(k) ?? SIN_ARTICULO.get(k.replace(/^(el|la|los|las|a|o) /, ''));
};

const conProvincia = (codigo: string) => {
  const nombre = NOMBRES.get(codigo)!;
  const oficial = nombreOficial(nombre);
  if (EXACTOS.get(claveTexto(enOrden(nombre)))!.size === 1) return oficial;
  // Hay otro con el mismo nombre: se añade la provincia para distinguirlos.
  const p = codigo.slice(0, 2);
  const capital = [...CAPITALES].find((c) => c.startsWith(p));
  return `${oficial} (${PROVINCIA[p] ?? nombreOficial(NOMBRES.get(capital!)!)})`;
};

/**
 * Municipio de una dirección, o nulo si no hay uno solo posible: nunca se adivina (research R6). Se comparan
 * segmentos completos, para que «Calle Toledo 5, Madrid» no cuente como Toledo.
 */
export function municipioDe(direccion: string | null): string | null {
  if (!direccion) return null;
  const postales = [...new Set(direccion.match(/\b\d{5}\b/g) ?? [])];
  const provincias = new Set(postales.map((c) => c.slice(0, 2)));
  if (provincias.size > 1) return null;
  const candidatos = new Set<string>();
  for (const trozo of direccion.replace(/\b\d{5}\b/g, ' ').split(/[,;()\r\n]/)) {
    // Primero con sus guiones («Vitoria-Gasteiz»); si no es un municipio, por partes («Madrid - Alcobendas»).
    const entero = buscar(trozo);
    for (const c of entero ?? trozo.split('-').flatMap((x) => [...(buscar(x) ?? [])])) candidatos.add(c);
  }
  let posibles = [...candidatos].filter((c) => !provincias.size || provincias.has(c.slice(0, 2)));
  // «Alcobendas, Madrid»: Madrid es la provincia. Descarta también homónimos de otra.
  const provincia = posibles.filter((c) => CAPITALES.has(c));
  if (provincia.length === 1) {
    const otros = posibles.filter((c) => c !== provincia[0] && c.startsWith(provincia[0]!.slice(0, 2)));
    if (otros.length) posibles = otros;
    // Los códigos de una capital empiezan por 0 tras la provincia: «28100 Madrid» es la provincia, no la ciudad.
    else if (postales.length && !postales.some((c) => c[2] === '0')) return null;
  }
  return posibles.length === 1 ? conProvincia(posibles[0]!) : null;
}

// ── Recuento ─────────────────────────────────────────────────────────────────
/** Meses naturales completos dentro del periodo, o nulo si no hay ninguno (FR-022). */
export function mesesCompletos({ desde, hasta }: PeriodoAnalisis): PeriodoAnalisis | null {
  const primero = (iso: string) => `${iso.slice(0, 7)}-01`;
  const ini = desde.endsWith('-01') ? desde : primero(sumarDias(primero(desde), 32));
  // El día siguiente a `hasta` es día 1 solo si el último mes está entero.
  const fin = sumarDias(primero(sumarDias(hasta, 1)), -1);
  return ini <= fin ? { desde: ini, hasta: fin } : null;
}

export type Persona = Pick<EntregaTitular, 'dni' | 'nombre' | 'telefono'>;
const dniDe = (p: Persona) => (p.dni ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const contactoDe = (p: Persona, texto = claveNombre as (s: string) => string) => {
  const nombre = texto(p.nombre ?? '');
  const telefono = (p.telefono ?? '').replace(/\D/g, '').slice(-9);
  return nombre && telefono ? `${nombre}|${telefono}` : '';
};
/** Datos que identifican a una persona: basta con que coincida uno para respetar su oposición (FR-033). */
export const clavesPersona = (p: Persona) =>
  [dniDe(p) && `dni:${dniDe(p)}`, contactoDe(p) && `contacto:${contactoDe(p)}`].filter(Boolean);

/** Quién es el titular, para contar distintos (research R7); nulo si no se puede distinguir. */
function identificador(entregas: EntregaTitular[]) {
  const dni = dniDe;
  const texto = memo(claveNombre);
  const contacto = (e: EntregaTitular) => contactoDe(e, texto);
  const dnis = new Map<string, string>();
  for (const e of entregas) if (dni(e) && contacto(e)) dnis.set(contacto(e), dni(e));
  return (e: EntregaTitular): string | null => dni(e) || dnis.get(contacto(e)) || contacto(e) || null;
}

/** Lo necesario para contar personas y centros distintos, sin sus nombres. Solo en memoria. */
interface Localizada {
  id: string;
  fecha: string;
  recetaId: string | null;
  titular: string | null;
  veterinario: string | null;
  centro: string | null;
  localidadCliente: string | null;
  localidadCentro: string | null;
}

/**
 * Del número de colegiado se compara solo el último grupo de cifras («28/0777» y «777»): unir a dos personas es
 * prudente; contar a una dos veces, no.
 */
function localizar(entregas: EntregaTitular[]): Localizada[] {
  const quien = identificador(entregas);
  const municipio = memo(municipioDe);
  const centro = memo(claveNombre);
  const colegiado = memo(
    (s) =>
      s
        .match(/\d+/g)
        ?.at(-1)
        ?.replace(/^0+(?=.)/, '') ?? null,
  );
  // Un centro por veterinario y mes: cada receta puede escribirlo de otra forma, y eso no son más centros.
  const centros = new Map<string, string>();
  const claveCentro = (e: EntregaTitular) =>
    `${mes(e.fecha)}|${colegiado(e.prescriptor?.numColegiado ?? '')}`;
  for (const e of entregas) {
    const nuevo = centro(e.prescriptor?.centro ?? '');
    const previo = centros.get(claveCentro(e));
    if (nuevo && (!previo || nuevo < previo)) centros.set(claveCentro(e), nuevo);
  }
  return entregas.map((e) => ({
    id: e.id,
    fecha: e.fecha,
    recetaId: e.recetaId,
    // Solo con receta: si no, una localidad llegaría al mínimo con clientes que su filtro no incluye.
    titular: e.recetaId === null ? null : quien(e),
    veterinario: colegiado(e.prescriptor?.numColegiado ?? ''),
    centro: centro(e.prescriptor?.centro ?? '') ? centros.get(claveCentro(e))! : null,
    localidadCliente: municipio(e.direccion ?? ''),
    localidadCentro: municipio(e.prescriptor?.direccion ?? ''),
  }));
}

/**
 * Una cifra ligada a una localidad necesita detrás 5 titulares, 5 veterinarios y 5 centros distintos (FR-031). Los tres:
 * las recetas de los clientes de un pueblo con un solo veterinario serían las de ese veterinario.
 */
const distintos = (xs: Localizada[], k: 'titular' | 'veterinario' | 'centro') => {
  const vistos = new Set<string>();
  for (const x of xs) if (x[k]) vistos.add(x[k]);
  return vistos.size;
};
const reuneMinimo = (xs: Localizada[]) =>
  (['titular', 'veterinario', 'centro'] as const).every((k) => distintos(xs, k) >= MIN_TITULARES);

function porClave<T, K>(xs: T[], clave: (x: T) => K): Map<K, T[]> {
  const g = new Map<K, T[]>();
  for (const x of xs) {
    const k = clave(x);
    const lista = g.get(k);
    if (lista) lista.push(x);
    else g.set(k, [x]);
  }
  return g;
}

const mes = (fecha: string) => fecha.slice(0, 7);
const porMes = (xs: Localizada[]) => porClave(xs, (x) => mes(x.fecha));

/**
 * Claves que se pueden mostrar. Se decide mes a mes y solo valen las visibles en todos los meses en que tienen datos: si
 * no, la resta de dos periodos daría el mes oculto. En cada mes, si las que no reúnen el mínimo tampoco lo reúnen juntas,
 * se ocultan con ellas las siguientes más pequeñas, para que el total menos lo visible no las delate.
 */
function visibles<T extends Localizada, K>(xs: T[], clave: (x: T) => K): Set<K> {
  const ocultas = new Set<K>();
  for (const delMes of porMes(xs).values()) {
    const grupos = [...porClave(delMes as T[], clave)].sort(
      ([a, x], [b, y]) => y.length - x.length || String(a).localeCompare(String(b), 'es'),
    );
    const bastan = grupos.filter(([, g]) => reuneMinimo(g));
    let resto: T[] = [];
    for (const [k, g] of grupos)
      if (!reuneMinimo(g)) {
        ocultas.add(k);
        resto = resto.concat(g);
      }
    while (resto.length && bastan.length && !reuneMinimo(resto)) {
      const [k, g] = bastan.pop()!;
      ocultas.add(k);
      resto = resto.concat(g);
    }
  }
  return new Set(xs.map(clave).filter((k) => !ocultas.has(k)));
}

const conLocalidad = (xs: Localizada[], campo: 'localidadCliente' | 'localidadCentro') =>
  xs.filter((x) => x[campo] !== null);

function repartir(
  xs: Localizada[],
  campo: 'localidadCliente' | 'localidadCentro',
  medida: (xs: Localizada[]) => number,
): RepartoLocalidades {
  const conocidas = conLocalidad(xs, campo);
  const nombrables = visibles(conocidas, (x) => x[campo]);
  const resto = conocidas.filter((x) => !nombrables.has(x[campo]));
  // Si «Otras localidades» no llega al mínimo, tampoco se da nada que permita restar (FR-021).
  const ocultas = ![...porMes(resto).values()].every(reuneMinimo);
  const { filas, sinIdentificar } = clasificar([
    ...[...porClave(conocidas, (x) => x[campo])]
      .filter(([nombre]) => nombrables.has(nombre))
      .map(([nombre, g]) => ({ clave: nombre, nombre: nombre ?? '', valor: medida(g) })),
    ...(ocultas ? [] : [{ clave: null, nombre: '', valor: medida(resto) }]),
  ]);
  const total = medida(xs);
  return {
    filas: filas.map(({ nombre, valor, porcentaje: p }) => ({ nombre, valor, porcentaje: p })),
    otras: sinIdentificar,
    ocultas,
    cobertura:
      ocultas || !total ? null : porcentaje(total - medida(xs.filter((x) => x[campo] === null)), total),
  };
}

const SIN_REPARTO: RepartoLocalidades = { filas: [], otras: null, ocultas: false, cobertura: null };
export const claveLocalidad = (nombre: string) => huella('localidad', nombre);

export function agregarLocalidades(
  titulares: EntregaTitular[],
  periodo: PeriodoAnalisis,
): Omit<Localidades, 'generadoAt'> {
  const meses = mesesCompletos(periodo);
  if (!meses)
    return { meses, clientes: SIN_REPARTO, centros: SIN_REPARTO, opciones: { clientes: [], centros: [] } };
  const entregas = localizar(titulares.filter((e) => e.fecha >= meses.desde && e.fecha <= meses.hasta));
  const opciones = (campo: 'localidadCliente' | 'localidadCentro') =>
    [...visibles(conLocalidad(entregas, campo), (e) => e[campo]!)]
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map((nombre) => ({ clave: claveLocalidad(nombre), nombre }));
  return {
    meses,
    clientes: repartir(entregas, 'localidadCliente', (xs) => xs.length),
    centros: repartir(entregas, 'localidadCentro', recetasDistintas),
    opciones: { clientes: opciones('localidadCliente'), centros: opciones('localidadCentro') },
  };
}

// ── Actividad de una localidad ───────────────────────────────────────────────
type SalidaLocalizada = SalidaAnalisis & Localizada;
/** Junta en «Agrupados por privacidad» las filas que no se pueden mostrar. */
function proteger<F extends FilaClasificacion & { acumulado?: number }>(
  c: Clasificacion<F>,
  recetas: SalidaLocalizada[],
  clave: (s: SalidaLocalizada) => string | null,
): Clasificacion<F> {
  const sePuede = visibles(recetas, clave);
  const todas = [
    ...c.filas.map((fila) => ({ clave: fila.clave as string | null, valor: fila.valor, fila })),
    ...(c.sinIdentificar ? [{ clave: null, valor: c.sinIdentificar.valor, fila: null }] : []),
  ];
  const aLaVista = todas.filter((x) => sePuede.has(x.clave));
  const total = todas.reduce((n, x) => n + x.valor, 0);
  const agrupado = total - aLaVista.reduce((n, x) => n + x.valor, 0);
  let suma = 0;
  return {
    filas: aLaVista.flatMap(({ fila }) => {
      if (!fila) return [];
      suma += fila.valor;
      // Solo con las visibles: si no, la diferencia entre dos filas daría una agrupada.
      return [fila.acumulado === undefined ? fila : { ...fila, acumulado: porcentaje(suma, total) }];
    }),
    sinIdentificar: aLaVista.some((x) => !x.fila) ? c.sinIdentificar : null,
    agrupadas: agrupado ? { valor: agrupado, porcentaje: porcentaje(agrupado, total) } : null,
    cobertura: null,
  };
}

/**
 * Actividad de los clientes o de los centros de una localidad, en meses completos; nula si no se puede dar sin
 * identificar a nadie. `salidas` y `titulares` son los de esos meses.
 */
export function actividadDeLocalidad(
  salidas: SalidaAnalisis[],
  titulares: EntregaTitular[],
  meses: PeriodoAnalisis,
  filtros: Pick<FiltrosAnalisis, 'localidadCliente' | 'localidadCentro'>,
): Omit<Actividad, 'generadoAt'> | null {
  const [campo, clave] = filtros.localidadCliente
    ? (['localidadCliente', filtros.localidadCliente] as const)
    : (['localidadCentro', filtros.localidadCentro] as const);
  const entregas = localizar(titulares);
  const localidad = [...visibles(conLocalidad(entregas, campo), (e) => e[campo]!)].find(
    (nombre) => claveLocalidad(nombre) === clave,
  );
  if (!localidad) return null;
  const deEllas = new Map(
    entregas.filter((e) => e.recetaId !== null && e[campo] === localidad).map((e) => [e.id, e]),
  );
  const recetas = salidas.flatMap((s): SalidaLocalizada[] => {
    const e = deEllas.get(s.id);
    return e ? [{ ...s, ...e }] : [];
  });
  if (!reuneMinimo(recetas)) return null;
  const a = agregarActividad(recetas, meses, {}, 'mes');
  const med = refMedicamento();
  const especie = refEspecie();
  const basta = (grupos: Iterable<Localizada[]>) => [...grupos].every(reuneMinimo);
  const primera = primeraEntrega(recetas);
  const parte = (p: Actividad['antibioticos'], dato: (s: SalidaAnalisis) => boolean | null) => {
    const clase = claseReceta(recetas, dato);
    const grupos = porClave(recetas, (r) => clase.get(r.recetaId!));
    return [...grupos.values()].every((g) => basta(porMes(g).values())) ? p : null;
  };
  return {
    ...a,
    meses,
    cifras: { ...a.cifras, fracciones: null, sinEnvases: null },
    evolucion: basta(porClave(recetas, (r) => mes(primera.get(r.recetaId!)!)).values()) ? a.evolucion : [],
    masRecetados: proteger(a.masRecetados, recetas, (r) => med(r.prescrito).clave),
    masDispensados: proteger(a.masDispensados, recetas, (r) => med(r.dispensado).clave),
    especies: proteger(a.especies, recetas, (r) => especie(r.especie)?.clave ?? null),
    sustituciones: parte(a.sustituciones, (r) => r.sustitucion),
    antibioticos: parte(a.antibioticos, (r) => r.antibiotico),
    // Las del periodo entero, como sin filtro: las de la localidad dirían qué se ha recetado en ella.
    opciones: agregarActividad(salidas, meses, {}).opciones,
  };
}

export function tablaLocalidades(bloque: BloqueAnalisis, l: Omit<Localidades, 'generadoAt'>): Tabla {
  const deCentros = bloque === 'localidades-centros';
  const r = deCentros ? l.centros : l.clientes;
  return {
    nombre: deCentros ? 'Localidades de los centros' : 'Localidades de los clientes',
    columnas: ['LOCALIDAD', deCentros ? 'RECETAS' : 'ENTREGAS', 'PORCENTAJE', 'MESES'],
    filas: [
      ...r.filas.map((f) => [f.nombre, f.valor, f.porcentaje]),
      ...(r.otras ? [['Otras localidades', r.otras.valor, r.otras.porcentaje]] : []),
      ...(r.ocultas ? [['Hay localidades que no se muestran por privacidad', '', '']] : []),
    ].map((f) => [...f, l.meses ? `${fechaEs(l.meses.desde)} a ${fechaEs(l.meses.hasta)}` : '']),
  };
}
