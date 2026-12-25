import Decimal from 'decimal.js';
import type {
  CodigoEquivalencia,
  CodigoIncidencia,
  Decision,
  EquivalenciaRules,
  ModoSustitucion,
  SustitucionExclusiones,
} from '@mmx/shared';
import { evaluarEquivalencia } from './equivalencia';
import { comparar, type FechaIso } from './fechas';
import { caducidadFefo, disponibleNoCaducado, proponerLotes, type ResultadoFefo } from './fefo';
import { codigoSinAutorizar, unidadesCaja } from './fraccion';
import {
  envasesRestantes,
  envasesRestantesSustituto,
  evaluarAlternativaFormato,
  mismoMedicamento,
  notaAdministracion,
  unidadesPendientesFraccion,
  type Entregado,
  type PrescritoFormato,
  type ResultadoFormato,
  type TipoAlternativa,
} from './formato';
import type { ForzadoAceptado } from './forzado';
import { incidencia, type PoliticaSeveridad } from './severidad';
import { modoEfectivo, sustitucionPermitida } from './sustitucion';
import type {
  ContextoPrescripcion,
  Incidencia,
  LoteStock,
  MedicamentoInfo,
  PresentacionInfo,
  ResultadoEquivalencia,
  ResultadoMotor,
  StockPorCn,
} from './tipos';

/** Se podía entregar una fracción: autorizada y con existencias. */
export const ofreceFraccion = (ev: Pick<EvidenciasDecision, 'fraccion'>) =>
  ev.fraccion?.autorizada === true && ev.fraccion.formatos.some((f) => f.disponible > 0);

/**
 * Motor de decisión por línea (SPEC §4.3). Orden de evaluación:
 *  1. BLOQUEANTE_DURO → NO_CONFORME (no forzable); BLOQUEANTE_FORMA → NO_CONFORME (forzable),
 *     y si se fuerza se continúa con forzado=true.
 *  2. Stock del CN prescrito → DISPENSAR (lote FEFO).
 *  2b. Sin envases, pero con productos de fracción y CIMAVet lo autoriza → DISPENSAR_FRACCION (specs/031).
 *  3. Stock de otra presentación que cumpla la regla de formato y concentración → DISPENSAR_CON_AVISO.
 *     En 2 y 3, `presentaciones` lista los tamaños del mismo medicamento que la persona puede elegir (specs/033).
 *  4. ¿Sustitución permitida? Si no → PEDIR.
 *  5. Equivalentes con stock → SUSTITUIR.  6. Equivalentes sin stock → PEDIR + lista.  7. → PEDIR.
 */

export interface Candidato {
  medicamento: MedicamentoInfo;
  presentacion: PresentacionInfo;
  /** Precio de coste conocido (4 decimales), para ordenar sustitutos. */
  precioCoste?: string | null;
}

/** Existencias de un producto de fracción del medicamento prescrito (specs/031). */
export interface FormatoStock {
  variantId: number;
  sku: string | null;
  formato: string;
  contenido: number | null;
  lotes: LoteStock[];
}

export interface FraccionesStock {
  estado: 'OK' | 'NO_DISPONIBLE';
  formatos: FormatoStock[];
  /** Productos que no se sabe si son la caja o una fracción. */
  porClasificar: number;
}

export interface EvidenciaFraccion {
  autorizada: boolean | null;
  texto: string | null;
  prescritas: number | null;
  unidadesCaja: number | null;
  formatos: (Omit<FormatoStock, 'lotes'> & { disponible: number; lotes: ResultadoFefo })[];
  porClasificar: number;
}

