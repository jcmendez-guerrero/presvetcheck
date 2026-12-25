import { normalizeText } from '@mmx/shared';
import { incidencia, type PoliticaSeveridad } from './severidad';
import type { Incidencia, PresentacionInfo } from './tipos';

/**
 * Dispensación fraccionada (guía de la oficina de farmacia §5.9). Por defecto se dispensa el envase original
 * intacto. Solo admiten fracciones las presentaciones que el Nomenclátor marca con
 * `sw_dispensacion_fraccionada=SI`. Si la cantidad no coincide con la fracción autorizada por el laboratorio
 * (`fracciones_autorizadas`: "1 blister de 10 comprimidos", "fracción: una pipeta"…), se avisa y queda para
 * revisar. TODO(decision D-20): pendiente de la veterinaria responsable.
 */

export interface FraccionAutorizada {
  /** Unidades de dosificación de la fracción mínima (p. ej. 10 comprimidos, 1 pipeta, 1 vial). */
  unidades: number;
  /** Unidad de la fracción en singular y minúsculas ("comprimido", "pipeta", "vial", "jeringa"…). */
  unidad: string;
  /** Nº de fracciones del envase si el texto lo dice ("21 fracciones de 1 pipeta" → 21). */
  fraccionesEnvase: number | null;
  /** La fracción es un blíster (o varios), que se entrega intacto. */
  blister: boolean;
  /** Texto original del Nomenclátor. */
  texto: string;
}

const NUMEROS: Record<string, number> = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
};
const UNIDADES_DOSIS = [
  'comprimido',
  'capsula',
  'jeringa',
  'pipeta',
  'tubo',
  'aplicador',
  'sobre',
  'vial',
  'frasco',
  'collar',
  'dosis',
];

const numero = (t: string): number | null => (/^\d+$/.test(t) ? Number(t) : (NUMEROS[t] ?? null));
const singular = (u: string): string | null => {
  const s = u.replace(/(es|s)$/, '');
  return UNIDADES_DOSIS.find((x) => x === u || x === s || `${x}s` === u || `${x}es` === u) ?? null;
};

/**
 * Interpreta `fracciones_autorizadas`. Devuelve null si el texto no se entiende: entonces solo se
 * dispensan envases completos (conservador) y se muestra el texto a la persona.
 */
export function parseFraccion(texto: string | null | undefined): FraccionAutorizada | null {
  if (!texto) return null;
  // Sin el prefijo "N fracciones de" / "fracción:" / "fracción de"; normalizeText ya quita los paréntesis.
  const limpio = normalizeText(texto);
  const nFr = /^(\d+)\s+fracciones\b/.exec(limpio);
  const fraccionesEnvase = nFr ? Number(nFr[1]) : null;
  const blister = /\bblister/.test(limpio);
  const t = limpio.replace(/^(\d+\s+)?fracci(?:ones|on)\b\s*(?::|de)?\s*/, '').trim();
  // "1 blister de 10 comprimidos", "2 blister de 7 comprimidos", "blister con 1 aplicador", "sobres con 4 jeringas"
  const env =
    /^(?:(\d+|una?|uno|dos|tres|cuatro|cinco|seis)\s+)?(?:blister|blisteres|blisters|sobres?)\s+(?:(?:de|con)\s+)?(\d+|una?|uno)\s+([a-z]+)/.exec(
      t,
    );
  if (env) {
    const n = env[1] ? numero(env[1]) : 1;
    const m = numero(env[2] as string);
    const u = singular(env[3] as string);
    if (n !== null && m !== null && u)
      return { unidades: n * m, unidad: u, fraccionesEnvase, blister, texto };
  }
  // "3 comprimidos", "una pipeta", "1 vial de 50 dosis…", "1 frasco", "4 jeringas", "10 tubos"
  const directo = /^(\d+|una?|uno|dos|tres|cuatro|cinco|seis)\s+([a-z]+)/.exec(t);
  if (directo) {
    const n = numero(directo[1] as string);
    const u = singular(directo[2] as string);
    if (n !== null && u) return { unidades: n, unidad: u, fraccionesEnvase, blister, texto };
  }
  // "Comprimido": así llama Siweb360 a la unidad suelta.
  const suelta = singular(t);
  if (suelta) return { unidades: 1, unidad: suelta, fraccionesEnvase, blister, texto };
  return null;
}

