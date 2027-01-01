import { normalizeText, type EspeciesRules } from '@mmx/shared';
import { especiesEquivalentes } from './medicamento';

/** Entrada del diccionario de especies de destino de CIMAVet. `usos`: medicamentos autorizados para ella. */
export interface EspecieMaestra {
  id: number;
  nombre: string;
  vigente: boolean;
  usos: number;
}

export interface EspecieOfrecida {
  id: number;
  nombre: string;
  habitual: boolean;
  /** Productora de alimentos; null = no consta en las reglas y hay que preguntarlo. */
  produccion: boolean | null;
}

export type CatalogoEspecies = ReturnType<typeof crearCatalogoEspecies>;

/**
 * Código que representa a cada especie: el diccionario repite nombres con códigos distintos («Pavos» es 9 y 84). Manda
 * el vigente, después el que más medicamentos usan y, si empatan, el menor.
 */
export function canonicasEspecies(filas: EspecieMaestra[]): Map<number, number> {
  const orden = [...filas].sort(
    (a, b) => Number(b.vigente) - Number(a.vigente) || b.usos - a.usos || a.id - b.id,
  );
  const porNombre = new Map<string, number>();
  for (const f of orden) {
    const n = normalizeText(f.nombre);
    if (!porNombre.has(n)) porNombre.set(n, f.id);
  }
  return new Map(filas.map((f) => [f.id, porNombre.get(normalizeText(f.nombre))!]));
}

/** Especies de destino de CIMAVet: qué se ofrece y qué especie corresponde a un texto (specs/037). */
export function crearCatalogoEspecies(e: {
  filas: EspecieMaestra[];
  reglas: EspeciesRules;
  especiePadre: Record<string, number>;
  /** Texto normalizado → especie asignada por la veterinaria responsable. */
  conciliaciones: Map<string, number>;
}) {
  const { reglas, especiePadre, conciliaciones } = e;
  const canonicas = canonicasEspecies(e.filas);
  const nombres = new Map(e.filas.map((f) => [f.id, f.nombre]));
  const canonica = (id: number) => canonicas.get(id) ?? id;
  const excluidas = new Set(reglas.excluidas);
  const ofrecible = new Set(
    e.filas.filter((f) => f.vigente && canonica(f.id) === f.id && !excluidas.has(f.id)).map((f) => f.id),
  );
  const noAutomaticas = new Set([...excluidas, ...reglas.genericas]);
  const porNombre = new Map<string, number>();
  for (const f of e.filas)
    if (canonica(f.id) === f.id && !noAutomaticas.has(f.id)) porNombre.set(normalizeText(f.nombre), f.id);

  const produccion = (id: number): boolean | null => {
    const padre = especiePadre[String(id)];
    return (
      reglas.produccion[String(id)] ??
      (padre === undefined ? null : (reglas.produccion[String(padre)] ?? null))
    );
  };

  /** Especie según el diccionario y los sinónimos aprobados, sin contar las asignaciones. */
  const oficial = (norm: string): number | null =>
    // Tal cual, y en singular o plural: «perro» → Perros, «bovinos» → Bovino.
    [norm, `${norm}s`, `${norm}es`, norm.replace(/s$/, ''), norm.replace(/es$/, '')]
      .map((n) => porNombre.get(n))
      .find((id) => id !== undefined) ??
    reglas.sinonimos[norm] ??
    null;

  const resolver = (texto: string | null): number | null => {
    const norm = normalizeText(texto ?? '');
    if (!norm) return null;
    const id = oficial(norm) ?? conciliaciones.get(norm);
    return id === undefined ? null : canonica(id);
  };

  // Miles de salidas repiten unos pocos textos.
  const resueltos = new Map<string, { ids: number[]; sinResolver: string[] }>();
  /**
   * Texto con una o varias especies («Perros, Gatos»). Une primero los tramos más largos: dos nombres oficiales llevan
   * coma («Bovino, incluídos los búfalos»).
   */
  const resolverVarias = (texto: string | null): { ids: number[]; sinResolver: string[] } => {
    const previa = resueltos.get(texto ?? '');
    if (previa) return previa;
    const tramos = (texto ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const ids = new Set<number>();
    const sinResolver: string[] = [];
    for (let i = 0; i < tramos.length;) {
      let fin = tramos.length;
      let id: number | null = null;
      while (fin > i && (id = resolver(tramos.slice(i, fin).join(', '))) === null) fin--;
      if (id === null) sinResolver.push(tramos[i]!);
      else ids.add(id);
      i = Math.max(fin, i + 1);
    }
    const r = { ids: [...ids], sinResolver };
    resueltos.set(texto ?? '', r);
    return r;
  };

  /**
   * Especie de una salida del registro: por sus códigos o, si se guardó sin ellos, por el texto. `unica` solo si es una
   * sola especie identificada; `nombre` es el texto guardado si algo no se identifica.
   */
  const deSalida = (codigos: number[] | null, texto: string | null) => {
    const r = codigos?.length
      ? { ids: [...new Set(codigos.map(canonica))], sinResolver: [] }
      : resolverVarias(texto);
    const oficiales = r.ids.map((id) => nombres.get(id));
    if (!oficiales.length || r.sinResolver.length || oficiales.includes(undefined))
      return { nombre: texto, unica: null };
    const nombre = oficiales.join(', ');
    return { nombre, unica: oficiales.length === 1 ? nombre : null };
  };

  const habitual = new Map(reglas.habituales.map((id, i) => [id, i]));
  const ofrecidas: EspecieOfrecida[] = [...ofrecible]
    .map((id) => ({
      id,
      nombre: nombres.get(id)!,
      habitual: habitual.has(id),
      produccion: produccion(id),
    }))
    .sort(
      (a, b) =>
        (habitual.get(a.id) ?? Infinity) - (habitual.get(b.id) ?? Infinity) ||
        a.nombre.localeCompare(b.nombre, 'es'),
    );

  return {
    ofrecidas,
    seOfrece: (id: number) => ofrecible.has(id),
    produccion,
    canonica,
    nombre: (id: number) => nombres.get(canonica(id)) ?? null,
    /** Con qué códigos puede estar autorizado un medicamento para esta especie: los suyos y los de su especie base. */
    equivalentes: (id: number) => {
      const bases = new Set(especiesEquivalentes(canonica(id), especiePadre).map(canonica));
      return e.filas.filter((f) => bases.has(canonica(f.id))).map((f) => f.id);
    },
    /** ¿Lo identifican ya el diccionario o los sinónimos? Entonces no admite una asignación. */
    esOficial: (texto: string) => oficial(normalizeText(texto)) !== null,
    resolver,
    resolverVarias,
    deSalida,
  };
}