export interface EntradaDecision {
  linea: number;
  incidencias: Incidencia[];
  forzado: ForzadoAceptado | null;
  prescrito: PrescritoFormato | null;
  /** Entregas vigentes de la línea, por código nacional: descuentan del máximo de cada presentación. */
  entregado?: Entregado[];
  /** Entrega pasada (alta manual o modo formación): las existencias de hoy no cuentan para elegir presentación. */
  entregaPasada?: boolean;
  /** Otras presentaciones con los mismos principios activos (de la caché), excluida la prescrita. */
  candidatos: Candidato[];
  stock: StockPorCn;
  /** Productos de fracción del medicamento prescrito. */
  fracciones?: FraccionesStock | null;
  /** El propietario no quiere la fracción: se sigue como si no las hubiera. */
  omitirFraccion?: boolean;
  /** Avisos del adaptador de stock (p. ej. stock ilimitado mal configurado). */
  avisosStock?: Incidencia[];
  ctx: ContextoPrescripcion;
  exclusiones: SustitucionExclusiones['exclusiones'];
  politica: PoliticaSeveridad;
  equivalencia: EquivalenciaRules;
  config: { allowPackSizeChange: boolean; modoSustitucion: ModoSustitucion };
  hoy: FechaIso;
  reglaVersion: string;
}

export interface Sustituto {
  cn: string;
  nregistro: string;
  nombre: string;
  labtitular: string | null;
  /** Siempre misma composición y concentración (la menor concentración solo es del mismo medicamento, paso 3). */
  origen: 'EQUIVALENTE';
  equivalencia: ResultadoEquivalencia;
  formato: ResultadoFormato | null;
  modo: ModoSustitucion;
  disponible: number;
  caducidadFefo: FechaIso | null;
  precioCoste: string | null;
  envases: number;
  nota: string | null;
  /** Problemas de suministro según CIMAVet (null = desconocido). */
  psum: boolean | null;
}

/** Presentación del mismo medicamento que se puede entregar, o el motivo por el que no (specs/033). */
export interface PresentacionElegible {
  cn: string;
  nombre: string;
  /** «14 Comprimido». */
  contenido: string | null;
  tipo: TipoAlternativa;
  /** Envases que aún caben sin superar lo prescrito. */
  restantes: number;
  /** Existencias no caducadas; `null` en una entrega pasada. */
  disponible: number | null;
  /** Por qué incumple la regla de formato; vacío si la cumple. */
  motivos: CodigoEquivalencia[];
  avisos: CodigoIncidencia[];
  nota: string | null;
  lotes: ResultadoFefo | null;
  /** Aún se puede entregar en fracciones (solo la prescrita). */
  admiteFraccion: boolean;
  porDefecto: boolean;
}

export interface EvidenciasDecision {
  forzable: boolean;
  forzado: boolean;
  codigosForzados: CodigoIncidencia[];
  psicotropo: boolean;
  cn: string | null;
  lotes?: ResultadoFefo;
  fraccion?: EvidenciaFraccion;
  alternativaFormato?: {
    cn: string;
    nregistro: string;
    nombre: string;
    envases: number;
    formato: ResultadoFormato;
    nota: string | null;
    lotes: ResultadoFefo;
  };
  /** Solo en `DISPENSAR` y `DISPENSAR_CON_AVISO`: la prescrita primero. */
  presentaciones?: PresentacionElegible[];
  alternativasDescartadas: { cn: string; nombre: string; motivos: CodigoEquivalencia[] }[];
  sustitucionBloqueada: CodigoIncidencia[];
  sustitutos: Sustituto[];
  descartados: { cn: string; nombre: string; motivos: CodigoEquivalencia[] }[];
  revisarManual: { cn: string; nombre: string; motivos: CodigoEquivalencia[] }[];
  pedido?: {
    cn: string;
    nombre: string;
    labtitular: string | null;
    psum: boolean | null;
    equivalentes: { cn: string; nombre: string; labtitular: string | null; psum: boolean | null }[];
  };
}

export type ResultadoDecision = ResultadoMotor<Decision, EvidenciasDecision>;

/** Avisos de la línea que solo valen para la presentación propuesta: sobran si se entrega otra. */
export function esAvisoDeLaPropuesta(
  code: string,
  lotesPropuestos: { avisos: { code: string }[] } | undefined,
) {
  return (
    ['CAMBIO_FORMATO', 'CAMBIO_CONCENTRACION', 'DOSIS_NO_AJUSTABLE'].includes(code) ||
    !!lotesPropuestos?.avisos.some((a) => a.code === code)
  );
}