/** Lo que se sabe de un producto de Siweb360 para decidir si es la caja o una fracción. */
export interface ProductoSiweb {
  sku: string | null;
  nombre: string | null;
  /** Atributo «variant» de Siweb360 («Fraccionada Blister 10 comprimidos»). */
  atributo: string | null;
}

export interface ClasificacionProducto {
  /** null = dudoso: lo decide una persona y, mientras tanto, sus existencias no se usan. */
  tipo: 'caja' | 'fraccion' | null;
  formato: string | null;
  /** Unidades de dosificación por formato; null = no se sabe. */
  contenido: number | null;
}

const MARCA_FRACCION = /\bfraccionad[ao]\b/i;

/**
 * Propone si un producto es la caja o una fracción (specs/031, R2). `hermanos` son los SKU de todos los productos del
 * mismo código nacional: el sufijo «-V1» solo no basta, porque otros artículos lo usan para tallas.
 */
export function clasificarProducto(
  p: ProductoSiweb,
  hermanos: readonly (string | null)[],
): ClasificacionProducto {
  for (const texto of [p.atributo, p.nombre]) {
    const m = texto ? MARCA_FRACCION.exec(texto) : null;
    if (!texto || !m) continue;
    const formato = texto
      .slice(m.index + m[0].length)
      .trim()
      .toLowerCase()
      .replace(/^1\s+/, '')
      .replace(/^blister\b/, 'blíster');
    return {
      tipo: 'fraccion',
      formato: formato || 'fracción',
      contenido: parseFraccion(formato)?.unidades ?? null,
    };
  }
  const base = p.sku ? /^(.+)-V\d{1,2}$/i.exec(p.sku.trim())?.[1]?.toUpperCase() : undefined;
  const esVariante = base !== undefined && hermanos.some((h) => h?.trim().toUpperCase() === base);
  return { tipo: esVariante ? null : 'caja', formato: null, contenido: null };
}

/** Una parte de la entrega: un lote de un formato. */
export interface ParteFraccion {
  /** Producto de fracción; null = tomada de una caja, en unidades de dosificación. */
  variantId: number | null;
  formato: string;
  cantidad: number;
  contenido: number | null;
}

export interface EntradaFraccion {
  presentacion: Pick<PresentacionInfo, 'fraccionable' | 'fracciones' | 'contenido' | 'unidadContenido'>;
  partes: ParteFraccion[];
  prescrito: { envases: number; unidadesForma: number | null };
  /** Lo ya entregado de la línea; `comparable` es false si alguna fracción no tiene contenido conocido. */
  entregado: {
    envases: number;
    unidadesForma: number;
    comparable: boolean;
    /** Si se entregaron otros tamaños (specs/033): a cuántas unidades de lo recetado equivale todo; null = no se sabe. */
    equivalentes?: number | null;
  };
  psicotropo: boolean;
}

export type RechazoFraccion =
  'NO_FRACCIONABLE' | 'SIN_DATO_AUTORIZACION' | 'SUPERA_ENVASE' | 'SUPERA_PRESCRITAS' | 'CONFIRMAR_CANTIDAD';

export interface ComparacionFraccion {
  autorizada: boolean | null;
  /** Unidades recetadas y de una caja, si se pueden saber. */
  prescritas: number | null;
  unidadesCaja: number | null;
  /** Unidades con lo ya entregado; null = no se puede comparar. */
  total: number | null;
  superaPrescritas: boolean;
  /** Una parte tomada de una caja llega a la caja completa. */
  superaEnvase: boolean;
  /** Psicótropo: más de un envase, o no se puede comprobar. */
  psicotropoExcedido: boolean;
  /** No coincide con la fracción que autoriza el Nomenclátor. */
  distintaAutorizada: boolean;
}

/** «No lo autoriza» y «no consta» se explican por separado. */
export const codigoSinAutorizar = (autorizada: boolean | null) =>
  autorizada === null ? 'FRACCION_AUTORIZACION_NO_CONSTA' : 'FRACCION_NO_AUTORIZADA';

/** Unidades de una caja según el Nomenclátor, si se pueden saber. */
export function unidadesCaja(
  pres: Pick<PresentacionInfo, 'fracciones' | 'contenido' | 'unidadContenido'>,
): number | null {
  const f = parseFraccion(pres.fracciones);
  return f ? unidadesEnvase(pres, f) : null;
}

