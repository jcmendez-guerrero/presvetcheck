import { and, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import {
  appendAudit,
  dispensacion,
  dispensacionVigente,
  evidenciaStockRetrospectiva,
  gtinCn,
  oposicionDato,
  propietario,
  receta,
  recepcionLinea,
  lineaVigente,
  recetaLinea,
  siwebVarianteFormato,
  siwebVariantMap,
  sustitucion,
  MAESTRA,
  type DbOrTx,
} from '@mmx/db';
import {
  buscarLoteVendido,
  evaluarMovimientosRetrospectivos,
  lotesVendidos,
  incidencia,
  puedeDispensarSustitucion,
  transicionSustitucion,
  exigirMotivoLote,
  esAvisoDeLaPropuesta,
  planificarDispensacion,
  proponerLotes,
  documentoValido,
  normalizarDni,
  parseFraccion,
  textoAnotacionDorso,
  textoResguardo,
  textoUnidadesDispensadas,
  unidadesEntregadas,
  validarFraccion,
  validarEnvase,
  validarForzado,
  comoAvisosAltaManual,
  validarContactoVoluntario,
  validarPropietario,
  validarVentaSinReceta,
  fechaEs,
  type Incidencia,
  type ParteFraccion,
  type RechazoFraccion,
  type ResultadoDecision,
  type SolicitudForzado,
} from '@mmx/domain';
import {
  ACCION_BORRAR_CONTACTO,
  DomainError,
  type Canal,
  type FraccionDispensada,
  type MetodoCaptura,
  type TipoDocumento,
  type ConsultaStockRetrospectivoBody,
  type ConsultaStockRetrospectivoResponse,
  type LoteVendido,
  type MotivoSinLotes,
} from '@mmx/shared';
import type { StockMovement } from '@mmx/siweb';
import { marcarOpuestos } from '@mmx/reports';
import { ahoraDe, hoyDe, politica, type AppDeps } from '../deps';
import { apuntarAcceso } from './auditoria';
import {
  RecetasService,
  estadoRecetaSegunLineas,
  exigirAltaManual,
  fechaOriginalValida,
  type ContextoPeticion,
} from './recetas';
import { entregadoPorLinea, prescritoDe, restantesSustituto } from './entregado';
import { LIMITE_VERIFICACION_MS } from './medicamentos';
import {
  NO_DISPENSABLES,
  ajustarPedidosTrasEntrega,
  asegurarPedido,
  entregadoEnLinea,
  exigirDispensable,
} from './pedidos';
import { estadoSustitucion } from './sustituciones';

const RECHAZO_FRACCION: Record<RechazoFraccion, string> = {
  NO_FRACCIONABLE: 'CIMAVet no autoriza fraccionar este medicamento',
  SIN_DATO_AUTORIZACION: 'No consta si CIMAVet autoriza fraccionar este medicamento',
  SUPERA_ENVASE: 'La cantidad llega a la caja completa: regístrala como envase',
  SUPERA_PRESCRITAS: 'La cantidad supera lo recetado',
  CONFIRMAR_CANTIDAD: 'Confirma que la cantidad no supera lo recetado',
};
const fraccionNoValida = (motivo: string, mensaje: string) =>
  new DomainError('FRACCION_NO_VALIDA', mensaje, { motivo });

export interface EnvaseDispensado {
  lote: string;
  caducidad: string | null;
  unidades: number;
  gtin: string | null;
  cnEscaneado: string | null;
  serie: string | null;
  metodoCaptura: MetodoCaptura;
  /** Producto de fracción; null o ausente = envase completo o, con `fraccion`, tomada de una caja. */
  varianteFraccion?: number | null;
}

export interface PropietarioDatos {
  nombre: string | null;
  movil: string | null;
  direccion: string | null;
  dni: string | null;
  tipoDocumento?: TipoDocumento | null;
}

export interface SolicitudConReceta {
  recetaId: string;
  lineaOrden: number;
  cn: string;
  envases: EnvaseDispensado[];
  motivoLoteDistinto: string | null;
  forzado: SolicitudForzado | null;
  sustitucionId: string | null;
  confirmaCambioFormato: boolean;
  notaEntregadaTutor: boolean;
  confirmaDosisNoAjustable: boolean;
  /** Entrega en fracción: cada envase es una parte (specs/031). */
  fraccion: Pick<FraccionDispensada, 'motivo' | 'acuerdoPropietario' | 'confirmaNoSupera'> | null;
  /** El cliente no quiere el resto: la línea se cierra aunque no se entregue todo lo recetado (specs/033). */
  cerrarResto: boolean;
  dniRetira: string | null;
  tipoDocumentoRetira: TipoDocumento | null;
  propietario: PropietarioDatos | null;
  pendientes: { lineas: number[]; contactoTutor: string | null } | null;
  /** Modo retrospectivo para formación con recetas del pasado (D-14). */
  modo?: 'en_vivo' | 'retrospectivo' | null | undefined;
  fechaOriginal?: string | null | undefined;
}

export interface SolicitudSinReceta {
  canal: Canal;
  cn: string;
  envases: EnvaseDispensado[];
  motivoLoteDistinto: string | null;
  forzado: SolicitudForzado | null;
  especieId: number | null;
  propietario: PropietarioDatos | null;
  referenciaPedido: string | null;
  modo?: 'en_vivo' | 'retrospectivo' | null | undefined;
  fechaOriginal?: string | null | undefined;
}

/**
 * Primera dispensación de la receta (referencia de la validez). En alta manual es la fecha de entrega más
 * antigua; las 12:00 UTC caen siempre en el mismo día en Madrid, también en los cambios de hora.
 */
export function primeraDispensacion(actual: Date | null, ahora: Date, fechaOriginal: string | null): Date {
  if (!fechaOriginal) return actual ?? ahora;
  const f = new Date(`${fechaOriginal}T12:00:00Z`);
  return actual && actual < f ? actual : f;
}

const codigos = (incs: Incidencia[], sev: Incidencia['severidad']) => [
  ...new Set(incs.filter((i) => i.severidad === sev).map((i) => i.code)),
];

export class DispensacionesService {
  private readonly recetas: RecetasService;
  constructor(private readonly d: AppDeps) {
    this.recetas = new RecetasService(d);
  }

  /**
   * Modo retrospectivo: comprueba en el servidor la venta del día original. Sus incidencias se suman a las del
   * escaneo (sin venta → bloqueo forzable con motivo; fecha antigua → aviso). En fracción se comprueba cada producto
   * por separado. Devuelve la comprobación que corresponde a cada envase, o `null` en modo en vivo.
   */
  private async retrospectivoDe(
    s: {
      modo?: string | null | undefined;
      fechaOriginal?: string | null | undefined;
      envases: EnvaseDispensado[];
      fraccion?: unknown;
    },
    cn: string,
    escaneo: Incidencia[],
  ) {
    if (s.modo !== 'retrospectivo' || !s.fechaOriginal) return null;
    const revisiones = new Map<number | null, Awaited<ReturnType<typeof this.revisarRetrospectivo>>>();
    for (const variantId of new Set(s.envases.map((e) => e.varianteFraccion ?? null))) {
      const partes = s.envases.filter((e) => (e.varianteFraccion ?? null) === variantId);
      const deUnaCaja = !!s.fraccion && variantId === null;
      const r = await this.revisarRetrospectivo(
        {
          cn,
          fechaOriginal: s.fechaOriginal,
          // Lo tomado de una caja se vende como caja o como fracción: basta una venta, sin comparar cantidades.
          unidadesRequeridas: deUnaCaja ? 1 : partes.reduce((a, e) => a + e.unidades, 0),
          ...(variantId !== null ? { variantId } : {}),
        },
        deUnaCaja,
      );
      for (const i of r.incidencias) if (!escaneo.some((x) => x.code === i.code)) escaneo.push(i);
      this.comprobarLotesDeVentas(deUnaCaja ? partes.map((e) => ({ ...e, unidades: 0 })) : partes, r.lotes);
      revisiones.set(variantId, r);
    }
    return (e: EnvaseDispensado) => revisiones.get(e.varianteFraccion ?? null)!;
  }

  /**
   * Un envase «confirmado desde las ventas» (`ventas_dia`, specs/021) tiene que constar en las ventas que consulta el
   * servidor, y no más envases de los vendidos. Sin esa consulta (en vivo, alta manual) no se admite.
   */
  private comprobarLotesDeVentas(envases: EnvaseDispensado[], vendidos: LoteVendido[]): void {
    const usados = new Map<LoteVendido, number>();
    for (const e of envases) {
      if (e.metodoCaptura !== 'ventas_dia') continue;
      const opcion = buscarLoteVendido(vendidos, e);
      if (!opcion)
        throw new DomainError(
          'VALIDACION',
          'El lote confirmado no consta en las ventas de ese día. Escanéalo o escríbelo a mano.',
        );
      const total = (usados.get(opcion) ?? 0) + e.unidades;
      if (total > opcion.unidades)
        throw new DomainError(
          'VALIDACION',
          'Hay más envases confirmados de un lote que los vendidos ese día. Escribe el resto a mano.',
        );
      usados.set(opcion, total);
    }
  }

  private async seriesDispensadas(cn: string): Promise<string[]> {
    const rows = await this.d.db
      .select({ s: dispensacion.serial })
      .from(dispensacion)
      .where(and(eq(dispensacion.cn, cn), dispensacionVigente));
    return rows.map((r) => r.s).filter((s): s is string => !!s);
  }

  /** Validaciones de escaneo de todos los envases (SPEC §4.6). */
  private async validarEnvases(p: {
    cn: string;
    envases: EnvaseDispensado[];
    loteRecomendado: (e: EnvaseDispensado) => string | null;
    motivo: string | null;
    yaDispensadas: number;
    max: number;
    psicotropo: boolean;
    linea?: number;
    /** Fecha con la que se comprueba la caducidad del envase (alta manual: la de la entrega). */
    hoy?: string;
  }): Promise<Incidencia[]> {
    const series = await this.seriesDispensadas(p.cn);
    const out: Incidencia[] = [];
    let acumuladas = p.yaDispensadas;
    for (const e of p.envases) {
      const incs = validarEnvase({
        ...(p.linea !== undefined ? { linea: p.linea } : {}),
        cnSeleccionado: p.cn,
        envase: { cn: e.cnEscaneado, lote: e.lote, caducidad: e.caducidad, serie: e.serie },
        loteRecomendado: p.loteRecomendado(e),
        motivoLoteDistinto: p.motivo,
        unidadesYaDispensadas: acumuladas,
        unidadesAhora: e.unidades,
        unidadesMax: p.max,
        seriesYaDispensadas: series,
        psicotropo: p.psicotropo,
        hoy: p.hoy ?? hoyDe(this.d),
        politica: politica(this.d),
      });
      acumuladas += e.unidades;
      for (const i of incs)
        if (!out.some((x) => x.code === i.code && JSON.stringify(x.params) === JSON.stringify(i.params)))
          out.push(i);
    }
    exigirMotivoLote(out, p.motivo);
    return out;
  }

  /**
   * Comprueba los bloqueos del escaneo: los duros nunca se pueden forzar; los de forma (grupo
   * "producto no válido") exigen que el forzado los incluya junto con los de la receta.
   */
  private comprobarBloqueos(
    lineaIncs: Incidencia[],
    escaneoIncs: Incidencia[],
    forzado: SolicitudForzado | null,
  ): string[] {
    const duros = codigos(escaneoIncs, 'BLOQUEANTE_DURO');
    if (duros.length)
      throw new DomainError('DISPENSACION_BLOQUEADA', 'Bloqueo no forzable', { codigos: duros });
    const forma = [
      ...new Set([...codigos(lineaIncs, 'BLOQUEANTE_FORMA'), ...codigos(escaneoIncs, 'BLOQUEANTE_FORMA')]),
    ];
    if (!forma.length) return [];
    if (!forzado)
      throw new DomainError('DISPENSACION_BLOQUEADA', 'Hay defectos: hace falta forzar', {
        forzables: forma,
      });
    return validarForzado([...lineaIncs, ...escaneoIncs], forzado).codigos;
  }

  /**
   * Alta manual (specs/011): solo la veterinaria responsable, con la receta ya confirmada; la entrega se registra
   * siempre como retrospectiva, con fecha original entre la emisión y hoy (aunque el modo formación esté apagado).
   */
  private async prepararManual(s: SolicitudConReceta, c: ContextoPeticion): Promise<boolean> {
    const [rec] = await this.d.db
      .select({ origen: receta.origen, confirmacion: receta.confirmacion, fechaEmision: receta.fechaEmision })
      .from(receta)
      .where(eq(receta.id, s.recetaId));
    if (rec?.origen !== 'manual') return false;
    exigirAltaManual(this.d, c.usuario);
    // Solo "comprobado" pasa por la comprobación estricta de CIMAVet; evaluar no la sustituye (el estado sí cambia).
    if ((rec.confirmacion as { comprobadoConOriginal?: boolean } | null)?.comprobadoConOriginal !== true)
      throw new DomainError('VALIDACION', 'Confirma los datos de la receta antes de registrar la entrega');
    if (!fechaOriginalValida(s.fechaOriginal ?? null, rec.fechaEmision, hoyDe(this.d)))
      throw new DomainError('FECHA_ORIGINAL_INVALIDA');
    s.modo = 'retrospectivo';
    return true;
  }

  async dispensarConReceta(s: SolicitudConReceta, c: ContextoPeticion) {
    if (!s.envases.length) throw new DomainError('VALIDACION', 'Indica al menos un envase');
    if (s.cerrarResto && s.fraccion)
      throw new DomainError('VALIDACION', 'Una entrega en fracción ya cierra el medicamento');
    const manual = await this.prepararManual(s, c);
    // Entrega pasada (specs/017): alta manual o modo formación. Sin stock de hoy ni lote recomendado.
    const pasada =
      manual || (s.modo === 'retrospectivo' && this.d.config.RETROSPECTIVE_DISPENSATION_MODE === 'enabled');
    // Validez de la receta, caducidad del envase y primera dispensación en la fecha de la entrega (specs/017).
    const fechaRef = pasada ? (s.fechaOriginal ?? null) : null;
    if (s.modo === 'retrospectivo' && !manual) {
      if (this.d.config.RETROSPECTIVE_DISPENSATION_MODE !== 'enabled') {
        throw new DomainError('MODO_RETROSPECTIVO_DESHABILITADO');
      }
      if (!s.fechaOriginal) {
        throw new DomainError('VALIDACION', 'Indica la fecha original en modo retrospectivo');
      }
    }
    const modoFormacion = s.modo === 'retrospectivo';
    const [lineaDb] = await this.d.db
      .select()
      .from(recetaLinea)
      .where(and(eq(recetaLinea.recetaId, s.recetaId), eq(recetaLinea.orden, s.lineaOrden)));
    if (!lineaDb) throw new DomainError('NO_ENCONTRADO', 'Línea de receta no encontrada');
    exigirDispensable(lineaDb);
    // Se lee antes de evaluar: si entretanto se entrega algo, el máximo calculado ya no vale y la transacción lo rechaza.
    const { envases: ya, forma: yaForma, comparable } = await entregadoEnLinea(this.d.db, lineaDb.id);
    // 1. Evaluación sin forzado para conocer los defectos de la línea; con forzado si procede.
    // Las dos evaluaciones comparten la espera máxima a CIMAVet.
    const limite = AbortSignal.timeout(LIMITE_VERIFICACION_MS);
    // Si no se pide la fracción, la decisión es la de siempre: caja, otro formato, sustituto o pedido.
    const sinFraccion = s.fraccion ? [] : 'todas';
    const ev0 = await this.recetas.evaluar(
      s.recetaId,
      c,
      {},
      false,
      fechaRef,
      modoFormacion,
      limite,
      sinFraccion,
    );
    const l0 = ev0.lineas.find((x) => x.orden === s.lineaOrden);
    if (!l0) throw new DomainError('NO_ENCONTRADO', 'Línea de receta no encontrada');
    // Pedir forzar con un bloqueo duro presente se rechaza explícitamente (nunca se fuerza un BLOQUEANTE_DURO).
    if (s.forzado && l0.incidencias.some((i) => i.severidad === 'BLOQUEANTE_DURO'))
      validarForzado(l0.incidencias, s.forzado);
    const formaLinea = codigos(l0.incidencias, 'BLOQUEANTE_FORMA');
    const ev =
      s.forzado && formaLinea.length
        ? await this.recetas.evaluar(
            s.recetaId,
            c,
            {
              [s.lineaOrden]: {
                ...s.forzado,
                codigos: s.forzado.codigos.filter((x) => formaLinea.includes(x)),
              },
            },
            false,
            fechaRef,
            modoFormacion,
            limite,
            sinFraccion,
          )
        : ev0;
    const linea = ev.lineas.find((x) => x.orden === s.lineaOrden)!;
    const r: ResultadoDecision = linea.resultado;
    if (!s.fraccion && s.envases.some((e) => e.varianteFraccion))
      throw new DomainError('VALIDACION', 'Marca la entrega como dispensación fraccionada', {
        campo: 'fraccion',
      });
    // Sin autorización no hay fracción que entregar: se dice eso, y no que falta stock.
    if (s.fraccion && !manual && ['PEDIR', 'SUSTITUIR', 'DISPENSAR_CON_AVISO'].includes(r.decision)) {
      const prescrita = await this.recetas.med.presentacion(r.evidencias.cn ?? '');
      if (prescrita && prescrita.fraccionable !== true) {
        const motivo = prescrita.fraccionable === false ? 'NO_FRACCIONABLE' : 'SIN_DATO_AUTORIZACION';
        throw fraccionNoValida(motivo, RECHAZO_FRACCION[motivo]);
      }
    }
    const bloqueada = !['DISPENSAR', 'DISPENSAR_FRACCION', 'DISPENSAR_CON_AVISO', 'SUSTITUIR'].includes(
      r.decision,
    );
    // Antes que la decisión: una fracción cierra la línea aunque falte cantidad, y «ya está dispensado» explica más que
    // «sin existencias».
    if ((s.fraccion || bloqueada || yaForma > 0) && lineaDb.estado === 'DISPENSADA')
      throw new DomainError('CONFLICTO', 'Este medicamento de la receta ya está dispensado');
    if (bloqueada) {
      throw new DomainError('DISPENSACION_BLOQUEADA', `La línea está en ${r.decision}`, {
        decision: r.decision,
        codigos: r.motivos.filter((m) => m.severidad !== 'AVISO').map((m) => m.code),
        forzables: r.evidencias.forzable ? codigos(linea.incidencias, 'BLOQUEANTE_FORMA') : [],
      });
    }
    const [rec] = await this.d.db.select().from(receta).where(eq(receta.id, s.recetaId));
    const conf = (await this.recetas.obtener(s.recetaId)).ficha.confirmacion!;

    // 2. Presentación permitida y tope de unidades según la decisión.
    let cnPermitido: string;
    /** Envases que se admiten ahora y los que aún caben sin superar lo recetado (deciden si la línea queda completa). */
    let admitidos: number;
    let restantes: number;
    let loteRecomendado: string | null = null;
    let sust: typeof sustitucion.$inferSelect | null = null;
    let cambioFormato = false;
    let cambioConcentracion = false;
    let nota: string | null;
    const envasesPrescritos = lineaDb.cantidadEnvases ?? 1;
    const ahoraEnvases = s.envases.reduce((a, e) => a + e.unidades, 0);
    const presPrescrita = lineaDb.cnPrescrito
      ? await this.recetas.med.presentacion(lineaDb.cnPrescrito)
      : null;
    const prescritoFormato = await prescritoDe(this.recetas.med, lineaDb);
    const entregado =
      (await entregadoPorLinea(this.d.db, this.d.cimavet, [lineaDb.id])).get(lineaDb.id) ?? [];
    // Otra presentación que la propuesta: los avisos de la propuesta se cambian por los de la elegida.
    let avisosLinea = r.motivos.filter((m) => m.severidad === 'AVISO').map((m) => m.code);
    // Entrega pasada: el stock de hoy no cuenta y la línea sale en DISPENSAR; si se entregó un sustituto ya
    // aprobado, se registra la sustitución (specs/017).
    const sustitucionPasada = pasada && !!s.sustitucionId;
    if (s.fraccion) {
      // Solo de la prescrita. La cantidad la comprueba `validarFraccion`; aquí no se cuentan envases.
      if (
        sustitucionPasada ||
        !['DISPENSAR', 'DISPENSAR_FRACCION'].includes(r.decision) ||
        s.cn !== r.evidencias.cn
      )
        throw fraccionNoValida('SOLO_PRESCRITA', 'Solo se fracciona la presentación prescrita');
      cnPermitido = s.cn;
      admitidos = Infinity;
      restantes = 0;
      loteRecomendado = r.evidencias.lotes?.recomendado?.lote ?? null;
      nota = null;
    } else if (r.decision !== 'SUSTITUIR' && !sustitucionPasada) {
      // La persona elige entre la prescrita y los demás tamaños del mismo medicamento (specs/033).
      const presentaciones = r.evidencias.presentaciones ?? [];
      const elegida = presentaciones.find((p) => p.cn === s.cn);
      const sePuede = (p: (typeof presentaciones)[number]) =>
        manual || (!p.motivos.length && p.disponible !== 0);
      if (!elegida || !sePuede(elegida))
        throw new DomainError('VALIDACION', 'Esa presentación no se puede entregar en esta línea', {
          cnPermitidos: presentaciones.filter(sePuede).map((p) => p.cn),
          ...(elegida ? { motivos: elegida.motivos } : {}),
        });
      cambioFormato = elegida.tipo === 'CAMBIO_FORMATO';
      cambioConcentracion = elegida.tipo === 'CAMBIO_CONCENTRACION';
      const cambia = cambioFormato || cambioConcentracion;
      // En alta manual el cambio ya pasó: consta como aviso para revisar, sin confirmaciones.
      if (cambia && !manual && !s.confirmaCambioFormato)
        throw new DomainError('VALIDACION', 'Confirma el cambio de formato con el cliente', {
          requiere: 'confirmaCambioFormato',
        });
      if (cambioConcentracion && !manual && !s.notaEntregadaTutor)
        throw new DomainError('VALIDACION', 'Entrega la nota de administración al tutor', {
          requiere: 'notaEntregadaTutor',
        });
      if (elegida.avisos.includes('DOSIS_NO_AJUSTABLE') && !manual && !s.confirmaDosisNoAjustable) {
        throw new DomainError(
          'VALIDACION',
          'Confirma expresamente que la dosis no se ajusta con unidades enteras',
          { requiere: 'confirmaDosisNoAjustable' },
        );
      }
      if (cambia && elegida.disponible !== null && ahoraEnvases > elegida.disponible)
        throw new DomainError('VALIDACION', `Solo hay ${elegida.disponible} envases disponibles`, {
          disponible: elegida.disponible,
        });
      cnPermitido = elegida.cn;
      restantes = elegida.restantes;
      // Alta manual con una cantidad que no se puede comparar: consta el cambio, no un exceso que no se sabe.
      admitidos =
        elegida.motivos.length && !elegida.motivos.includes('CANTIDAD_SUPERIOR') ? Infinity : restantes;
      loteRecomendado = elegida.lotes?.recomendado?.lote ?? null;
      nota = elegida.nota;
      if (elegida.cn !== r.evidencias.cn) {
        const propuestos = (r.evidencias.alternativaFormato ?? r.evidencias).lotes;
        avisosLinea = [
          ...avisosLinea.filter((code) => !esAvisoDeLaPropuesta(code, propuestos)),
          ...elegida.avisos,
          ...(elegida.lotes?.avisos.map((a) => a.code) ?? []),
        ];
      }
    } else {
      if (!s.sustitucionId)
        throw new DomainError(
          'SUSTITUCION_REQUISITOS',
          'Inicia la sustitución y registra el consentimiento y el aviso',
        );
      [sust] = (await this.d.db.select().from(sustitucion).where(eq(sustitucion.id, s.sustitucionId))) as [
        typeof sustitucion.$inferSelect,
      ];
      if (!sust || sust.recetaLineaId !== lineaDb.id)
        throw new DomainError('NO_ENCONTRADO', 'Sustitución no encontrada');
      const st = estadoSustitucion(sust);
      if (!puedeDispensarSustitucion(st)) throw new DomainError('SUSTITUCION_REQUISITOS');
      cnPermitido = sust.cnPropuesto;
      restantes = await restantesSustituto(
        this.recetas.med,
        prescritoFormato,
        entregado,
        sust,
        envasesPrescritos,
      );
      admitidos = restantes;
      // Entrega pasada: sin lote recomendado (no se consulta el almacén de hoy).
      if (!pasada) {
        const st2 = await this.d.stock.lotes(cnPermitido, null);
        const fefo = proponerLotes({
          lotes: st2.lotes,
          unidades: 1,
          hoy: hoyDe(this.d),
          duracionDias: lineaDb.duracionDias,
        });
        // Superar lo recetado es un bloqueo propio: solo se avisa aquí si cabe en la receta y no hay tantos.
        if (ahoraEnvases <= restantes && ahoraEnvases > fefo.disponibleTotal)
          throw new DomainError('VALIDACION', `Solo hay ${fefo.disponibleTotal} envases disponibles`, {
            disponible: fefo.disponibleTotal,
          });
        loteRecomendado = fefo.recomendado?.lote ?? null;
      }
      nota = (sust.equivalencia as { nota?: string | null }).nota ?? null;
    }
    if (s.cn !== cnPermitido) {
      throw new DomainError('VALIDACION', 'La presentación no es la propuesta para esta línea', {
        cnPermitido,
      });
    }
    const pres = await this.recetas.med.presentacion(cnPermitido);
    const med = pres ? await this.recetas.med.info(pres.nregistro) : null;
    if (!pres || !med) throw new DomainError('NO_ENCONTRADO');

    // 2b. Entrega en fracción (guía §5.9, specs/031): solo de la presentación prescrita, sin superar lo recetado.
    const formatos = r.evidencias.fraccion?.formatos ?? [];
    const partes = new Map<EnvaseDispensado, ParteFraccion & { sku: string | null }>();
    let incsFraccion: Incidencia[] = [];
    if (s.fraccion) {
      for (const e of s.envases) {
        const f = formatos.find((x) => x.variantId === e.varianteFraccion);
        if (e.varianteFraccion && !f)
          throw fraccionNoValida(
            'PRODUCTO_NO_ES_FRACCION',
            'El producto elegido no es una fracción de este medicamento en Siweb360',
          );
        if (!f && r.decision === 'DISPENSAR_FRACCION')
          throw fraccionNoValida('SIN_CAJAS', 'No constan cajas de las que tomar la fracción');
        partes.set(e, {
          variantId: f?.variantId ?? null,
          sku: f?.sku ?? null,
          formato: f?.formato ?? parseFraccion(pres.fracciones)?.unidad ?? 'unidad',
          cantidad: e.unidades,
          contenido: f ? f.contenido : 1,
        });
      }
      const v = validarFraccion({
        presentacion: pres,
        partes: [...partes.values()],
        prescrito: { envases: envasesPrescritos, unidadesForma: lineaDb.unidadesFormaPrescritas },
        entregado: {
          envases: ya,
          unidadesForma: yaForma,
          comparable,
          // Un envase más pequeño no cuenta como una caja de las recetadas.
          ...(entregado.some((e) => e.cn !== cnPermitido)
            ? {
                equivalentes: prescritoFormato ? unidadesEntregadas(prescritoFormato, entregado) : null,
              }
            : {}),
        },
        psicotropo: med.psicotropo,
        confirmaNoSupera: s.fraccion.confirmaNoSupera,
        politica: politica(this.d),
        linea: s.lineaOrden,
      });
      // Alta manual: la entrega ya ocurrió y sus defectos quedan como aviso. La caja entera no: es un error al escribir.
      const rechazo = manual ? v.rechazos.find((x) => x === 'SUPERA_ENVASE') : v.rechazos[0];
      if (rechazo) throw fraccionNoValida(rechazo, RECHAZO_FRACCION[rechazo]);
      incsFraccion = v.incidencias;
    }

    // 2c. Psicótropos: identidad de quien retira con documento válido (se anota cifrado). En alta manual, aviso.
    const dniValido = documentoValido(s.dniRetira, s.tipoDocumentoRetira);
    if (med.psicotropo && !dniValido && !manual)
      throw new DomainError(
        'DNI_RETIRA_OBLIGATORIO',
        'Psicótropo: falta un documento de identidad válido de quien retira',
      );

    // 3. Escaneo y forzado combinado (receta + envase).
    // Entrega pasada (alta manual o modo formación): el lote es el que se entregó; no hay lote recomendado que
    // seguir ni motivo que pedir, y en el registro quedan vacíos.
    const loteRecomendadoDe = (e: EnvaseDispensado): string | null =>
      pasada
        ? null
        : e.varianteFraccion
          ? (formatos.find((f) => f.variantId === e.varianteFraccion)?.lotes.recomendado?.lote ?? null)
          : loteRecomendado;
    const escaneoVivo = await this.validarEnvases({
      cn: cnPermitido,
      envases: s.envases,
      loteRecomendado: loteRecomendadoDe,
      motivo: s.motivoLoteDistinto,
      // En fracción, la cantidad ya la ha comprobado `validarFraccion`: aquí no se cuentan cajas.
      yaDispensadas: s.fraccion ? 0 : ya,
      max: s.fraccion ? Infinity : ya + admitidos,
      psicotropo: med.psicotropo && !s.fraccion,
      linea: s.lineaOrden,
      ...(fechaRef ? { hoy: fechaRef } : {}),
    });
    escaneoVivo.push(...incsFraccion);
    // Alta manual: sin consulta de ventas en Siweb360 (el stock no cuenta) y todo defecto del envase es aviso.
    const escaneo = manual ? comoAvisosAltaManual(escaneoVivo) : escaneoVivo;
    const retro = manual ? null : await this.retrospectivoDe(s, cnPermitido, escaneo);
    if (!retro) this.comprobarLotesDeVentas(s.envases, []);
    if (manual) {
      if (med.psicotropo && !dniValido)
        escaneo.push(incidencia('DNI_RETIRA_NO_INDICADO', politica(this.d), { linea: s.lineaOrden }));
      // Aviso, nunca bloqueo: las recepciones anteriores a la aplicación pueden no estar registradas.
      const recibidos = new Set(
        (
          await this.d.db
            .select({ lote: recepcionLinea.lote })
            .from(recepcionLinea)
            .where(and(eq(recepcionLinea.cn, cnPermitido), lineaVigente))
        ).map((x) => x.lote),
      );
      if (s.envases.some((e) => !recibidos.has(e.lote)))
        escaneo.push(incidencia('LOTE_NO_RECIBIDO', politica(this.d), { linea: s.lineaOrden }));
    }
    const forzados = this.comprobarBloqueos(linea.incidencias, escaneo, s.forzado);
    // Quedaba cantidad por entregar y aun así consta como entregada: se cerró porque el cliente no quiso el resto.
    if (lineaDb.estado === 'DISPENSADA' && restantes > 0)
      throw new DomainError(
        'CONFLICTO',
        'Este medicamento ya consta como entregado. Para entregar más, anula antes la última entrega.',
      );
    if (s.propietario) validarPropietario('presencial', s.propietario);
    if (s.pendientes?.lineas.length) {
      const plan = planificarDispensacion(
        ev.lineas
          .filter((x) => x.estado !== 'NO_QUERIDA')
          .map((x) => ({
            orden: x.orden,
            decision: x.resultado.decision,
            dispensarAhora: x.orden === s.lineaOrden,
          })),
        this.d.config.ALLOW_PARTIAL_DISPENSATION,
        conf.tipo,
      );
      if (!plan.permitido)
        throw new DomainError(
          'VALIDACION',
          'La dispensación parcial está desactivada (ALLOW_PARTIAL_DISPENSATION=false)',
        );
    }

    const forma = await this.recetas.med.nombreMaestra(MAESTRA.FORMAS, med.formaId);
    // Código y nombre oficial de la especie; sin identificar, lo que se escribió (specs/037).
    const especies = await this.recetas.med.especies();
    const elegida = conf.especie.especieId ?? especies.resolver(conf.especie.texto);
    const especieIds = elegida === null ? null : [especies.canonica(elegida)];
    const especie = elegida === null ? conf.especie.texto : especies.nombre(elegida);
    const ahora = ahoraDe(this.d);
    const avisos = [...avisosLinea, ...escaneo.filter((i) => i.severidad === 'AVISO').map((i) => i.code)];
    const prescrito = sust || cambioFormato || cambioConcentracion ? presPrescrita : null;

    const ids = await this.d.db.transaction(async (tx) => {
      // Bloquea la receta y la línea (siempre en ese orden) y comprueba que nadie ha dispensado de ella desde las
      // validaciones (doble clic, dos pestañas, reintento de red): si no, se superarían las unidades prescritas.
      await tx.select({ id: receta.id }).from(receta).where(eq(receta.id, s.recetaId)).for('update');
      const [bloqueada] = await tx
        .select({ estado: recetaLinea.estado })
        .from(recetaLinea)
        .where(eq(recetaLinea.id, lineaDb.id))
        .for('update');
      exigirDispensable(bloqueada!);
      const ahoraYa = await entregadoEnLinea(tx, lineaDb.id);
      const cerrada = bloqueada?.estado === 'DISPENSADA' && lineaDb.estado !== 'DISPENSADA';
      if (cerrada || ahoraYa.envases !== ya || ahoraYa.forma !== yaForma)
        throw new DomainError('CONFLICTO', 'Se acaba de dispensar esta línea: vuelve a cargar la receta');
      const propietarioId = s.propietario ? await this.guardarPropietario(tx, s.propietario, c) : null;
      const out: string[] = [];
      for (const e of s.envases) {
        const parte = partes.get(e);
        const recomendado = loteRecomendadoDe(e);
        const [row] = await tx
          .insert(dispensacion)
          .values({
            recetaLineaId: lineaDb.id,
            recetaId: s.recetaId,
            canal: 'presencial',
            conReceta: true,
            cn: cnPermitido,
            nregistro: med.nregistro,
            nombreFarmaco: pres.nombre,
            principioActivoTxt: this.recetas.med.textoPrincipiosActivos(med),
            formaTxt: forma,
            especieTxt: especie || null,
            especieIds,
            lote: e.lote,
            caducidad: e.caducidad,
            // En fraccionada no se entrega ningún envase completo: cuentan las unidades de dosificación.
            unidades: parte ? 0 : e.unidades,
            unidadesForma: parte ? parte.cantidad * (parte.contenido ?? 1) : null,
            unidadesTexto: textoUnidadesDispensadas(pres, parte ?? { envases: e.unidades }),
            fraccion:
              parte && s.fraccion
                ? {
                    ...parte,
                    motivo: s.fraccion.motivo,
                    acuerdoPropietario: true,
                    confirmaNoSupera: s.fraccion.confirmaNoSupera,
                    fraccionAutorizada: pres.fracciones ?? null,
                  }
                : null,
            dniRetiraEnc:
              med.psicotropo && dniValido
                ? this.d.cipher.encrypt(normalizarDni(s.dniRetira as string))
                : null,
            gtin: e.gtin,
            serial: e.serie,
            metodoCaptura: e.metodoCaptura,
            loteFefoRecomendado: recomendado,
            motivoLoteDistinto: recomendado && e.lote !== recomendado ? s.motivoLoteDistinto : null,
            esSustitucion: !!sust,
            cnPrescrito: lineaDb.cnPrescrito,
            nombrePrescrito: prescrito?.nombre ?? null,
            sustitucionId: sust?.id ?? null,
            cambioFormato,
            cambioConcentracion,
            forzado: forzados.length > 0,
            defectosForzados: forzados,
            motivoForzado: forzados.length ? (s.forzado?.motivo.trim() ?? null) : null,
            avisos: [...new Set(avisos)] as never,
            propietarioId,
            procedimientoVersion: sust?.procedimientoVersion ?? null,
            reglaVersion: r.reglaVersion,
            empleado: c.usuario.id,
            fechaVenta: ahora,
            modo: s.modo ?? 'en_vivo',
            fechaOriginal: s.modo === 'retrospectivo' && s.fechaOriginal ? s.fechaOriginal : null,
          })
          .returning({ id: dispensacion.id });
        out.push(row!.id);
        if (retro && s.fechaOriginal) {
          const ventas = retro(e);
          const forzadoRetro = forzados.includes('SIN_MOVIMIENTO_STOCK_RETROSPECTIVO');
          await tx.insert(evidenciaStockRetrospectiva).values({
            dispensacionId: row!.id,
            cn: cnPermitido,
            variantId: ventas.variantId,
            fechaOriginal: s.fechaOriginal,
            movimientosConsultados: ventas.movimientos as never,
            unidadesRequeridas: ventas.unidadesRequeridas,
            unidadesEncontradas: ventas.unidadesEncontradas,
            resultado: ventas.estado,
            forzado: forzadoRetro,
            motivoForzado: forzadoRetro ? (s.forzado?.motivo.trim() ?? null) : null,
          });
        }
        if (e.gtin && (e.cnEscaneado === null || e.cnEscaneado === cnPermitido)) {
          // Tabla aprendida GTIN → CN, confirmada por una persona al dispensar (SPEC §4.6).
          await tx
            .insert(gtinCn)
            .values({ gtin: e.gtin, cn: cnPermitido, confirmadoPor: c.usuario.id, confirmadoAt: ahora })
            .onConflictDoNothing();
        }
      }
      // Una fracción cierra la línea; con envases, cuando ya no cabe ninguno más del tamaño entregado.
      const completa = !!s.fraccion || ahoraEnvases >= restantes;
      const cierraResto = s.cerrarResto && !completa;
      await tx
        .update(recetaLinea)
        .set({
          estado: completa || cierraResto ? 'DISPENSADA' : 'PENDIENTE_ENTREGA',
          esperaDescartadaAt: null,
        })
        .where(eq(recetaLinea.id, lineaDb.id));
      await ajustarPedidosTrasEntrega(tx, lineaDb, completa || cierraResto, c);
      for (const orden of s.pendientes?.lineas ?? []) {
        if (orden === s.lineaOrden) continue;
        const [lp] = await tx
          .select()
          .from(recetaLinea)
          .where(and(eq(recetaLinea.recetaId, s.recetaId), eq(recetaLinea.orden, orden)));
        if (!lp || ['DISPENSADA', ...NO_DISPENSABLES].includes(lp.estado)) continue;
        await tx
          .update(recetaLinea)
          .set({ estado: 'PENDIENTE_ENTREGA', esperaDescartadaAt: null })
          .where(eq(recetaLinea.id, lp.id));
        if (lp.cnPrescrito) {
          await asegurarPedido(
            tx,
            this.d,
            lp.id,
            {
              cn: lp.cnPrescrito,
              motivo: 'Dispensación parcial: receta retenida',
              contactoTutor: s.pendientes?.contactoTutor ?? null,
            },
            c,
          );
        }
      }
      await tx
        .update(receta)
        .set({
          estado: await estadoRecetaSegunLineas(tx, s.recetaId),
          primeraDispensacionAt: primeraDispensacion(rec?.primeraDispensacionAt ?? null, ahora, fechaRef),
        })
        .where(eq(receta.id, s.recetaId));
      if (sust) {
        const st = transicionSustitucion(
          estadoSustitucion(sust),
          { tipo: 'DISPENSAR' },
          c.usuario.roles[0] ?? 'empleado',
        );
        await tx
          .update(sustitucion)
          .set({
            estado: st.estado,
            historial: [
              ...((sust.historial as unknown[]) ?? []),
              { estado: st.estado, por: c.usuario.id, at: ahora.toISOString(), dispensaciones: out },
            ] as never,
          })
          .where(eq(sustitucion.id, sust.id));
      }
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'dispensar',
        entidad: 'receta_linea',
        entidadId: lineaDb.id,
        despues: {
          dispensaciones: out,
          cn: cnPermitido,
          ...(cnPermitido !== lineaDb.cnPrescrito ? { cnPrescrito: lineaDb.cnPrescrito } : {}),
          decision: r.decision,
          forzado: forzados,
          lotes: s.envases.map((e) => e.lote),
          ...(s.fraccion ? { fraccion: { ...s.fraccion, partes: [...partes.values()] } } : {}),
          // Envases del tamaño entregado que el cliente no quiso.
          ...(cierraResto ? { cerrarResto: true, restantes: restantes - ahoraEnvases } : {}),
        },
        ip: c.ip,
        userAgent: c.userAgent,
      });
      return out;
    });

    const apartar = !!sust || forzados.length > 0 || cambioFormato || cambioConcentracion;
    const ordenes = (s.pendientes?.lineas ?? []).filter((o) => o !== s.lineaOrden);
    const pendientes = ordenes.length
      ? await this.d.db
          .select()
          .from(recetaLinea)
          .where(
            and(
              eq(recetaLinea.recetaId, s.recetaId),
              inArray(recetaLinea.orden, ordenes),
              notInArray(recetaLinea.estado, NO_DISPENSABLES),
            ),
          )
      : [];
    return {
      dispensaciones: ids,
      recordatorioTpv: s.envases.map((e) => ({
        cn: cnPermitido,
        lote: e.lote,
        unidades: e.unidades,
        sku: partes.get(e)?.sku ?? null,
        formato: partes.get(e)?.formato ?? null,
        texto: `Cobrar en el TPV seleccionando el lote ${e.lote}`,
      })),
      avisos: [...new Set(avisos)],
      forzado: forzados,
      apartarReceta: apartar
        ? {
            // El garante no usa la app: revisa y firma sobre el papel y el reporte semanal.
            motivo: sust
              ? 'Separar la receta para la firma del garante en la anotación del dorso; después registra la firma en Pendientes'
              : forzados.length
                ? 'Receta con defecto forzado: sepárala para la revisión del garante (figura en el reporte semanal)'
                : 'Cambio de formato: separa la receta para la revisión del garante (figura en el reporte semanal)',
            etiqueta: sust
              ? textoAnotacionDorso({
                  nombre: pres.nombre,
                  cn: cnPermitido,
                  lote: s.envases.map((e) => e.lote).join(', '),
                  fecha: fechaEs(hoyDe(this.d)),
                })
              : null,
          }
        : null,
      notaAdministracion: nota,
      resguardo: pendientes.length
        ? textoResguardo({
            numeroReceta: conf.numero,
            fecha: fechaEs(hoyDe(this.d)),
            telefonoFarmacia: this.d.telefonoFarmacia,
            pendientes: pendientes.map((l) => ({
              nombre: l.textoMedicamento ?? l.textoPrincipioActivo ?? 'Medicamento',
              unidades: l.cantidadEnvases ?? 1,
            })),
          })
        : null,
    };
  }

  private async guardarPropietario(tx: DbOrTx, p: PropietarioDatos, c: ContextoPeticion): Promise<string> {
    const [row] = await tx
      .insert(propietario)
      .values({
        nombreEnc: this.d.cipher.encrypt(p.nombre),
        movilEnc: this.d.cipher.encrypt(p.movil),
        dniEnc: this.d.cipher.encrypt(p.dni),
        direccionEnc: this.d.cipher.encrypt(p.direccion),
        dniHash: this.d.cipher.blindIndex(p.dni),
        createdBy: c.usuario.id,
      })
      .returning({ id: propietario.id });
    await marcarOpuestos(tx, this.d.cipher, [
      { id: row!.id, nombre: p.nombre, telefono: p.movil, dni: p.dni },
    ]);
    return row!.id;
  }

  /** Venta sin receta presencial y pedidos online (SPEC §4.7). */
  async dispensarSinReceta(s: SolicitudSinReceta, c: ContextoPeticion) {
    if (s.modo === 'retrospectivo') {
      if (this.d.config.RETROSPECTIVE_DISPENSATION_MODE !== 'enabled') {
        throw new DomainError('MODO_RETROSPECTIVO_DESHABILITADO');
      }
      if (!s.fechaOriginal) {
        throw new DomainError('VALIDACION', 'Indica la fecha original en modo retrospectivo');
      }
      // Sin receta no hay emisión: solo que no sea posterior a hoy (specs/017, FR-012).
      if (!fechaOriginalValida(s.fechaOriginal, null, hoyDe(this.d)))
        throw new DomainError('FECHA_ORIGINAL_INVALIDA');
    }
    if (!s.envases.length) throw new DomainError('VALIDACION', 'Indica al menos un envase');
    if (s.envases.some((e) => e.varianteFraccion))
      throw new DomainError('VALIDACION', 'Solo se fracciona con receta');
    const pres = await this.recetas.med.presentacion(s.cn);
    const med = pres ? await this.recetas.med.info(pres.nregistro) : null;
    if (!pres || !med)
      throw new DomainError('MEDICAMENTO_NO_EN_SISTEMA', 'CN no encontrado en la caché de CIMAVet');
    const incs = validarVentaSinReceta(s.canal, med, politica(this.d));
    const duros = codigos(incs, 'BLOQUEANTE_DURO');
    if (duros.length)
      throw new DomainError('DISPENSACION_BLOQUEADA', 'Medicamento no dispensable sin receta', {
        codigos: duros,
      });
    if (s.canal === 'online') validarPropietario(s.canal, s.propietario);
    else validarContactoVoluntario(s.propietario);
    // Modo formación (specs/017): la venta ya ocurrió; no se consulta el almacén de hoy ni hay lote recomendado.
    const formacion = s.modo === 'retrospectivo';
    const stock = formacion ? null : await this.d.stock.lotes(s.cn, med);
    const recomendado =
      stock?.estado === 'OK'
        ? (proponerLotes({ lotes: stock.lotes, unidades: 1, hoy: hoyDe(this.d), duracionDias: null })
            .recomendado?.lote ?? null)
        : null;
    const productoIncs: Incidencia[] = [];
    if (med.estado === 'suspendido' || med.estado === 'revocado' || pres.estado !== 'autorizado') {
      productoIncs.push(
        incidencia(
          med.estado === 'revocado' ? 'MEDICAMENTO_REVOCADO' : 'MEDICAMENTO_SUSPENDIDO',
          politica(this.d),
          { params: { medicamento: med.nombre } },
        ),
      );
    }
    const total = s.envases.reduce((a, e) => a + e.unidades, 0);
    const escaneo = await this.validarEnvases({
      cn: s.cn,
      envases: s.envases,
      loteRecomendado: () => recomendado,
      motivo: s.motivoLoteDistinto,
      yaDispensadas: 0,
      max: total,
      psicotropo: med.psicotropo,
      // Caducidad del envase en la fecha de la venta (modo formación).
      ...(formacion && s.fechaOriginal ? { hoy: s.fechaOriginal } : {}),
    });
    const retro = await this.retrospectivoDe(s, s.cn, escaneo);
    if (!retro) this.comprobarLotesDeVentas(s.envases, []);
    const forzados = this.comprobarBloqueos(productoIncs, escaneo, s.forzado);
    const forma = await this.recetas.med.nombreMaestra(MAESTRA.FORMAS, med.formaId);
    // Sin especie indicada, las de destino autorizadas del medicamento (§4.8).
    const especies = await this.recetas.med.especies();
    if (s.especieId !== null && !especies.seOfrece(s.especieId))
      throw new DomainError('VALIDACION', 'La especie no está en la lista de CIMAVet');
    const especieIds = s.especieId === null ? med.especieIds : [s.especieId];
    const especie = especieIds
      .map(especies.nombre)
      .filter((x) => x !== null)
      .join(', ');
    const ahora = ahoraDe(this.d);
    const ids = await this.d.db.transaction(async (tx) => {
      const propietarioId =
        s.propietario && Object.values(s.propietario).some(Boolean)
          ? await this.guardarPropietario(tx, s.propietario, c)
          : null;
      const out: string[] = [];
      for (const e of s.envases) {
        const [row] = await tx
          .insert(dispensacion)
          .values({
            canal: s.canal,
            conReceta: false,
            cn: s.cn,
            nregistro: med.nregistro,
            nombreFarmaco: pres.nombre,
            principioActivoTxt: this.recetas.med.textoPrincipiosActivos(med),
            formaTxt: forma,
            especieTxt: especie,
            especieIds: especieIds.length ? especieIds : null,
            lote: e.lote,
            caducidad: e.caducidad,
            unidades: e.unidades,
            unidadesTexto: textoUnidadesDispensadas(pres, { envases: e.unidades }),
            gtin: e.gtin,
            serial: e.serie,
            metodoCaptura: e.metodoCaptura,
            loteFefoRecomendado: recomendado,
            motivoLoteDistinto: recomendado && e.lote !== recomendado ? s.motivoLoteDistinto : null,
            forzado: forzados.length > 0,
            defectosForzados: forzados,
            motivoForzado: forzados.length ? (s.forzado?.motivo.trim() ?? null) : null,
            avisos: escaneo.filter((i) => i.severidad === 'AVISO').map((i) => i.code) as never,
            propietarioId,
            referenciaPedido: s.referenciaPedido,
            reglaVersion: this.d.rules.bundle.version,
            empleado: c.usuario.id,
            fechaVenta: ahora,
            modo: s.modo ?? 'en_vivo',
            fechaOriginal: s.modo === 'retrospectivo' && s.fechaOriginal ? s.fechaOriginal : null,
          })
          .returning({ id: dispensacion.id });
        out.push(row!.id);
        if (retro && s.fechaOriginal) {
          const ventas = retro(e);
          const forzadoRetro = forzados.includes('SIN_MOVIMIENTO_STOCK_RETROSPECTIVO');
          await tx.insert(evidenciaStockRetrospectiva).values({
            dispensacionId: row!.id,
            cn: s.cn,
            variantId: ventas.variantId,
            fechaOriginal: s.fechaOriginal,
            movimientosConsultados: ventas.movimientos as never,
            unidadesRequeridas: ventas.unidadesRequeridas,
            unidadesEncontradas: ventas.unidadesEncontradas,
            resultado: ventas.estado,
            forzado: forzadoRetro,
            motivoForzado: forzadoRetro ? (s.forzado?.motivo.trim() ?? null) : null,
          });
        }
      }
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'dispensar_sin_receta',
        entidad: 'dispensacion',
        entidadId: out[0] ?? null,
        despues: { canal: s.canal, cn: s.cn, dispensaciones: out, forzado: forzados },
        ip: c.ip,
        userAgent: c.userAgent,
      });
      return out;
    });
    return {
      dispensaciones: ids,
      recordatorioTpv: s.envases.map((e) => ({
        cn: s.cn,
        lote: e.lote,
        unidades: e.unidades,
        texto: `Cobrar en el TPV seleccionando el lote ${e.lote}`,
      })),
      avisos: escaneo.filter((i) => i.severidad === 'AVISO').map((i) => i.code),
      forzado: forzados,
    };
  }

  /**
   * Borra el contacto voluntario de una venta sin receta en la tienda, si el cliente lo pide (specs/036). La fila de
   * `propietario` se vacía y se conserva: la venta la referencia y no se puede modificar.
   */
  async borrarContacto(id: string, c: ContextoPeticion): Promise<void> {
    await this.d.db.transaction(async (tx) => {
      const [v] = await tx
        .select({ d: dispensacion, p: propietario })
        .from(dispensacion)
        .leftJoin(propietario, eq(propietario.id, dispensacion.propietarioId))
        .where(and(eq(dispensacion.id, id), isNull(dispensacion.anulaDispensacionId)));
      if (!v) throw new DomainError('NO_ENCONTRADO');
      if (v.d.conReceta || v.d.canal === 'online')
        throw new DomainError(
          'VALIDACION',
          'El registro exige los datos de esta salida: no se pueden borrar',
        );
      const { p } = v;
      if (!p || !(p.nombreEnc ?? p.movilEnc ?? p.direccionEnc ?? p.dniEnc))
        throw new DomainError('NO_ENCONTRADO', 'Esta venta no tiene contacto');
      await tx
        .update(propietario)
        .set({ nombreEnc: null, movilEnc: null, direccionEnc: null, dniEnc: null, dniHash: null })
        .where(eq(propietario.id, p.id));
      await tx.delete(oposicionDato).where(eq(oposicionDato.datoId, p.id));
      const ventas = await tx
        .select({ id: dispensacion.id })
        .from(dispensacion)
        .where(and(eq(dispensacion.propietarioId, p.id), isNull(dispensacion.anulaDispensacionId)));
      await apuntarAcceso(tx, this.d, c, {
        accion: ACCION_BORRAR_CONTACTO,
        entidad: 'dispensacion',
        entidadId: id,
        despues: { cn: v.d.cn, dispensaciones: ventas.map((x) => x.id) },
      });
    });
  }

  /** Anulación (garante): contramovimiento, nunca UPDATE (SPEC §0.2). */
  async anular(id: string, motivo: string, c: ContextoPeticion) {
    if (motivo.trim().length < 10) throw new DomainError('VALIDACION', 'Indica el motivo de la anulación');
    const [o] = await this.d.db.select().from(dispensacion).where(eq(dispensacion.id, id));
    if (!o || o.anulaDispensacionId) throw new DomainError('NO_ENCONTRADO');
    if (o.recetaId) await this.recetas.exigirAccesoManual(o.recetaId, c.usuario);
    const ahora = ahoraDe(this.d);
    try {
      return await this.d.db.transaction(async (tx) => {
        if (o.recetaId)
          await tx.select({ id: receta.id }).from(receta).where(eq(receta.id, o.recetaId)).for('update');
        const { id: _id, createdAt: _c, ...copia } = o;
        void _id;
        void _c;
        const [a] = await tx
          .insert(dispensacion)
          .values({
            ...copia,
            anulaDispensacionId: o.id,
            motivoAnulacion: motivo.trim(),
            empleado: c.usuario.id,
            fechaVenta: ahora,
          })
          .returning({ id: dispensacion.id });
        if (o.recetaLineaId) {
          // Lo vigente nunca supera lo prescrito: tras anular, la línea queda pendiente o a medio entregar.
          const quedan = await entregadoEnLinea(tx, o.recetaLineaId);
          await tx
            .update(recetaLinea)
            .set({ estado: quedan.envases + quedan.forma ? 'PENDIENTE_ENTREGA' : 'PENDIENTE' })
            .where(eq(recetaLinea.id, o.recetaLineaId));
        }
        if (o.recetaId)
          await tx
            .update(receta)
            .set({ estado: await estadoRecetaSegunLineas(tx, o.recetaId) })
            .where(eq(receta.id, o.recetaId));
        await appendAudit(tx, {
          actor: c.usuario.id,
          accion: 'anular_dispensacion',
          entidad: 'dispensacion',
          entidadId: o.id,
          despues: { anulacion: a!.id, motivo: motivo.trim() },
          ip: c.ip,
          userAgent: c.userAgent,
        });
        return { anulacionId: a!.id };
      });
    } catch (e) {
      if (/unique|duplicate/i.test(String((e as { cause?: Error }).cause?.message ?? (e as Error).message)))
        throw new DomainError('ANULACION_DUPLICADA');
      throw e;
    }
  }

  /** Consulta movimientos de stock históricos para una dispensación retrospectiva (D-14). */
  async consultarMovimientosRetrospectivos(
    body: ConsultaStockRetrospectivoBody,
    _c: ContextoPeticion,
  ): Promise<ConsultaStockRetrospectivoResponse> {
    if (this.d.config.RETROSPECTIVE_DISPENSATION_MODE !== 'enabled') {
      throw new DomainError('MODO_RETROSPECTIVO_DESHABILITADO');
    }
    const r = await this.revisarRetrospectivo(body);
    return {
      estado: r.estado,
      cn: body.cn,
      fechaOriginal: body.fechaOriginal,
      unidadesEncontradas: r.unidadesEncontradas,
      unidadesRequeridas: body.unidadesRequeridas,
      movimientos: r.movimientos,
      lotes: r.lotes,
      propuesto: r.propuesto,
      unidadesSinLote: r.unidadesSinLote,
      motivoSinLotes: r.motivoSinLotes,
    };
  }

  /**
   * Ventas del día original en Siweb360 frente a las unidades a dispensar (D-14). Lo usan la consulta y el
   * guardado: la evidencia y el bloqueo salen siempre de esta comprobación, nunca de lo que diga el cliente.
   */
  private async revisarRetrospectivo(body: ConsultaStockRetrospectivoBody, deUnaCaja = false) {
    const fracciones =
      body.variantId !== undefined || deUnaCaja
        ? await this.d.db
            .select({ variantId: siwebVarianteFormato.variantId })
            .from(siwebVarianteFormato)
            .where(and(eq(siwebVarianteFormato.cn, body.cn), eq(siwebVarianteFormato.tipo, 'fraccion')))
            .orderBy(siwebVarianteFormato.variantId)
        : [];
    if (body.variantId !== undefined && !fracciones.some((f) => f.variantId === body.variantId))
      throw new DomainError('VALIDACION', 'El producto no es una fracción de este medicamento');
    // Un código nacional puede tener varios artículos en el TPV: cuentan las ventas de todos.
    const cajas = await this.d.db
      .select({ variantId: siwebVariantMap.variantId })
      .from(siwebVariantMap)
      .where(eq(siwebVariantMap.cn, body.cn))
      .orderBy(siwebVariantMap.variantId);
    const mapas =
      body.variantId !== undefined
        ? fracciones.filter((f) => f.variantId === body.variantId)
        : [...cajas, ...fracciones];

    let ventas: StockMovement[] = [];
    const client = this.d.siweb?.client;
    if (client) {
      try {
        const porArticulo = await Promise.all(
          mapas.map((m) =>
            client.movements({
              variant_id: m.variantId,
              date_from: body.fechaOriginal,
              date_to: body.fechaOriginal,
              reason: 'sale_shipment',
            }),
          ),
        );
        ventas = porArticulo.flat();
      } catch {
        // Sin respuesta no se sabe si hubo venta: no se presenta como «sin movimientos».
        throw new DomainError('SIWEB_NO_DISPONIBLE');
      }
    }

    const movimientosRaw = ventas.map((m) => ({
      id: m.id,
      variant_id: m.variant_id,
      quantity: m.quantity,
      reason: m.reason,
      reference_number: m.reference_number ?? m.reference_id,
      batch_number: m.batch_number ?? null,
      expiry_date: m.expiry_date ?? null,
    }));
    const simple = ventas.map((m) => ({
      id: m.id,
      variantId: m.variant_id,
      quantity: m.quantity,
      reason: m.reason,
      date: body.fechaOriginal,
      lote: m.batch_number,
      caducidad: m.expiry_date,
      // Solo el número de documento: `reference_id` es interno y no le sirve a la persona para reconocer la venta.
      documento: m.reference_number,
    }));

    const resEvaluacion = evaluarMovimientosRetrospectivos({
      cn: body.cn,
      fechaOriginal: body.fechaOriginal,
      hoy: hoyDe(this.d),
      maxAgeDays: this.d.config.RETROSPECTIVE_MAX_AGE_DAYS,
      unidadesRequeridas: body.unidadesRequeridas,
      movimientos: simple,
      pol: politica(this.d),
    });

    const vendidos = lotesVendidos(simple);
    let motivoSinLotes: MotivoSinLotes | null = null;
    if (!vendidos.lotes.length) {
      if (!client) motivoSinLotes = 'CONSULTA_NO_DISPONIBLE';
      else if (!mapas.length) motivoSinLotes = 'PRODUCTO_SIN_RELACION';
      else motivoSinLotes = vendidos.unidadesSinLote ? 'VENTAS_SIN_LOTE' : 'SIN_VENTAS';
    }
    // La evidencia guarda un artículo: el de la venta si la hubo. Cada movimiento lleva además el suyo.
    const variantId = ventas[0]?.variant_id ?? mapas[0]?.variantId ?? null;
    return { ...resEvaluacion, ...vendidos, motivoSinLotes, variantId, movimientos: movimientosRaw };
  }
}