const AVISOS_FEFO_A_INCIDENCIA = (r: ResultadoFefo, linea: number, pol: PoliticaSeveridad): Incidencia[] =>
  r.avisos.map((a) => incidencia(a.code, pol, { linea, params: a.params }));

export function decidirLinea(e: EntradaDecision): ResultadoDecision {
  const pol = e.politica;
  const linea = e.linea;
  const avisosEntrada = e.incidencias.filter((i) => i.severidad === 'AVISO');
  const duros = e.incidencias.filter((i) => i.severidad === 'BLOQUEANTE_DURO');
  const forma = e.incidencias.filter((i) => i.severidad === 'BLOQUEANTE_FORMA');
  const ev: EvidenciasDecision = {
    forzable: false,
    forzado: false,
    codigosForzados: [],
    psicotropo: e.prescrito?.medicamento.psicotropo ?? false,
    cn: e.prescrito?.presentacion.cn ?? null,
    alternativasDescartadas: [],
    sustitucionBloqueada: [],
    sustitutos: [],
    descartados: [],
    revisarManual: [],
  };
  const out = (decision: Decision, motivos: Incidencia[]): ResultadoDecision => ({
    decision,
    motivos,
    evidencias: ev,
    reglaVersion: e.reglaVersion,
  });

  // 1. Bloqueos
  if (duros.length) return out('NO_CONFORME', [...duros, ...forma, ...avisosEntrada]);
  if (forma.length) {
    const forzadosOk =
      e.forzado !== null &&
      forma.every((f) => e.forzado?.codigos.includes(f.code)) &&
      e.forzado.codigos.every((c) => forma.some((f) => f.code === c));
    if (!forzadosOk) {
      ev.forzable = true;
      return out('NO_CONFORME', [...forma, ...avisosEntrada]);
    }
    ev.forzado = true;
    ev.codigosForzados = [...new Set(forma.map((f) => f.code))];
  }
  /* v8 ignore next 2 -- MEDICAMENTO_NO_EN_SISTEMA (duro) ya cubre este caso */
  if (!e.prescrito)
    return out('NO_CONFORME', [incidencia('MEDICAMENTO_NO_EN_SISTEMA', pol, { linea, params: { linea } })]);

  const motivos: Incidencia[] = [...(ev.forzado ? forma : []), ...avisosEntrada, ...(e.avisosStock ?? [])];
  const P = e.prescrito;
  if (e.stock === 'NO_DISPONIBLE') {
    return out('PENDIENTE_STOCK', [...motivos, incidencia('STOCK_NO_DISPONIBLE', pol, { linea })]);
  }
  const stock = e.stock;
  const lotesDe = (cn: string) => stock[cn] ?? [];

  const fracciones = e.fracciones ?? null;
  const autorizada = P.presentacion.fraccionable ?? null;
  if (autorizada || fracciones?.formatos.length || fracciones?.porClasificar) {
    const caja = unidadesCaja(P.presentacion);
    ev.fraccion = {
      autorizada,
      texto: P.presentacion.fracciones ?? null,
      prescritas: P.unidadesForma ?? (caja !== null ? P.envases * caja : null),
      unidadesCaja: caja,
      formatos: (fracciones?.formatos ?? []).map(({ lotes, ...f }) => {
        const fefo = proponerLotes({ lotes, unidades: 1, hoy: e.hoy, duracionDias: e.ctx.duracionDias });
        return { ...f, disponible: fefo.disponibleTotal, lotes: fefo };
      }),
      porClasificar: fracciones?.porClasificar ?? 0,
    };
  }

  const entregado = e.entregado ?? [];
  // Psicótropos: un solo envase por receta, sea del tamaño que sea.
  const tope = P.medicamento.psicotropo
    ? Math.max(0, 1 - entregado.reduce((a, x) => a + x.envases, 0))
    : Infinity;
  const evaluados = e.candidatos.map((c) => {
    const formato = evaluarAlternativaFormato(P, c, e.ctx, e.equivalencia);
    return {
      c,
      formato,
      disponible: disponibleNoCaducado(lotesDe(c.presentacion.cn), e.hoy),
      restantes: Math.min(tope, envasesRestantes(P, entregado, c.presentacion.cn, formato)),
    };
  });
  const restantesPrescrito = Math.min(tope, envasesRestantes(P, entregado, P.presentacion.cn, null));
  const elegibles = (): PresentacionElegible[] => {
    const lista = [
      {
        c: P,
        formato: null as ResultadoFormato | null,
        disponible: disponibleNoCaducado(lotesDe(P.presentacion.cn), e.hoy),
        restantes: restantesPrescrito,
      },
      ...(e.config.allowPackSizeChange ? evaluados : [])
        .filter((x) => mismoMedicamento(P.medicamento, x.c.medicamento) || x.c.presentacion.cn === ev.cn)
        .sort((a, b) => ordenContenido(a.formato, b.formato)),
    ].map(({ c, formato, disponible, restantes }): PresentacionElegible => {
      const tipo = formato?.tipo ?? 'MISMA_PRESENTACION';
      const { cn, nombre, contenido, unidadContenido } = c.presentacion;
      return {
        cn,
        nombre,
        contenido: contenido ? [contenido, unidadContenido].filter(Boolean).join(' ') : null,
        tipo,
        restantes,
        disponible: e.entregaPasada ? null : disponible,
        motivos: formato?.motivos ?? [],
        // Si incumple la regla solo se puede registrar en alta manual: consta al menos el cambio.
        avisos: formato?.valido
          ? formato.avisos
          : tipo === 'CAMBIO_FORMATO' || tipo === 'CAMBIO_CONCENTRACION'
            ? [tipo]
            : [],
        nota: formato?.valido ? notaAdministracion(formato) : null,
        lotes:
          e.entregaPasada || disponible === 0
            ? null
            : proponerLotes({
                lotes: lotesDe(cn),
                unidades: Math.max(1, Math.min(restantes, disponible)),
                hoy: e.hoy,
                duracionDias: e.ctx.duracionDias,
              }),
        admiteFraccion:
          !formato && !!c.presentacion.fraccionable && (unidadesPendientesFraccion(P, entregado) ?? 0) > 0,
        porDefecto: false,
      };
    });
    const cabe = (x: PresentacionElegible) =>
      !x.motivos.length && x.disponible !== 0 && (x.restantes > 0 || x.admiteFraccion);
    const elegida = lista.find((x) => x.cn === ev.cn && cabe(x)) ?? lista.find(cabe);
    if (elegida) elegida.porDefecto = true;
    return lista;
  };

  // 2. Stock de la presentación prescrita
  const lotesPrescrito = lotesDe(P.presentacion.cn);
  if (disponibleNoCaducado(lotesPrescrito, e.hoy) > 0) {
    const fefo = proponerLotes({
      lotes: lotesPrescrito,
      unidades: P.envases,
      hoy: e.hoy,
      duracionDias: e.ctx.duracionDias,
    });
    ev.lotes = fefo;
    ev.presentaciones = elegibles();
    return out('DISPENSAR', [...motivos, ...AVISOS_FEFO_A_INCIDENCIA(fefo, linea, pol)]);
  }

  // 2b. Fracciones de la presentación prescrita
  const conFraccion = ev.fraccion?.formatos.some((f) => f.disponible > 0) ?? false;
  if (autorizada && fracciones?.estado === 'NO_DISPONIBLE')
    motivos.push(incidencia('FRACCIONES_NO_COMPROBADAS', pol, { linea }));
  if (conFraccion && !autorizada) motivos.push(incidencia(codigoSinAutorizar(autorizada), pol, { linea }));
  if (ofreceFraccion(ev) && !e.omitirFraccion)
    return out('DISPENSAR_FRACCION', [
      ...motivos,
      incidencia('FRACCION_SIN_ENVASE_COMPLETO', pol, { linea }),
    ]);

  // Con todo lo recetado ya entregado no hay nada que proponer, y tampoco es motivo para sustituir o pedir.
  const nadaPendiente = restantesPrescrito === 0 && evaluados.every((x) => x.restantes === 0);

  // 3. Otra presentación (mismo medicamento o mismo laboratorio) que cumpla la regla de formato
  if (e.config.allowPackSizeChange) {
    const validos = evaluados
      .filter(
        (x) =>
          x.formato.valido &&
          !x.formato.otroLaboratorio &&
          x.disponible > 0 &&
          (x.restantes > 0 || nadaPendiente),
      )
      .sort((a, b) => ordenFormato(a.formato, b.formato));
    for (const x of evaluados) {
      if (!x.formato.valido && !x.formato.otroLaboratorio) {
        ev.alternativasDescartadas.push({
          cn: x.c.presentacion.cn,
          nombre: x.c.presentacion.nombre,
          motivos: x.formato.motivos,
        });
      }
    }
    const mejor = validos[0];
    if (mejor) {
      const envases = Math.min(mejor.restantes, mejor.disponible);
      const lotes = proponerLotes({
        lotes: lotesDe(mejor.c.presentacion.cn),
        unidades: Math.max(1, envases),
        hoy: e.hoy,
        duracionDias: e.ctx.duracionDias,
      });
      ev.alternativaFormato = {
        cn: mejor.c.presentacion.cn,
        nregistro: mejor.c.medicamento.nregistro,
        nombre: mejor.c.presentacion.nombre,
        envases,
        formato: mejor.formato,
        nota: notaAdministracion(mejor.formato),
        lotes,
      };
      ev.cn = mejor.c.presentacion.cn;
      ev.presentaciones = elegibles();
      return out('DISPENSAR_CON_AVISO', [
        ...motivos,
        ...mejor.formato.avisos.map((a) => incidencia(a, pol, { linea })),
        ...AVISOS_FEFO_A_INCIDENCIA(lotes, linea, pol),
      ]);
    }
  }

  const pedido = (equivalentes: Candidato[]): NonNullable<EvidenciasDecision['pedido']> => ({
    cn: P.presentacion.cn,
    nombre: P.presentacion.nombre,
    labtitular: P.medicamento.labtitular,
    psum: P.medicamento.psum,
    equivalentes: equivalentes.map((c) => ({
      cn: c.presentacion.cn,
      nombre: c.presentacion.nombre,
      labtitular: c.medicamento.labtitular,
      psum: c.medicamento.psum,
    })),
  });

  // 4. ¿Sustitución permitida? (no se evalúan equivalentes si no lo está)
  const permitida = sustitucionPermitida(P.medicamento, e.ctx.clase, e.exclusiones);
  if (!permitida.permitida) {
    ev.sustitucionBloqueada = permitida.motivos;
    ev.pedido = pedido([]);
    return out('PEDIR', [...motivos, ...permitida.motivos.map((m) => incidencia(m, pol, { linea }))]);
  }

  // 5-7. Equivalentes de otros medicamentos
  const equivalentes: Candidato[] = [];
  for (const x of evaluados) {
    if (x.c.medicamento.nregistro === P.medicamento.nregistro) continue;
    if (x.c.medicamento.usoHumano) {
      ev.descartados.push({
        cn: x.c.presentacion.cn,
        nombre: x.c.presentacion.nombre,
        motivos: ['USO_HUMANO'],
      });
      continue;
    }
    // Solo misma composición y concentración: nunca menor concentración de otro medicamento.
    const equivalencia = evaluarEquivalencia(P.medicamento, x.c.medicamento, e.ctx, e.equivalencia);
    if (!equivalencia.equivalente) {
      // No normalizable → "revisar manualmente" (no se propone sola); el resto, descartado con motivo.
      (equivalencia.revisarManual ? ev.revisarManual : ev.descartados).push({
        cn: x.c.presentacion.cn,
        nombre: x.c.presentacion.nombre,
        motivos: equivalencia.motivos,
      });
      continue;
    }
    // El tamaño puede ser igual o menor, nunca más de lo que falta. Sin poder calcularlo, no se propone.
    const restantes = envasesRestantesSustituto(P, entregado, x.c, true);
    if (restantes === null || (restantes === 0 && !nadaPendiente)) {
      (restantes === null ? ev.revisarManual : ev.descartados).push({
        cn: x.c.presentacion.cn,
        nombre: x.c.presentacion.nombre,
        motivos: [restantes === null ? 'CANTIDAD_NO_NORMALIZABLE' : 'CANTIDAD_SUPERIOR'],
      });
      continue;
    }
    equivalentes.push(x.c);
    if (x.disponible > 0) {
      ev.sustitutos.push({
        cn: x.c.presentacion.cn,
        nregistro: x.c.medicamento.nregistro,
        nombre: x.c.presentacion.nombre,
        labtitular: x.c.medicamento.labtitular,
        origen: 'EQUIVALENTE',
        equivalencia,
        formato: null,
        modo: modoEfectivo(e.config.modoSustitucion, equivalencia),
        disponible: x.disponible,
        caducidadFefo: caducidadFefo(lotesDe(x.c.presentacion.cn), e.hoy),
        precioCoste: x.c.precioCoste ?? null,
        envases: Math.min(tope, restantes, x.disponible),
        nota: null,
        psum: x.c.medicamento.psum,
      });
    }
  }

  if (ev.sustitutos.length) {
    ev.sustitutos.sort(ordenSustitutos);
    ev.cn = ev.sustitutos[0]?.cn ?? null;
    return out('SUSTITUIR', [...motivos, incidencia('SUSTITUCION', pol, { linea })]);
  }
  ev.pedido = pedido(equivalentes);
  return out('PEDIR', motivos);
}