/** Compara lo que se entrega con lo recetado y con la fracción autorizada (specs/031, R7). También la usa la pantalla. */
export function compararFraccion(e: EntradaFraccion): ComparacionFraccion {
  const f = parseFraccion(e.presentacion.fracciones);
  const caja = unidadesCaja(e.presentacion);
  const prescritas = e.prescrito.unidadesForma ?? (caja !== null ? e.prescrito.envases * caja : null);
  const unidadesDe = (p: ParteFraccion) => (p.contenido === null ? null : p.cantidad * p.contenido);
  const previas = !e.entregado.comparable
    ? null
    : e.entregado.equivalentes !== undefined
      ? e.entregado.equivalentes
      : e.entregado.envases === 0
        ? e.entregado.unidadesForma
        : caja === null
          ? null
          : e.entregado.unidadesForma + e.entregado.envases * caja;
  const total = e.partes.reduce<number | null>((a, p) => {
    const u = unidadesDe(p);
    return a === null || u === null ? null : a + u;
  }, previas);
  return {
    autorizada: e.presentacion.fraccionable ?? null,
    prescritas,
    unidadesCaja: caja,
    total,
    superaPrescritas: total !== null && prescritas !== null && total > prescritas,
    superaEnvase: caja !== null && e.partes.some((p) => p.variantId === null && p.cantidad >= caja),
    psicotropoExcedido:
      e.psicotropo && (e.entregado.envases > 0 || total === null || caja === null || total > caja),
    distintaAutorizada: e.partes.some((p) => {
      const u = unidadesDe(p);
      if (!f || u === null || u % f.unidades !== 0) return true;
      // Lo autorizado es un blíster: las unidades sueltas no lo son, aunque sumen lo mismo.
      return f.blister && p.variantId !== null && !/\bblister/.test(normalizeText(p.formato));
    }),
  };
}

/**
 * Reglas de la fracción al registrar (specs/031, R7). `rechazos` impide la entrega; en el alta manual, la entrega ya
 * ocurrió y quien llama usa solo `incidencias` (constitución III), salvo `SUPERA_ENVASE`, que es un error al escribir.
 */
export function validarFraccion(
  e: EntradaFraccion & { confirmaNoSupera: boolean; politica: PoliticaSeveridad; linea?: number },
): { rechazos: RechazoFraccion[]; incidencias: Incidencia[]; comparacion: ComparacionFraccion } {
  const c = compararFraccion(e);
  const extra = e.linea !== undefined ? { linea: e.linea } : {};
  const rechazos: RechazoFraccion[] = [];
  const incidencias: Incidencia[] = [];
  const anotar = (code: Incidencia['code'], params: Record<string, string | number> = {}) =>
    incidencias.push(incidencia(code, e.politica, { ...extra, params }));

  if (c.autorizada !== true) {
    rechazos.push(c.autorizada === null ? 'SIN_DATO_AUTORIZACION' : 'NO_FRACCIONABLE');
    anotar(codigoSinAutorizar(c.autorizada));
  }
  if (c.superaEnvase) rechazos.push('SUPERA_ENVASE');
  const comparable = c.total !== null && c.prescritas !== null;
  if (c.psicotropoExcedido) anotar('PSICOTROPO_MAS_DE_UN_ENVASE');
  else if (c.superaPrescritas || (!comparable && !e.confirmaNoSupera)) {
    rechazos.push(comparable ? 'SUPERA_PRESCRITAS' : 'CONFIRMAR_CANTIDAD');
    anotar('UNIDADES_SUPERAN_PRESCRITAS', {
      unidades: c.total ?? 'sin comprobar',
      maximo: c.prescritas ?? 'sin comprobar',
    });
  }
  if (c.distintaAutorizada)
    anotar('FRACCION_DISTINTA_AUTORIZADA', { texto: e.presentacion.fracciones ?? 'no consta' });
  if (e.prescrito.unidadesForma === null) anotar('FRACCION_RECETA_SIN_UNIDADES');
  return { rechazos, incidencias, comparacion: c };
}

/**
 * ¿La línea de un ticket es la venta de una fracción? Lo es si lo dice o si su nombre es el de un producto guardado
 * como fracción (specs/031, R10). Nunca cuenta como venta de una caja.
 */
