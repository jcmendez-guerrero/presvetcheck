import Decimal from 'decimal.js';
import type { CodigoEquivalencia, CodigoIncidencia, EquivalenciaRules } from '@mmx/shared';
import { concentraciones, mismosPrincipiosActivos, viaCompatible } from './equivalencia';
import { autorizadoParaEspecie } from './medicamento';
import type { ContextoPrescripcion, MedicamentoInfo, PresentacionInfo } from './tipos';
import { contenidoEnvase, totalPaEnvase, type Concentracion } from './unidades';

/**
 * Regla de formato y concentración (SPEC §4.3.1, D-09): se puede dispensar otra presentación si
 * la concentración por unidad es igual o menor y la cantidad total de principio activo nunca es
 * mayor que la prescrita. La menor concentración solo vale para el MISMO medicamento (mismo
 * laboratorio y mismo nombre comercial, p. ej. CLAVUBAY 200/50 en lugar de CLAVUBAY 400/100); entre
 * medicamentos distintos solo cabe sustituir por la misma composición y concentración.
 */

/** Nombre comercial sin dosis ni forma: "CLAVUBAY 400 mg / 100 mg COMPRIMIDOS…" → "CLAVUBAY". */
export function nombreComercial(nombre: string): string {
  return (
    nombre
      // Corta en la primera coma o en el primer dígito a principio de palabra. Con *lookbehind* el coste es lineal
      // (`(?:^|\s+)\d` reintentaba cada tramo de espacios desde cada posición: CodeQL js/polynomial-redos).
      .split(/,|(?<=^|\s)\d/)[0]!
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9 ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Mismo medicamento: mismo registro, o mismo laboratorio titular y mismo nombre comercial. */
export function mismoMedicamento(a: MedicamentoInfo, b: MedicamentoInfo): boolean {
  if (a.nregistro === b.nregistro) return true;
  if (!a.labtitular || a.labtitular !== b.labtitular) return false;
  const na = nombreComercial(a.nombre);
  return na !== '' && na === nombreComercial(b.nombre);
}

export type TipoAlternativa = 'MISMA_PRESENTACION' | 'CAMBIO_FORMATO' | 'CAMBIO_CONCENTRACION';

export interface PrescritoFormato {
  medicamento: MedicamentoInfo;
  presentacion: PresentacionInfo;
  envases: number;
  /** Unidades de dosificación que indica la receta (40 comprimidos de un envase de 100), si las indica. */
  unidadesForma?: number | null;
}

/** Entregas vigentes de una línea con un mismo código nacional. */
export interface Entregado {
  cn: string;
  /** `null` si CIMAVet ya no tiene el medicamento. */
  medicamento: MedicamentoInfo | null;
  presentacion: PresentacionInfo | null;
  envases: number;
  /** Unidades de dosificación entregadas en fracciones. */
  unidadesForma: number;
  /** De alguna fracción no se sabe cuántas unidades tiene (specs/031): la cantidad no se puede calcular. */
  sinContenido?: boolean;
}

export interface ResultadoFormato {
  valido: boolean;
  tipo: TipoAlternativa;
  /** Nº de envases que más se acerca sin pasarse. */
  envasesPropuestos: number;
  totalPrescrito: Decimal | null;
  totalPorEnvase: Decimal | null;
  motivos: CodigoEquivalencia[];
  avisos: CodigoIncidencia[];
  /** Unidades (o volumen) del candidato por cada unidad prescrita (500 mg → 250 mg: 2). */
  factorDosis: Decimal | null;
  /** Unidad de forma de la dosis (unidad, ml…). */
  unidadDosis: Concentracion['den'] | null;
  concentracionPrescrita: Concentracion | null;
  concentracionCandidato: Concentracion | null;
  otroLaboratorio: boolean;
}

/** Principio activo prescrito en total: el de los envases o, si la receta indica menos unidades, el de esas unidades. */
function totalPaPrescrito(c: Concentracion | null, p: PrescritoFormato): Decimal | null {
  const envases = totalPaEnvase(c, contenidoEnvase(p.presentacion))?.mul(p.envases) ?? null;
  if (!c || !envases || p.unidadesForma == null || c.den !== 'unidad') return envases;
  return Decimal.min(envases, c.valor.mul(p.unidadesForma));
}

/** Principio activo prescrito que falta por entregar (negativo si se entregó de más), o `null` si no se puede calcular. */
function paPendiente(p: PrescritoFormato, entregado: Entregado[]): Decimal | null {
  // Con varios principios activos basta uno: la regla exige la misma proporción.
  const [paId, c1] = [...concentraciones(p.medicamento)][0] ?? [];
  let pendiente = totalPaPrescrito(c1 ?? null, p);
  if (paId === undefined || !c1 || !pendiente) return null;
  for (const e of entregado) {
    const c = e.medicamento ? (concentraciones(e.medicamento).get(paId) ?? null) : null;
    if (!c || !e.presentacion || e.sinContenido || c.num !== c1.num || c.den !== c1.den) return null;
    if (e.envases) {
      const porEnvase = totalPaEnvase(c, contenidoEnvase(e.presentacion));
      if (!porEnvase) return null;
      pendiente = pendiente.minus(porEnvase.mul(e.envases));
    }
    if (e.unidadesForma) {
      if (c.den !== 'unidad') return null;
      pendiente = pendiente.minus(c.valor.mul(e.unidadesForma));
    }
  }
  return pendiente;
}

const sumaEnvases = (entregado: Entregado[]) => entregado.reduce((a, e) => a + e.envases, 0);

/**
 * Envases de una presentación que aún caben sin superar lo prescrito, sumando lo entregado en cualquier tamaño (specs/033,
 * R4). `formato` es la evaluación de la presentación, o `null` si es la prescrita.
 */
export function envasesRestantes(
  prescrito: PrescritoFormato,
  entregado: Entregado[],
  cn: string,
  formato: ResultadoFormato | null,
): number {
  if (formato && !formato.valido) return 0;
  const maximo = formato ? formato.envasesPropuestos : prescrito.envases;
  // Todo del mismo envase: se cuentan envases, también si la cantidad no se puede calcular.
  if (entregado.every((e) => e.cn === cn && e.unidadesForma === 0))
    return Math.max(0, maximo - sumaEnvases(entregado));
  const pendiente = paPendiente(prescrito, entregado);
  const [c1] = concentraciones(prescrito.medicamento).values();
  const porEnvase = formato
    ? formato.totalPorEnvase
    : totalPaEnvase(c1 ?? null, contenidoEnvase(prescrito.presentacion));
  if (!pendiente || !porEnvase || porEnvase.isZero())
    return formato ? 0 : Math.max(0, maximo - sumaEnvases(entregado));
  return Math.max(0, pendiente.div(porEnvase).floor().toNumber());
}

/**
 * Envases de otro medicamento (sustitución) que aún caben sin superar lo prescrito, contando lo entregado de cualquier
 * laboratorio y tamaño (SPEC §4.4.2). `null` si la cantidad no se puede calcular. `equivalente`: ya se comprobó que tiene la
 * misma concentración, aunque CIMAVet la exprese de otra forma.
 */
export function envasesRestantesSustituto(
  prescrito: PrescritoFormato,
  entregado: Entregado[],
  candidato: { medicamento: MedicamentoInfo; presentacion: PresentacionInfo },
  equivalente: boolean,
): number | null {
  const [paId, c1] = [...concentraciones(prescrito.medicamento)][0] ?? [];
  if (paId === undefined || !c1) return null;
  if (!equivalente && !mismosPrincipiosActivos(prescrito.medicamento, candidato.medicamento)) return null;
  const c = equivalente ? c1 : (concentraciones(candidato.medicamento).get(paId) ?? null);
  if (!c || c.num !== c1.num || c.den !== c1.den) return null;
  const porEnvase = totalPaEnvase(c, contenidoEnvase(candidato.presentacion));
  const pendiente = paPendiente(prescrito, entregado);
  if (!pendiente || !porEnvase || porEnvase.isZero()) return null;
  return Math.max(0, pendiente.div(porEnvase).floor().toNumber());
}

/**
 * Unidades del envase prescrito a las que equivale todo lo entregado, de cualquier tamaño y concentración (specs/031), o `null`
 * si no se puede calcular.
 */
export function unidadesEntregadas(prescrito: PrescritoFormato, entregado: Entregado[]): number | null {
  const [c1] = concentraciones(prescrito.medicamento).values();
  const total = totalPaPrescrito(c1 ?? null, prescrito);
  const pendiente = paPendiente(prescrito, entregado);
  if (!c1 || c1.den !== 'unidad' || !total || !pendiente) return null;
  return total.minus(pendiente).div(c1.valor).toNumber();
}

/**
 * Unidades del envase prescrito que aún se pueden entregar en fracciones. `null` si la receta no indica unidades o si, con
 * envases ya entregados, no se puede calcular.
 */
export function unidadesPendientesFraccion(
  prescrito: PrescritoFormato,
  entregado: Entregado[],
): number | null {
  if (prescrito.unidadesForma == null) return null;
  if (sumaEnvases(entregado) === 0)
    return Math.max(0, prescrito.unidadesForma - entregado.reduce((a, e) => a + e.unidadesForma, 0));
  const pendiente = paPendiente(prescrito, entregado);
  const [c1] = concentraciones(prescrito.medicamento).values();
  if (!pendiente || !c1 || c1.den !== 'unidad') return null;
  return Math.max(0, pendiente.div(c1.valor).floor().toNumber());
}

export function evaluarAlternativaFormato(
  prescrito: PrescritoFormato,
  candidato: { medicamento: MedicamentoInfo; presentacion: PresentacionInfo },
  ctx: ContextoPrescripcion,
  rules: EquivalenciaRules,
): ResultadoFormato {
  const P = prescrito.medicamento;
  const C = candidato.medicamento;
  const motivos: CodigoEquivalencia[] = [];
  const avisos: CodigoIncidencia[] = [];
  const otroLaboratorio = (P.labtitular ?? '') !== (C.labtitular ?? '');
  const base: ResultadoFormato = {
    valido: false,
    tipo:
      candidato.presentacion.cn === prescrito.presentacion.cn
        ? 'MISMA_PRESENTACION'
        : P.nregistro === C.nregistro
          ? 'CAMBIO_FORMATO'
          : 'CAMBIO_CONCENTRACION',
    envasesPropuestos: 0,
    totalPrescrito: null,
    totalPorEnvase: null,
    motivos,
    avisos,
    factorDosis: null,
    unidadDosis: null,
    concentracionPrescrita: null,
    concentracionCandidato: null,
    otroLaboratorio,
  };

  // 1. Mismos principios activos (y misma proporción si hay varios)
  if (!mismosPrincipiosActivos(P, C)) return { ...base, motivos: ['COMPOSICION_DISTINTA'] };
  // 2. Misma forma, vía y especie autorizada
  if (P.formaId === null || P.formaId !== C.formaId) motivos.push('FORMA_DISTINTA');
  if (!viaCompatible(P, C, ctx.viaPrescritaId)) motivos.push('VIA_NO_AUTORIZADA');
  if (!autorizadoParaEspecie(C, ctx.especieId, rules.especie_padre)) motivos.push('ESPECIE_NO_AUTORIZADA');
  if (C.estado !== 'autorizado' || candidato.presentacion.estado !== 'autorizado')
    motivos.push('NO_AUTORIZADO');
  if (motivos.length) return base;

  const cp = concentraciones(P);
  const cc = concentraciones(C);
  const contC = contenidoEnvase(candidato.presentacion);
  let ratio: Decimal | null = null;
  let primeraP: Concentracion | null = null;
  let primeraC: Concentracion | null = null;
  let totalPrescrito: Decimal | null = null;
  let totalPorEnvase: Decimal | null = null;

  for (const [paId, c1] of cp) {
    const c2 = cc.get(paId) ?? null;
    // 6. Cantidades no normalizables → no se propone automáticamente
    if (!c1 || !c2 || c1.num !== c2.num || c1.den !== c2.den)
      return { ...base, motivos: ['CANTIDAD_NO_NORMALIZABLE'] };
    // 3. Concentración por unidad ≤ prescrita
    if (c2.valor.greaterThan(c1.valor)) {
      return {
        ...base,
        motivos: ['CONCENTRACION_SUPERIOR'],
        concentracionPrescrita: c1,
        concentracionCandidato: c2,
      };
    }
    const r = c1.valor.div(c2.valor);
    if (ratio === null) {
      ratio = r;
      primeraP = c1;
      primeraC = c2;
      totalPrescrito = totalPaPrescrito(c1, prescrito);
      totalPorEnvase = totalPaEnvase(c2, contC);
    } else if (!ratio.equals(r)) {
      // 1. Misma proporción entre principios activos
      return { ...base, motivos: ['PROPORCION_DISTINTA'] };
    }
  }
  if (!ratio || !primeraP || !primeraC || !totalPrescrito || !totalPorEnvase || totalPorEnvase.isZero()) {
    return { ...base, motivos: ['CANTIDAD_NO_NORMALIZABLE'] };
  }

  // 4. Cantidad total ≤ prescrita: nº de envases que más se acerca sin pasarse
  const envasesPropuestos = totalPrescrito.div(totalPorEnvase).floor().toNumber();
  const mismaConcentracion = ratio.equals(1);
  const mismaPresentacion = candidato.presentacion.cn === prescrito.presentacion.cn;
  const tipo: TipoAlternativa = mismaPresentacion
    ? 'MISMA_PRESENTACION'
    : mismaConcentracion && P.nregistro === C.nregistro
      ? 'CAMBIO_FORMATO'
      : 'CAMBIO_CONCENTRACION';
  const out: ResultadoFormato = {
    ...base,
    tipo,
    envasesPropuestos,
    totalPrescrito,
    totalPorEnvase,
    factorDosis: ratio,
    unidadDosis: primeraC.den,
    concentracionPrescrita: primeraP,
    concentracionCandidato: primeraC,
  };
  if (envasesPropuestos < 1) return { ...out, motivos: ['CANTIDAD_SUPERIOR'] };
  // Menor concentración solo del mismo medicamento (DUDA-09 resuelta).
  if (!mismaConcentracion && !mismoMedicamento(P, C))
    return { ...out, motivos: ['CONCENTRACION_OTRO_MEDICAMENTO'] };

  // 5. Con menor concentración, la dosis debe alcanzarse con unidades enteras (formas contables)
  if (!mismaConcentracion && primeraC.den === 'unidad' && !ratio.isInteger())
    avisos.push('DOSIS_NO_AJUSTABLE');
  if (tipo === 'CAMBIO_FORMATO') avisos.push('CAMBIO_FORMATO');
  if (tipo === 'CAMBIO_CONCENTRACION') avisos.push('CAMBIO_CONCENTRACION');
  return { ...out, valido: true };
}

/** Valida un nº de envases concreto contra la regla (p. ej. 3 × 250 mg × 10 → CANTIDAD_SUPERIOR). */
export function validarEnvasesFormato(r: ResultadoFormato, envases: number): CodigoEquivalencia | null {
  if (!r.totalPrescrito || !r.totalPorEnvase) return 'CANTIDAD_NO_NORMALIZABLE';
  return r.totalPorEnvase.mul(envases).greaterThan(r.totalPrescrito) ? 'CANTIDAD_SUPERIOR' : null;
}

/**
 * Nota de administración para el tutor (obligatoria en cambio de concentración, §4.3.1).
 * Ej.: "Este envase es de 250 mg: administre 2 comprimidos por cada toma de 500 mg indicada por su veterinario".
 */
export function notaAdministracion(r: ResultadoFormato, nombreUnidad = 'comprimidos'): string | null {
  if (
    r.tipo !== 'CAMBIO_CONCENTRACION' ||
    !r.factorDosis ||
    !r.concentracionCandidato ||
    !r.concentracionPrescrita
  )
    return null;
  const fmt = (d: Decimal) => d.toDecimalPlaces(2).toString().replace('.', ',');
  const unidad = r.unidadDosis === 'ml' ? 'ml' : nombreUnidad;
  const porUnidad = r.unidadDosis === 'ml' ? '/ml' : '';
  return (
    `Este envase es de ${fmt(r.concentracionCandidato.valor)} ${r.concentracionCandidato.num}${porUnidad}: ` +
    `administre ${fmt(r.factorDosis)} ${unidad} por cada ${r.unidadDosis === 'ml' ? 'ml' : 'toma'} de ` +
    `${fmt(r.concentracionPrescrita.valor)} ${r.concentracionPrescrita.num}${porUnidad} indicada por su veterinario`
  );
}