/** Preferencia: cambio de formato antes que de concentración; luego la cantidad total más cercana. */
function ordenFormato(a: ResultadoFormato, b: ResultadoFormato): number {
  const rank = (r: ResultadoFormato) => (r.tipo === 'CAMBIO_FORMATO' ? 0 : 1);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  const total = (r: ResultadoFormato) => (r.totalPorEnvase ?? new Decimal(0)).mul(r.envasesPropuestos);
  return total(b).comparedTo(total(a));
}

/** Primero las que cumplen la regla, de mayor a menor contenido. */
function ordenContenido(a: ResultadoFormato, b: ResultadoFormato): number {
  if (a.valido !== b.valido) return a.valido ? -1 : 1;
  return (b.totalPorEnvase ?? new Decimal(0)).comparedTo(a.totalPorEnvase ?? new Decimal(0));
}

/** Orden de propuesta (§4.4.2): con stock; caducidad FEFO más lejana; menor precio de coste. */
function ordenSustitutos(a: Sustituto, b: Sustituto): number {
  if (a.caducidadFefo !== b.caducidadFefo) {
    if (a.caducidadFefo === null) return 1;
    if (b.caducidadFefo === null) return -1;
    return comparar(b.caducidadFefo, a.caducidadFefo);
  }
  const pa = a.precioCoste !== null ? new Decimal(a.precioCoste) : null;
  const pb = b.precioCoste !== null ? new Decimal(b.precioCoste) : null;
  if (pa && pb) return pa.comparedTo(pb);
  if (pa) return -1;
  if (pb) return 1;
  return 0;
}

const ORDEN_GRAVEDAD: Decision[] = [
  'DISPENSAR',
  'DISPENSAR_FRACCION',
  'DISPENSAR_CON_AVISO',
  'SUSTITUIR',
  'PEDIR',
  'PENDIENTE_STOCK',
  'NO_CONFORME',
];

/** La receta se resume como el peor estado de sus líneas (§4.3). */
export function resumenReceta(decisiones: Decision[]): Decision | null {
  if (decisiones.length === 0) return null;
  return decisiones.reduce((a, b) => (ORDEN_GRAVEDAD.indexOf(b) > ORDEN_GRAVEDAD.indexOf(a) ? b : a));
}