export function esVentaDeFraccion(
  nombre: string | null | undefined,
  nombresFraccion: ReadonlySet<string>,
): boolean {
  if (!nombre) return false;
  return MARCA_FRACCION.test(nombre) || nombresFraccion.has(normalizeText(nombre));
}

/** Unidades de la fracción que contiene un envase completo, si se puede saber. */
export function unidadesEnvase(
  pres: Pick<PresentacionInfo, 'contenido' | 'unidadContenido'>,
  f: FraccionAutorizada,
): number | null {
  const unidadEnvase = pres.unidadContenido
    ? singular(normalizeText(pres.unidadContenido).split(' ')[0] as string)
    : null;
  const contenido = pres.contenido !== null ? Number(pres.contenido) : NaN;
  if (unidadEnvase === f.unidad && Number.isFinite(contenido)) return contenido;
  return f.fraccionesEnvase !== null ? f.fraccionesEnvase * f.unidades : null;
}

const TIPOS_ENVASE = [
  'caja',
  'frasco',
  'vial',
  'blister',
  'bolsa',
  'bidon',
  'tubo',
  'sobre',
  'bote',
  'botella',
  'estuche',
  'saco',
  'jeringa',
  'pipeta',
  'cartucho',
  'envase',
  'aplicador',
  'lata',
  'cubo',
];
const TILDES: Record<string, string> = { blister: 'blíster', bidon: 'bidón' };

/** Tipo de envase a partir del nombre de la presentación ("…, Caja con 2 Blisters…" → "caja"). */
export function tipoEnvase(nombrePresentacion: string): string {
  const tras = nombrePresentacion.includes(',')
    ? nombrePresentacion.slice(nombrePresentacion.indexOf(',') + 1)
    : '';
  const palabras = normalizeText(tras).split(/[^a-z]+/);
  const t = palabras.find((p) => TIPOS_ENVASE.includes(p) || TIPOS_ENVASE.includes(p.replace(/(es|s)$/, '')));
  const base = t ? (TIPOS_ENVASE.includes(t) ? t : t.replace(/(es|s)$/, '')) : 'envase';
  return TILDES[base] ?? base;
}

const ABREVIADAS = /^(ml|l|g|mg|kg|ui|%|dosis)$/i;
function plural(unidad: string, n: number): string {
  const u = unidad.toLowerCase();
  if (n === 1 || ABREVIADAS.test(u) || /s$/.test(u)) return u;
  return /[aeiou]$/.test(u) ? `${u}s` : `${u}es`;
}
const num = (n: number) => String(n).replace('.', ',');

/**
 * Texto de UNIDADES DISPENSADAS del registro de salidas: "1 caja 20 comprimidos", "1 frasco 10 ml",
 * "2 cajas 28 comprimidos"; en fracción, "14 comprimidos (fracción de caja 28 comprimidos)" o
 * "1 blíster de 10 comprimidos (fracción de caja 30 comprimidos)".
 */
export function textoUnidadesDispensadas(
  pres: Pick<PresentacionInfo, 'nombre' | 'contenido' | 'unidadContenido'>,
  d:
    | { envases: number }
    | { unidadesForma: number; unidad?: string }
    | Pick<ParteFraccion, 'formato' | 'cantidad'>,
): string {
  const tipo = tipoEnvase(pres.nombre);
  const contenido = pres.contenido !== null ? Number(pres.contenido) : null;
  const unidad = pres.unidadContenido;
  const descEnvase =
    contenido !== null && Number.isFinite(contenido) && unidad
      ? `${num(contenido)} ${plural(unidad, contenido)}`
      : null;
  if ('envases' in d) {
    const t = d.envases === 1 ? tipo : plural(tipo, d.envases);
    return descEnvase ? `${d.envases} ${t} ${descEnvase}` : `${d.envases} ${t}`;
  }
  const origen = `(fracción de ${tipo}${descEnvase ? ` ${descEnvase}` : ''})`;
  if ('formato' in d) {
    const [cabeza = d.formato, ...resto] = d.formato.split(' ');
    const detalle = resto.join(' ');
    const de = /^\d/.test(detalle) ? 'de ' : '';
    return `${d.cantidad} ${plural(cabeza, d.cantidad)}${detalle ? ` ${de}${detalle}` : ''} ${origen}`;
  }
  const u = d.unidad ?? unidad ?? 'unidad';
  return `${d.unidadesForma} ${plural(u, d.unidadesForma)} ${origen}`;
}
