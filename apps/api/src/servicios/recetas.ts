import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  appendAudit,
  auditEvent,
  maskDni,
  dispensacion,
  dispensacionVigente,
  importacion,
  salidaImportada,
  plataformaRecetaElectronica,
  receta,
  recetaImagen,
  recetaLinea,
  reglaVersion,
  sustitucion,
  usuario,
  MAESTRA,
  type DbOrTx,
} from '@mmx/db';
import {
  calcularValidez,
  decidirLinea,
  estadoRecetaSegunLineas as estadoSegunLineas,
  esAntimicrobiano,
  evaluarReceta,
  excluidoValidezAmpliada,
  fechaReferenciaValidez,
  recetaCaducada,
  textoPlazo,
  prescripcionVirtual,
  resumenReceta,
  validarEleccionSoloPA,
  comoAvisosAltaManual,
  validarForzado,
  ofreceFraccion,
  type ForzadoAceptado,
  type Incidencia,
  type ResultadoDecision,
  type SolicitudForzado,
  type StockPorCn,
  conservarTapado,
  ocultarConocidos,
  ocultarDnis,
  taparDnis,
  resolverDni,
  type CatalogoEspecies,
} from '@mmx/domain';
import { borradorDesdeExtraccion } from '@mmx/extraction';
import { identificarMedicamentos } from './identificacion';
import type { Decision, ExtractionResult, RecetaDetalle } from '@mmx/shared';
import type { z } from 'zod';
import {
  DomainError,
  PeticionSobreescribirSustitucion,
  type PeticionAltaManual,
  RecetaConfirmada,
  type EstadoLinea,
  type EstadoReceta,
  enParalelo,
  lineasRecetadas,
  lineasSinRespuesta,
  type RecetaConfirmadaInput,
} from '@mmx/shared';
import { ahoraDe, hoyDe, politica, type AppDeps } from '../deps';
import { entregadoPorLinea as entregadoPorCn } from './entregado';
import { marcarOpuestos, sha256 } from '@mmx/reports';
import { SIN_NOMBRE, type Usuario } from '../plugins/auth';
import { LIMITE_VERIFICACION_MS, MedicamentosService } from './medicamentos';
import { cancelarPedidos, entregadoPorLinea, exigirDispensable, hayEntregas } from './pedidos';
import { procedimientoVigente } from './sustituciones';
import { ContactosApp } from './contactos';

/**
 * Alta manual de recetas (specs/011): solo con `MANUAL_PRESCRIPTION_ENTRY=enabled` y para la veterinaria
 * responsable. Se comprueba en la API en cada operación, no solo en la interfaz.
 */
export function exigirAltaManual(d: AppDeps, u: Usuario) {
  if (d.config.MANUAL_PRESCRIPTION_ENTRY !== 'enabled') throw new DomainError('ALTA_MANUAL_DESHABILITADA');
  if (!u.roles.includes('veterinaria_responsable'))
    throw new DomainError(
      'PROHIBIDO',
      'Las recetas de alta manual solo las gestiona la veterinaria responsable',
    );
}

/**
 * Fecha original de una entrega pasada (alta manual o modo formación, specs/011 y specs/017): ni posterior a hoy ni
 * anterior a la emisión de la receta. Sin esta comprobación, una fecha anterior a la emisión haría pasar por válida una
 * receta caducada (bloqueo duro).
 */
export function fechaOriginalValida(fecha: string | null, fechaEmision: string | null, hoy: string): boolean {
  return fecha !== null && fecha <= hoy && (fechaEmision === null || fecha >= fechaEmision);
}

/** Recupera los textos que vuelven tapados y sin tocar. Las líneas se emparejan por su `orden`: se pueden quitar. */
function recuperarTapados<T>(v: T, guardado: unknown): T {
  if (typeof v === 'string') return conservarTapado(v, typeof guardado === 'string' ? guardado : null) as T;
  if (Array.isArray(v)) {
    const previos = (guardado ?? []) as { orden?: number }[];
    return v.map((x) =>
      recuperarTapados(
        x,
        previos.find((p) => p.orden === x.orden),
      ),
    ) as T;
  }
  if (v !== null && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [
        k,
        recuperarTapados(x, (guardado as Record<string, unknown> | null | undefined)?.[k]),
      ]),
    ) as T;
  return v;
}

/** La ficha ya dispensada se envía enmascarada: lo que vuelve tapado y sin tocar conserva lo guardado. */
function conservarDni(
  entrada: RecetaConfirmada,
  anterior: RecetaConfirmada | null,
  primeraDispensacionAt: Date | null,
): RecetaConfirmada {
  if (!primeraDispensacionAt) return entrada;
  const guardado = anterior?.titular.dni ?? null;
  const dni = resolverDni(entrada.titular.dni, guardado, maskDni(guardado));
  return recuperarTapados({ ...entrada, titular: { ...entrada.titular, dni } }, anterior);
}

/** Aplica `limpiar` a todos los textos. */
export function sinDnis<T>(v: T, limpiar: (texto: string) => string): T {
  if (typeof v === 'string') return limpiar(v) as T;
  if (Array.isArray(v)) return v.map((x) => sinDnis(x, limpiar)) as T;
  if (v !== null && typeof v === 'object' && !(v instanceof Date))
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sinDnis(x, limpiar)])) as T;
  return v;
}

/**
 * Ficha que se enseña en pantalla: tras dispensar, el DNI va enmascarado para todos (specs/023), también si quedó
 * escrito en otro campo, salvo con el registro pendiente: aún hay que compararlo con la receta (specs/038). En lo
 * leído por OCR se tapa además cualquier número que pueda ser un DNI sin letra.
 * `RecetasService.obtener` sigue dando el dato real porque la dispensación lo necesita.
 */
export function enmascararFicha({ ficha, dnisLeidos }: Awaited<ReturnType<RecetasService['obtener']>>) {
  const pendiente = ficha.confirmacion?.registroDiferido && !ficha.registroCompletadoAt;
  if (!ficha.primeraDispensacionAt || pendiente) return ficha;
  const dni = ficha.confirmacion?.titular.dni ?? null;
  const conocidos = [...dnisLeidos, dni];
  const deOcr = (t: string) => ocultarDnis(t, conocidos);
  const f = sinDnis(ficha, (t) => ocultarConocidos(t, conocidos));
  return {
    ...f,
    confirmacion: f.confirmacion && {
      ...f.confirmacion,
      titular: { ...f.confirmacion.titular, dni: maskDni(dni) },
    },
    extraido: sinDnis(ficha.extraido, deOcr),
    extraccion: sinDnis(ficha.extraccion, deOcr),
  };
}

export interface ContextoPeticion {
  usuario: Usuario;
  ip: string | null;
  userAgent: string | null;
}

const audit = (
  tx: DbOrTx,
  c: ContextoPeticion,
  accion: string,
  entidad: string,
  entidadId: string,
  antes?: unknown,
  despues?: unknown,
) =>
  appendAudit(tx, {
    actor: c.usuario.id,
    accion,
    entidad,
    entidadId,
    antes,
    despues,
    ip: c.ip,
    userAgent: c.userAgent,
  });

/** Estado de la receta según sus líneas, con la receta ya bloqueada. */
export async function estadoRecetaSegunLineas(tx: DbOrTx, recetaId: string): Promise<EstadoReceta> {
  const lineas = await tx
    .select({ estado: recetaLinea.estado })
    .from(recetaLinea)
    .where(eq(recetaLinea.recetaId, recetaId));
  return estadoSegunLineas(
    lineas.map((l) => l.estado as EstadoLinea),
    await hayEntregas(tx, recetaId),
  );
}

/** Estado de una línea que vuelve a contar, recuperada o con la marca deshecha (specs/032). */
const estadoAlVolver = async (tx: DbOrTx, recetaId: string): Promise<EstadoLinea> =>
  (await hayEntregas(tx, recetaId)) ? 'PENDIENTE_ENTREGA' : 'PENDIENTE';

/** Una no querida no decide nada de la receta, salvo que no quede otra (specs/032). */
function sinNoQueridas(lineas: LineaEvaluada[]): LineaEvaluada[] {
  const queridas = lineas.filter((l) => l.estado !== 'NO_QUERIDA');
  return queridas.length ? queridas : lineas;
}

/** Aplana un objeto para comparar valor extraído y corregido campo a campo. */
function aplanar(o: unknown, prefijo = ''): Record<string, unknown> {
  if (o === null || typeof o !== 'object') return { [prefijo]: o };
  if (Array.isArray(o)) return Object.assign({}, ...o.map((v, i) => aplanar(v, `${prefijo}[${i}]`)));
  return Object.assign({}, ...Object.entries(o).map(([k, v]) => aplanar(v, prefijo ? `${prefijo}.${k}` : k)));
}

export interface LineaEvaluada {
  orden: number;
  /** Id de la línea guardada (para preguntar al asistente sobre ella); null si la línea aún no se ha guardado. */
  lineaId: string | null;
  /** Estado guardado de la línea: una ya entregada no se vuelve a entregar ni a pedir (specs/024). */
  estado: EstadoLinea | null;
  /** Quién marcó que el propietario no la quiere, y cuándo (specs/032). */
  noQuerida: { por: string; porNombre: string; at: string } | null;
  resultado: ResultadoDecision;
  incidencias: Incidencia[];
  forzado: ForzadoAceptado | null;
  opcionesSoloPA: Awaited<ReturnType<MedicamentosService['opcionesSoloPA']>> | null;
}

export interface EvaluacionReceta {
  recetaId: string;
  resumen: Decision | null;
  validez: { efectiva: string; caso: string; maximoLegal: string } | null;
  incidenciasReceta: Incidencia[];
  lineas: LineaEvaluada[];
  reglaVersion: string;
  evaluadaAt: string;
}

/**
 * Con texto y sin código, propone la especie que corresponde al texto y si es productora de alimentos. Nunca quita una
 * marca de producción ya puesta.
 */
function conEspeciePropuesta<T extends Pick<RecetaConfirmadaInput, 'especie' | 'especieProduccion'>>(
  r: T,
  especies: CatalogoEspecies,
): T {
  if (!r.especie?.texto || (r.especie.especieId ?? null) !== null) return r;
  const especieId = especies.resolver(r.especie.texto);
  if (especieId === null) return r;
  return {
    ...r,
    especie: { ...r.especie, especieId },
    especieProduccion: r.especieProduccion || especies.produccion(especieId) === true,
  };
}

export class RecetasService {
  readonly med: MedicamentosService;
  private readonly contactos: ContactosApp;
  constructor(private readonly d: AppDeps) {
    this.med = new MedicamentosService(d);
    this.contactos = new ContactosApp(d);
  }

  // ── Alta y extracción ────────────────────────────────────────────────────────

  async crear(
    paginas: { bytes: Uint8Array; mime: string; phash: string | null }[],
    c: ContextoPeticion,
    hints: { fixture?: string } = {},
  ) {
    if (!paginas.length) throw new DomainError('VALIDACION', 'Sube al menos una página');
    const hashTotal = sha256(Buffer.concat(paginas.map((p) => Buffer.from(p.bytes))));
    const [r] = await this.d.db
      .insert(receta)
      .values({
        tipo: 'papel',
        estado: 'BORRADOR',
        sha256: hashTotal,
        phash: paginas[0]?.phash ?? null,
        creadaPor: c.usuario.id,
      })
      .returning();
    const id = r!.id;
    for (let i = 0; i < paginas.length; i++) {
      const p = paginas[i]!;
      const ext = p.mime === 'application/pdf' ? 'pdf' : p.mime === 'image/jpeg' ? 'jpg' : 'png';
      const path = `${id}/pagina-${i + 1}.${ext}`;
      await this.d.blob.put('recetas', path, p.bytes, p.mime);
      await this.d.db
        .insert(recetaImagen)
        .values({ recetaId: id, pagina: i + 1, blobPath: path, mime: p.mime, sha256: sha256(p.bytes) });
    }
    let aviso: string | null = null;
    try {
      const ext = await this.d.extractor.extract({
        pages: paginas.map((p) => p.bytes),
        mime: paginas[0]!.mime,
        hints,
      });
      const b = borradorDesdeExtraccion(ext, this.d.config.EXTRACTION_CONFIDENCE_THRESHOLD);
      const especies = await this.med.especies();
      const leida = conEspeciePropuesta(b.receta, especies);
      // Medicamento: por código nacional si lo trae la receta; si no, por nombre o en el texto (propuesta).
      const especieId = leida.especie?.especieId ?? null;
      const especieIds = especieId === null ? null : especies.equivalentes(especieId);
      const ident = await identificarMedicamentos(leida, ext.ocrTexto, (q) =>
        this.d.cimavet.buscar(q, { limite: 5, especieIds }),
      );
      const completa = await this.completarDesdeCimavet(ident.receta);
      const dudosos = [...new Set([...b.dudosos, ...ident.dudosos, ...completa.dudosos])];
      await this.guardarBorrador(id, completa.receta, { extraccion: ext, dudosos }, c, 'EXTRAIDA');
    } catch (e) {
      aviso = e instanceof DomainError ? e.code : 'EXTRACCION_FALLIDA';
      // Motivo técnico para diagnosticar (sin datos personales: mensajes del servicio, p. ej. tiempo agotado).
      console.warn(
        JSON.stringify({
          msg: 'extraccion_fallida',
          receta: id,
          aviso,
          error: taparDnis((e as Error).message).slice(0, 200),
        }),
      );
      await this.d.db.transaction((tx) =>
        audit(tx, c, 'receta_extraccion_fallida', 'receta', id, null, { aviso }),
      );
    }
    await this.d.db.transaction((tx) =>
      audit(tx, c, 'receta_crear', 'receta', id, null, { paginas: paginas.length, sha256: hashTotal }),
    );
    return { id, aviso };
  }

  /**
   * Alta manual sin imagen (specs/011): crea la receta en borrador, sin extracción. Los datos se rellenan en la
   * revisión, con medicamento y especie elegidos de CIMAVet.
   */
  async crearManual(p: PeticionAltaManual, c: ContextoPeticion) {
    exigirAltaManual(this.d, c.usuario);
    const electronica = p.tipo === 'electronica';
    return this.d.db.transaction(async (tx) => {
      const [r] = await tx
        .insert(receta)
        .values({
          tipo: p.tipo,
          origen: 'manual',
          // Hora inyectada (no la de la base de datos): es la "fecha de alta" que ven el registro y el reporte.
          createdAt: ahoraDe(this.d),
          motivoAlta: p.motivo,
          custodiaPapel: electronica ? null : p.custodiaPapel,
          plataformaId: electronica ? p.plataformaId : null,
          idPlataforma: electronica ? p.idPlataforma : null,
          estado: 'BORRADOR',
          creadaPor: c.usuario.id,
        })
        .returning({ id: receta.id });
      const id = r!.id;
      await audit(tx, c, 'receta_alta_manual', 'receta', id, null, {
        tipo: p.tipo,
        motivoAlta: p.motivo,
        custodiaPapel: electronica ? null : p.custodiaPapel,
        idPlataforma: electronica ? p.idPlataforma : null,
      });
      return { id };
    });
  }

  /**
   * Adjunta después la imagen de una receta de alta manual (FR-024): se guarda sin lanzar la extracción y la
   * receta sigue siendo de origen manual.
   */
  async adjuntarImagen(id: string, paginas: { bytes: Uint8Array; mime: string }[], c: ContextoPeticion) {
    if (!paginas.length) throw new DomainError('VALIDACION', 'Sube al menos una página');
    const [r] = await this.d.db.select({ origen: receta.origen }).from(receta).where(eq(receta.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    if (r.origen !== 'manual')
      throw new DomainError('CONFLICTO', 'Solo se adjunta imagen a recetas de alta manual');
    exigirAltaManual(this.d, c.usuario);
    const existentes = await this.d.db
      .select({ pagina: recetaImagen.pagina })
      .from(recetaImagen)
      .where(eq(recetaImagen.recetaId, id));
    let pagina = Math.max(0, ...existentes.map((x) => x.pagina));
    const nuevas: number[] = [];
    for (const p of paginas) {
      pagina += 1;
      const ext = p.mime === 'application/pdf' ? 'pdf' : p.mime === 'image/jpeg' ? 'jpg' : 'png';
      const path = `${id}/pagina-${pagina}.${ext}`;
      await this.d.blob.put('recetas', path, p.bytes, p.mime);
      const hash = sha256(p.bytes);
      await this.d.db.transaction(async (tx) => {
        await tx
          .insert(recetaImagen)
          .values({ recetaId: id, pagina, blobPath: path, mime: p.mime, sha256: hash });
        await audit(tx, c, 'receta_imagen_adjunta', 'receta', id, null, { pagina, sha256: hash });
      });
      nuevas.push(pagina);
    }
    return { paginas: nuevas };
  }

  /**
   * Receta manual: medicamento, presentación y especie salen de CIMAVet, no del texto escrito. Forma, principios
   * activos y concentración se sustituyen siempre por los de CIMAVet; el tipo y la plataforma son los del alta.
   * Los borradores (guardado automático) pueden ir incompletos; al confirmar ("comprobado"), todo es obligatorio.
   */
  private async datosManuales(
    r: { tipo: string; plataformaId: string | null; idPlataforma: string | null },
    input: RecetaConfirmada,
  ): Promise<RecetaConfirmada> {
    const estricto = input.comprobadoConOriginal;
    const especieId = input.especie.especieId;
    if (estricto && especieId === null) throw new DomainError('ESPECIE_NO_SELECCIONADA');
    // Fecha de entrega: entre la emisión y hoy (la validez se calcula en esa fecha).
    const f = input.fechaOriginal;
    if (estricto && !fechaOriginalValida(f, input.fechaEmision, hoyDe(this.d)))
      throw new DomainError('FECHA_ORIGINAL_INVALIDA');
    const lineas = [];
    for (const l of input.lineas) {
      const f = l.cn ? await this.med.resumen(l.cn, especieId) : null;
      if (!f) {
        if (estricto)
          throw new DomainError(
            'MEDICAMENTO_NO_SELECCIONADO',
            `Línea ${l.orden}: elige el medicamento de CIMAVet`,
          );
        lineas.push({
          ...l,
          cn: null,
          nregistro: null,
          formaTexto: null,
          principioActivoTexto: null,
          concentracionTexto: null,
        });
        continue;
      }
      lineas.push({
        ...l,
        nregistro: f.nregistro,
        medicamentoTexto: f.medicamento,
        formaTexto: f.forma,
        principioActivoTexto: f.principiosActivos,
        concentracionTexto: f.concentracion,
      });
    }
    return RecetaConfirmada.parse({
      ...input,
      tipo: r.tipo,
      plataformaId: r.plataformaId,
      idPlataforma: r.idPlataforma,
      lineas,
      registroDiferido: false,
      modo: 'retrospectivo',
    });
  }

  /**
   * Entrega pasada (specs/017): alta manual, o modo formación con `RETROSPECTIVE_DISPENSATION_MODE=enabled`. La
   * entrega ya ocurrió y el TPV ya descontó el stock: no cuenta el almacén de hoy y la receta se valora en la fecha
   * original. `retrospectivo` es el modo que indica la petición; si no lo indica (pantallas de revisión y resultado),
   * cuenta el de la confirmación. La dispensación siempre lo indica: confirmada en formación y dispensada en vivo, se
   * valora hoy.
   */
  private entregaPasada(
    origen: string | null,
    modo: string | null | undefined,
    retrospectivo?: boolean,
  ): boolean {
    if (origen === 'manual') return true;
    return (
      (retrospectivo ?? modo === 'retrospectivo') &&
      this.d.config.RETROSPECTIVE_DISPENSATION_MODE === 'enabled'
    );
  }

  /**
   * Modo formación: la fecha original indicada debe estar entre la emisión y hoy (specs/017, FR-012). Sin fecha no se
   * comprueba: la validez se calcula entonces con la fecha de hoy, así que no se esquiva ningún bloqueo.
   */
  private exigirFechaOriginal(fecha: string | null, fechaEmision: string | null) {
    if (fecha !== null && !fechaOriginalValida(fecha, fechaEmision, hoyDe(this.d)))
      throw new DomainError('FECHA_ORIGINAL_INVALIDA');
  }

  /**
   * Validez de la receta con los datos del formulario (aviso inmediato en la revisión, SPEC §4.1.3). Las
   * mismas reglas del dominio que la evaluación; la fecha de referencia es la de la 1.ª dispensación si la hay.
   */
  async validez(id: string, borrador: RecetaConfirmadaInput) {
    const [r] = await this.d.db
      .select({ primera: receta.primeraDispensacionAt, origen: receta.origen })
      .from(receta)
      .where(eq(receta.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    const conf = RecetaConfirmada.parse(borrador);
    if (!conf.fechaEmision) return null;
    if (r.origen !== 'manual' && this.entregaPasada(r.origen, conf.modo))
      this.exigirFechaOriginal(conf.fechaOriginal, conf.fechaEmision);
    const reglas = this.d.rules.bundle;
    const lineas = [];
    for (const l of lineasRecetadas(conf.lineas)) {
      const m = l.nregistro ? await this.med.info(l.nregistro) : null;
      lineas.push({
        orden: l.orden,
        resuelta: m !== null,
        antimicrobiano: conf.antimicrobianos || (m ? esAntimicrobiano(m, reglas.recetaCampos) : false),
        estupefaciente: m?.estupefaciente ?? false,
        psicotropo: m?.psicotropo ?? false,
        excluidaAmpliada: m ? excluidoValidezAmpliada(m, reglas.recetaCampos) : true,
      });
    }
    const v = calcularValidez({
      fechaEmision: conf.fechaEmision,
      plazoDeclarado: conf.plazoValidezDeclarado,
      tipoTratamiento: conf.tipoTratamiento,
      especieProduccion: conf.especieProduccion,
      cronicoPlanSanitario: conf.cronicoPlanSanitario,
      rules: reglas.validez,
      lineas,
    });
    // Entrega pasada (alta manual o modo formación): la validez se calcula en la fecha de la entrega.
    const primera = r.primera
      ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(r.primera)
      : this.entregaPasada(r.origen, conf.modo)
        ? conf.fechaOriginal
        : null;
    const referencia = fechaReferenciaValidez(primera, hoyDe(this.d));
    return {
      validaHasta: v.efectiva,
      caso: v.caso,
      plazoMaximo: textoPlazo(v.plazoMaximo),
      caducada: recetaCaducada(v.efectiva, referencia),
      fechaReferencia: referencia,
    };
  }

  /**
   * Con el medicamento identificado, forma farmacéutica, principios activos y concentración salen de CIMAVet
   * (no de lo leído). Si no está autorizado para la especie de la receta, es uso en cascada: se propone
   * prescripción excepcional (la persona lo confirma).
   */
  private async completarDesdeCimavet(
    receta: RecetaConfirmadaInput,
  ): Promise<{ receta: RecetaConfirmadaInput; dudosos: string[] }> {
    const especieId = receta.especie?.especieId ?? null;
    const dudosos: string[] = [];
    let cascada = false;
    const lineas = [];
    for (const l of receta.lineas ?? []) {
      const f = l.cn ? await this.med.resumen(l.cn, especieId) : null;
      if (!f) {
        lineas.push(l);
        continue;
      }
      if (f.autorizadoEspecie === false) cascada = true;
      lineas.push({
        ...l,
        nregistro: l.nregistro ?? f.nregistro,
        formaTexto: f.forma ?? l.formaTexto ?? null,
        principioActivoTexto: f.principiosActivos ?? l.principioActivoTexto ?? null,
        concentracionTexto: f.concentracion ?? l.concentracionTexto ?? null,
      });
    }
    const excepcional = cascada && !receta.clasePrescripcion;
    if (excepcional) dudosos.push('receta.clasePrescripcion');
    return {
      receta: { ...receta, lineas, ...(excepcional ? { clasePrescripcion: 'excepcional' as const } : {}) },
      dudosos,
    };
  }

  private async guardarBorrador(
    id: string,
    borrador: RecetaConfirmadaInput,
    extra: { extraccion: ExtractionResult; dudosos: string[] },
    c: ContextoPeticion,
    estado: EstadoReceta,
  ) {
    const conf = RecetaConfirmada.parse(borrador);
    await this.d.db.transaction(async (tx) => {
      await tx
        .update(receta)
        .set({
          // La extracción (incluido el texto OCR) contiene datos personales: se guarda cifrada.
          extraccion: {
            cifrado: this.d.cipher.encrypt(JSON.stringify({ ...extra, borrador: conf })),
          } as never,
          confirmacion: this.cifrarConfirmacion(conf) as never,
          estado,
        })
        .where(eq(receta.id, id));
      await marcarOpuestos(tx, this.d.cipher, [{ id, ...conf.titular }]);
    });
    await this.sincronizarLineas(this.d.db, id, conf, c);
  }

  /** Datos del titular cifrados dentro del borrador (SPEC §9.2). */
  private cifrarConfirmacion(conf: RecetaConfirmada) {
    const titular = Object.fromEntries(
      Object.entries(conf.titular).map(([k, v]) => [k, this.d.cipher.encrypt(v)]),
    );
    return { ...conf, titular, _cifrado: true };
  }

  private descifrarConfirmacion(raw: unknown): RecetaConfirmada | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as RecetaConfirmada & { _cifrado?: boolean };
    const titular = r._cifrado
      ? Object.fromEntries(
          Object.entries(r.titular ?? {}).map(([k, v]) => [k, this.d.cipher.decrypt(v as string | null)]),
        )
      : r.titular;
    const { _cifrado, ...resto } = r as RecetaConfirmada & { _cifrado?: boolean };
    void _cifrado;
    return RecetaConfirmada.parse({ ...resto, titular });
  }

  extraccion(
    raw: unknown,
  ): { extraccion: ExtractionResult; dudosos: string[]; borrador: RecetaConfirmada } | null {
    const c = (raw as { cifrado?: string } | null)?.cifrado;
    if (!c) return null;
    return JSON.parse(this.d.cipher.decrypt(c) as string);
  }

  private async sincronizarLineas(tx: DbOrTx, recetaId: string, conf: RecetaConfirmada, c: ContextoPeticion) {
    const existentes = await tx
      .select()
      .from(recetaLinea)
      .where(eq(recetaLinea.recetaId, recetaId))
      .for('update');
    // Un borrador guarda las respuestas, pero no cambia el estado de las líneas ni sus pedidos (specs/032).
    const definitivo = conf.comprobadoConOriginal;
    const fuera = existentes.filter((e) => {
      const l = conf.lineas.find((x) => x.orden === e.orden);
      return l ? l.enReceta === false : definitivo;
    });
    const entregado = await entregadoPorLinea(
      tx,
      fuera.map((e) => e.id),
    );
    const ya = fuera.find((e) => entregado.has(e.id));
    if (ya) throw new DomainError('MEDICAMENTO_YA_ENTREGADO', undefined, { linea: ya.orden });
    for (const l of conf.lineas) {
      const valores = {
        textoMedicamento: l.medicamentoTexto,
        textoPrincipioActivo: l.principioActivoTexto,
        formaTexto: l.formaTexto,
        concentracionTexto: l.concentracionTexto,
        cantidadEnvases: l.cantidadEnvases,
        formatoTexto: l.formatoTexto,
        unidadesMax: l.cantidadEnvases,
        unidadesFormaPrescritas: l.unidadesForma,
        posologia: l.posologia as never,
        duracionDias: l.posologia?.duracionDias ?? null,
        tiempoEsperaTexto: l.tiempoEsperaTexto,
        nregistro: l.nregistro,
        cnPrescrito: l.cn,
      };
      const ex = existentes.find((e) => e.orden === l.orden);
      if (ex) {
        if (ex.estado === 'DISPENSADA') continue; // una línea dispensada no se modifica
        // Otro medicamento: lo pedido ya no sirve y la espera empieza de cero (specs/024).
        const otro = ex.cnPrescrito !== valores.cnPrescrito;
        if (otro) await cancelarPedidos(tx, ex.id, c);
        await tx
          .update(recetaLinea)
          .set({
            ...valores,
            ...(otro ? { esperaDesde: null, esperaDescartadaAt: null } : {}),
            ...(definitivo && ex.estado === 'NO_EN_RECETA'
              ? { estado: await estadoAlVolver(tx, recetaId) }
              : {}),
          })
          .where(eq(recetaLinea.id, ex.id));
      } else {
        const estado: EstadoLinea = definitivo && l.enReceta === false ? 'NO_EN_RECETA' : 'PENDIENTE';
        await tx.insert(recetaLinea).values({ recetaId, orden: l.orden, ...valores, estado });
      }
    }
    // La fila se conserva: sus datos vuelven si se recupera y su traza no se pierde.
    for (const e of definitivo ? fuera : []) {
      await cancelarPedidos(tx, e.id, c);
      await tx.update(recetaLinea).set({ estado: 'NO_EN_RECETA' }).where(eq(recetaLinea.id, e.id));
    }
  }

  /**
   * Especie de CIMAVet de la receta (specs/037). Al confirmar tiene que ser una de las que se ofrecen, salvo que la
   * receta ya se confirmara con ella, y constar si es productora de alimentos. Un borrador se guarda como está.
   */
  private async completarEspecie(entrada: RecetaConfirmada, anterior: RecetaConfirmada | null) {
    const especies = await this.med.especies();
    const input = conEspeciePropuesta(entrada, especies);
    const elegida = input.especie.especieId;
    if (elegida === null) return input;
    const especieId = especies.canonica(elegida);
    if (input.comprobadoConOriginal) {
      const conservada = anterior?.comprobadoConOriginal && anterior.especie.especieId === elegida;
      if (!conservada && !especies.seOfrece(especieId)) throw new DomainError('ESPECIE_NO_SELECCIONADA');
      if (especies.produccion(especieId) === null && !input.especieProduccionRespondida)
        throw new DomainError('ESPECIE_PRODUCCION_SIN_RESPONDER');
    }
    return { ...input, especie: { ...input.especie, especieId } };
  }

  /** Si la receta es de alta manual, exige el permiso de alta manual. Devuelve si es manual. */
  async exigirAccesoManual(id: string, u: Usuario): Promise<boolean> {
    const [r] = await this.d.db.select({ origen: receta.origen }).from(receta).where(eq(receta.id, id));
    if (r?.origen !== 'manual') return false;
    exigirAltaManual(this.d, u);
    return true;
  }

  async obtener(id: string) {
    const [r] = await this.d.db.select().from(receta).where(eq(receta.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    const imagenes = await this.d.db
      .select()
      .from(recetaImagen)
      .where(eq(recetaImagen.recetaId, id))
      .orderBy(asc(recetaImagen.pagina));
    const lineas = await this.d.db
      .select({
        id: recetaLinea.id,
        orden: recetaLinea.orden,
        nregistro: recetaLinea.nregistro,
        cnPrescrito: recetaLinea.cnPrescrito,
        cantidadEnvases: recetaLinea.cantidadEnvases,
        decision: recetaLinea.decision,
        estado: recetaLinea.estado,
      })
      .from(recetaLinea)
      .where(eq(recetaLinea.recetaId, id))
      .orderBy(asc(recetaLinea.orden));
    const entregado = await entregadoPorLinea(
      this.d.db,
      lineas.map((l) => l.id),
    );
    const correcciones = (r.correcciones ?? []) as Omit<
      z.input<typeof RecetaDetalle>['correcciones'][number],
      'porNombre'
    >[];
    const nombres = new Map(
      (
        await this.d.db
          .select()
          .from(usuario)
          .where(inArray(usuario.entraOid, [...new Set(correcciones.map((x) => x.por))]))
      ).map((x) => [x.entraOid, x.nombre]),
    );
    const ext = this.extraccion(r.extraccion);
    const confirmacion = this.descifrarConfirmacion(r.confirmacion);
    // Un borrador anterior a specs/037 puede tener el texto de la especie y no su código: se propone sin guardarlo.
    const especies = await this.med.especies();
    const propuesta = (x: RecetaConfirmada | null) =>
      x && !x.comprobadoConOriginal ? conEspeciePropuesta(x, especies) : x;
    const ficha = {
      id: r.id,
      estado: r.estado,
      tipo: r.tipo,
      origen: r.origen,
      motivoAlta: r.motivoAlta,
      custodiaPapel: r.custodiaPapel,
      creadaPor: r.creadaPor,
      createdAt: r.createdAt,
      primeraDispensacionAt: r.primeraDispensacionAt,
      registroCompletadoAt: r.registroCompletadoAt,
      validezEfectiva: r.validezEfectiva,
      reglaVersion: r.reglaVersion,
      imagenes: imagenes.map((i) => ({
        pagina: i.pagina,
        mime: i.mime,
        url: `/api/recetas/${id}/imagenes/${i.pagina}`,
      })),
      // Lo demás de la extracción repite los datos del propietario y ya está en `confirmacion`.
      extraccion: ext && { ocrTexto: ext.extraccion.ocrTexto, modelo: ext.extraccion.modelo },
      // Solo lo que enseña la revisión: la especie leída (specs/037) y cuántas líneas se detectaron (specs/032).
      extraido: ext && {
        especie: { texto: ext.borrador.especie.texto },
        lineas: ext.borrador.lineas.map((l) => ({ orden: l.orden })),
      },
      dudosos: ext?.dudosos ?? [],
      confirmacion: propuesta(confirmacion),
      correcciones: correcciones.map((x) => ({ ...x, porNombre: nombres.get(x.por) ?? x.por })),
      evaluacion: r.evaluacion as EvaluacionReceta | null,
      lineas: lineas.map((l) => ({ ...l, entregada: entregado.has(l.id) })),
    };
    // Aparte, porque no se envían: hacen falta para tapar el DNI en el texto leído (`enmascararFicha`).
    const dnisLeidos = [
      String(ext?.extraccion.receta.titularDni?.valor ?? ''),
      ext?.borrador.titular.dni ?? null,
    ];
    return { ficha, dnisLeidos };
  }

  async imagen(id: string, pagina: number) {
    const [img] = await this.d.db
      .select()
      .from(recetaImagen)
      .where(and(eq(recetaImagen.recetaId, id), eq(recetaImagen.pagina, pagina)));
    if (!img) throw new DomainError('NO_ENCONTRADO');
    const b = await this.d.blob.get('recetas', img.blobPath);
    if (!b) throw new DomainError('NO_ENCONTRADO');
    return b;
  }

  /**
   * Guarda los datos confirmados por la persona (borrador en servidor). Registra la traza valor
   * extraído → corregido, quién y cuándo (corrección manual ≠ forzado, SPEC §4.1.6 punto 2).
   */
  async confirmar(id: string, entrada: RecetaConfirmada, c: ContextoPeticion) {
    const [r] = await this.d.db.select().from(receta).where(eq(receta.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    if (r.estado === 'DISPENSADA') throw new DomainError('CONFLICTO', 'La receta ya está dispensada');
    const anterior = this.descifrarConfirmacion(r.confirmacion);
    const recibida = conservarDni(entrada, anterior, r.primeraDispensacionAt);
    let input = await this.completarEspecie(
      r.origen === 'manual' ? await this.datosManuales(r, recibida) : recibida,
      anterior,
    );
    // Ya se ha entregado algo, aunque se anulara: un borrador no da por hecho el registro que quedó para después, y un
    // registro cerrado no se reabre, porque volvería a enseñar el DNI (specs/038).
    if (r.primeraDispensacionAt)
      input = {
        ...input,
        registroDiferido:
          !!anterior?.registroDiferido && (!input.comprobadoConOriginal || input.registroDiferido),
      };
    const extraido = this.extraccion(r.extraccion)?.borrador ?? null;
    if (input.comprobadoConOriginal) {
      // En el alta manual no se detecta nada: no hay nada que preguntar.
      const detectadas = r.origen === 'manual' ? [] : (extraido?.lineas ?? []);
      const sinRespuesta = lineasSinRespuesta(detectadas, input.lineas);
      if (sinRespuesta.length)
        throw new DomainError('MEDICAMENTOS_SIN_CONFIRMAR', undefined, { lineas: sinRespuesta });
      if (input.lineas.length && !lineasRecetadas(input.lineas).length)
        throw new DomainError('RECETA_SIN_MEDICAMENTOS');
    }
    await this.recordarNombre(c.usuario);
    const { correcciones, avisos } = await this.d.db.transaction(async (tx) => {
      // Otra persona puede haber entregado o guardado algo desde la primera lectura.
      const [actual] = await tx
        .select({
          estado: receta.estado,
          confirmacion: receta.confirmacion,
          correcciones: receta.correcciones,
        })
        .from(receta)
        .where(eq(receta.id, id))
        .for('update');
      if (actual!.estado === 'DISPENSADA') throw new DomainError('CONFLICTO', 'La receta ya está dispensada');
      const base = aplanar(this.descifrarConfirmacion(actual!.confirmacion) ?? extraido ?? {});
      const nuevo = aplanar(input);
      const ext = extraido ? aplanar(extraido) : {};
      const at = ahoraDe(this.d).toISOString();
      const cambios = Object.keys(nuevo)
        .filter((k) => JSON.stringify(nuevo[k]) !== JSON.stringify(base[k]))
        .map((campo) => ({
          campo,
          // Datos del titular: no se guardan en claro en la traza.
          extraido: campo.startsWith('titular.') ? '(dato personal)' : (ext[campo] ?? null),
          corregido: campo.startsWith('titular.') ? '(dato personal)' : nuevo[campo],
          por: c.usuario.id,
          at,
        }));
      const empezada = actual!.estado === 'DISPENSADA_PARCIAL';
      // Dispensación ágil: aún son los datos leídos por la IA; la persona los comprueba al completar el registro.
      const comprobada = input.comprobadoConOriginal && !input.registroDiferido;
      const ficha = await this.registrarContactos(tx, id, input, c, comprobada);
      await marcarOpuestos(tx, this.d.cipher, [{ id, ...input.titular }]);
      await tx
        .update(receta)
        .set({
          confirmacion: this.cifrarConfirmacion(input) as never,
          correcciones: [...((actual!.correcciones as unknown[]) ?? []), ...cambios] as never,
          tipo: input.tipo,
          plataformaId: input.plataformaId,
          idPlataforma: input.idPlataforma,
          numero: input.numero,
          fechaEmision: input.fechaEmision,
          tipoDispensacion: input.tipoDispensacion,
          clasePrescripcion: input.clasePrescripcion,
          tipoTratamiento: input.tipoTratamiento,
          veterinarioId: ficha.veterinarioId,
          numColegiado: input.veterinario.numColegiado,
          especieId: input.especie.especieId,
          especieProduccion: input.especieProduccion,
          animalIdentificacion: input.animalIdentificacion,
          numAnimales: input.numAnimales,
          rega: input.rega,
          indicacion: input.indicacion,
          firmaConfirmada: input.firmaConfirmada,
          talonarioColegial: input.talonarioColegial,
          plazoValidezDeclarado: input.plazoValidezDeclarado as never,
          ...(empezada ? {} : { estado: input.comprobadoConOriginal ? 'CONFIRMADA' : 'EXTRAIDA' }),
        })
        .where(eq(receta.id, id));
      await this.sincronizarLineas(tx, id, input, c);
      if (empezada && input.comprobadoConOriginal)
        await tx
          .update(receta)
          .set({ estado: await estadoRecetaSegunLineas(tx, id) })
          .where(eq(receta.id, id));
      await audit(tx, c, 'receta_confirmar', 'receta', id, null, { cambios: cambios.map((x) => x.campo) });
      return { correcciones: cambios.length, avisos: ficha.avisos };
    });
    this.contactos.lanzar();
    return { correcciones, avisos };
  }

  /**
   * Veterinario y clínica de la receta (specs/027). No se tocan con el borrador ni en modo formación; las altas manuales
   * sí cuentan. La receta se bloquea antes que las fichas: dos confirmaciones a la vez no se cruzan.
   */
  private async registrarContactos(
    tx: DbOrTx,
    id: string,
    conf: RecetaConfirmada,
    c: ContextoPeticion,
    comprobada: boolean,
  ) {
    const [r] = await tx
      .select({ id: receta.id, veterinarioId: receta.veterinarioId, origen: receta.origen })
      .from(receta)
      .where(eq(receta.id, id))
      .for('update');
    if (!r) throw new DomainError('NO_ENCONTRADO');
    const formacion = r.origen !== 'manual' && this.entregaPasada(r.origen, conf.modo);
    if (!comprobada || formacion) return { veterinarioId: r.veterinarioId, avisos: [] };
    return this.contactos.registrarDeReceta(tx, r, conf, c);
  }

  /**
   * Dispensación ágil: datos para el registro transcritos después de dispensar. Solo cambian los datos de
   * registro (titular, veterinario salvo el nº de colegiado, indicación, identificación del animal y textos y
   * posología de las líneas); lo comprobado antes de dispensar no se toca. Queda auditado.
   */
  async completarRegistro(id: string, entrada: RecetaConfirmada, c: ContextoPeticion) {
    const [r] = await this.d.db.select().from(receta).where(eq(receta.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    const anterior = this.descifrarConfirmacion(r.confirmacion);
    if (!anterior) throw new DomainError('CONFLICTO', 'La receta aún no se ha revisado');
    const input = conservarDni(entrada, anterior, r.primeraDispensacionAt);
    const lineas = anterior.lineas.map((l) => {
      const n = input.lineas.find((x) => x.orden === l.orden);
      return n
        ? {
            ...l,
            principioActivoTexto: n.principioActivoTexto,
            formaTexto: n.formaTexto,
            concentracionTexto: n.concentracionTexto,
            formatoTexto: n.formatoTexto,
            posologia: n.posologia,
            tiempoEsperaTexto: n.tiempoEsperaTexto,
          }
        : l;
    });
    const nuevo: RecetaConfirmada = {
      ...anterior,
      titular: input.titular,
      veterinario: { ...input.veterinario, numColegiado: anterior.veterinario.numColegiado },
      indicacion: input.indicacion,
      animalIdentificacion: input.animalIdentificacion,
      numAnimales: input.numAnimales,
      lineas,
    };
    const antes = aplanar(anterior);
    const despues = aplanar(nuevo);
    const cambios = Object.keys(despues).filter(
      (k) => JSON.stringify(despues[k]) !== JSON.stringify(antes[k]),
    );
    const avisos = await this.d.db.transaction(async (tx) => {
      const ficha = await this.registrarContactos(tx, id, nuevo, c, true);
      await marcarOpuestos(tx, this.d.cipher, [{ id, ...nuevo.titular }]);
      await tx
        .update(receta)
        .set({
          confirmacion: this.cifrarConfirmacion(nuevo) as never,
          veterinarioId: ficha.veterinarioId,
          indicacion: nuevo.indicacion,
          animalIdentificacion: nuevo.animalIdentificacion,
          numAnimales: nuevo.numAnimales,
          registroCompletadoAt: ahoraDe(this.d),
        })
        .where(eq(receta.id, id));
      // Sin datos personales en la traza: solo los nombres de los campos.
      await audit(tx, c, 'receta_completar_registro', 'receta', id, null, { cambios });
      return ficha.avisos;
    });
    this.contactos.lanzar();
    return { cambios: cambios.length, avisos };
  }

  // ── Evaluación ───────────────────────────────────────────────────────────────

  /**
   * Ejecuta reglas + resolución + stock → decisión por línea (SPEC §4.1–4.3). El forzado se valida
   * aquí (API), nunca solo en la UI.
   */
  /**
   * Comprobación documental de la receta confirmada (campos obligatorios, validez, duplicados, plataforma):
   * reglas puras del dominio, sin stock ni decisiones. La usa la evaluación completa y la revisión para avisar
   * antes de «Ver qué dispensar».
   */
  /**
   * `fechaReferencia`: en recetas de alta manual, fecha en que se entregó (validez en esa fecha, no hoy) mientras
   * no conste ninguna dispensación; después manda la primera dispensación guardada (specs/011).
   */
  private async evaluacionDocumental(
    id: string,
    fechaReferencia: string | null = null,
    retrospectivo?: boolean,
    // Un solo límite para todos los medicamentos de la receta.
    limite = AbortSignal.timeout(LIMITE_VERIFICACION_MS),
  ) {
    const [r] = await this.d.db.select().from(receta).where(eq(receta.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    const guardada = this.descifrarConfirmacion(r.confirmacion);
    if (!guardada) throw new DomainError('VALIDACION', 'La receta no tiene datos confirmados');
    // Lo que se ha quitado de la receta no cuenta para nada (specs/032).
    const conf = { ...guardada, lineas: lineasRecetadas(guardada.lineas) };
    const pasada = this.entregaPasada(r.origen, conf.modo, retrospectivo);
    if (pasada && r.origen !== 'manual')
      this.exigirFechaOriginal(fechaReferencia ?? conf.fechaOriginal, conf.fechaEmision);
    const pol = politica(this.d);
    const especies = await this.med.especies();
    const elegida = conf.especie.especieId ?? especies.resolver(conf.especie.texto);
    const especieId = elegida === null ? null : especies.canonica(elegida);
    const receta2 = { ...conf, especie: { ...conf.especie, especieId } };

    const presentaciones = await Promise.all(
      conf.lineas.map((l) => (l.cn ? this.med.presentacion(l.cn) : null)),
    );
    const nregs = conf.lineas.map((l, i) => presentaciones[i]?.nregistro ?? l.nregistro ?? null);
    // Todos los medicamentos a la vez: de uno en uno no caben en el límite.
    const fechas = await Promise.all(
      [...new Set(nregs)].map((nreg) => (nreg ? this.med.verificar(nreg, limite) : null)),
    );
    let cacheDesde: Date | null = null;
    for (const desde of fechas) if (desde && (!cacheDesde || desde < cacheDesde)) cacheDesde = desde;
    const lineas = [];
    for (const [i, l] of conf.lineas.entries()) {
      const nreg = nregs[i];
      const medicamento = nreg ? await this.med.info(nreg) : null;
      lineas.push({ orden: l.orden, medicamento, presentacion: presentaciones[i] ?? null });
    }

    const yaDispensadaApp =
      conf.tipo === 'papel' && conf.numero && conf.veterinario.numColegiado
        ? (
            await this.d.db
              .select({ id: dispensacion.id })
              .from(dispensacion)
              .innerJoin(receta, eq(receta.id, dispensacion.recetaId))
              .where(
                and(
                  eq(receta.numero, conf.numero),
                  eq(receta.numColegiado, conf.veterinario.numColegiado),
                  eq(receta.tipo, 'papel'),
                  ne(receta.id, id),
                  dispensacionVigente,
                ),
              )
              .limit(1)
          ).length > 0
        : false;
    // Alta manual: la receta puede estar ya en las salidas importadas de los registros anteriores (Excel).
    const yaImportada =
      r.origen === 'manual' && conf.numero && conf.veterinario.numColegiado
        ? (
            await this.d.db
              .select({ id: salidaImportada.id })
              .from(salidaImportada)
              .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
              .where(
                and(
                  eq(salidaImportada.numeroReceta, conf.numero),
                  eq(salidaImportada.numColegiado, conf.veterinario.numColegiado),
                  isNull(importacion.anuladaAt),
                ),
              )
              .limit(1)
          ).length > 0
        : false;
    const yaDispensada = yaDispensadaApp || yaImportada;
    const [similar] = r.phash
      ? await this.d.db
          .select({ id: receta.id })
          .from(receta)
          .where(and(eq(receta.phash, r.phash), ne(receta.id, id)))
          .limit(1)
      : [];
    let plataforma: { nombre: string; reconocidaMapa: boolean | null } | 'desconocida' | null = null;
    if (conf.tipo === 'electronica') {
      const [p] = conf.plataformaId
        ? await this.d.db
            .select()
            .from(plataformaRecetaElectronica)
            .where(eq(plataformaRecetaElectronica.id, conf.plataformaId))
        : [];
      plataforma = p ? { nombre: p.nombre, reconocidaMapa: p.reconocidaMapa } : 'desconocida';
    }
    // Entrega pasada (alta manual o modo formación): la validez se calcula en la fecha de la entrega.
    const primera = r.primeraDispensacionAt
      ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(r.primeraDispensacionAt)
      : pasada
        ? (fechaReferencia ?? conf.fechaOriginal)
        : null;
    const ev0 = evaluarReceta({
      receta: receta2,
      lineas,
      yaDispensada,
      recetaSimilarId: similar?.id ?? null,
      plataforma,
      cimavetCacheDesde: cacheDesde ? cacheDesde.toISOString().slice(0, 10) : null,
      primeraDispensacion: primera,
      clock: this.d.clock,
      politica: pol,
      rules: this.d.rules.bundle,
    });
    // Alta manual: se registra lo que ya pasó; los defectos son avisos para revisar, no bloqueos.
    const ev =
      r.origen === 'manual'
        ? {
            ...ev0,
            incidencias: comoAvisosAltaManual(ev0.incidencias),
            porLinea: Object.fromEntries(
              Object.entries(ev0.porLinea).map(([k, v]) => [k, comoAvisosAltaManual(v)]),
            ),
          }
        : ev0;
    return { r, conf, pol, especieId, receta2, lineas, ev };
  }

  /** Incidencias que impiden dispensar y que se corrigen en la revisión (para avisar antes de seguir). */
  async comprobar(id: string) {
    const { ev } = await this.evaluacionDocumental(id);
    const noQueridas = (
      await this.d.db
        .select({ orden: recetaLinea.orden })
        .from(recetaLinea)
        .where(and(eq(recetaLinea.recetaId, id), eq(recetaLinea.estado, 'NO_QUERIDA')))
    ).map((l) => l.orden);
    return {
      incidencias: ev.incidencias.filter(
        (i) => i.severidad !== 'AVISO' && !(i.ambito === 'linea' && noQueridas.includes(i.linea!)),
      ),
    };
  }

  async evaluar(
    id: string,
    c: ContextoPeticion,
    forzados: Record<number, SolicitudForzado> = {},
    persistir = true,
    fechaReferencia: string | null = null,
    retrospectivo?: boolean,
    limite?: AbortSignal,
    /** Líneas en las que no se propone la fracción (specs/031): el propietario no la quiere. */
    sinFraccion: readonly number[] | 'todas' = [],
  ): Promise<EvaluacionReceta> {
    const { r, conf, pol, especieId, receta2, lineas, ev } = await this.evaluacionDocumental(
      id,
      fechaReferencia,
      retrospectivo,
      limite,
    );
    const pasada = this.entregaPasada(r.origen, conf.modo, retrospectivo);

    const resultado: LineaEvaluada[] = [];
    const guardadas = new Map(
      (
        await this.d.db
          .select({ id: recetaLinea.id, orden: recetaLinea.orden, estado: recetaLinea.estado })
          .from(recetaLinea)
          .where(eq(recetaLinea.recetaId, id))
      ).map((x) => [x.orden, x]),
    );
    const entregado = await entregadoPorCn(
      this.d.db,
      this.d.cimavet,
      [...guardadas.values()].map((x) => x.id),
    );
    for (const l of conf.lineas) {
      const ctxL = lineas.find((x) => x.orden === l.orden)!;
      const incs = ev.porLinea[l.orden] ?? [];
      let forzado: ForzadoAceptado | null = null;
      const sol = forzados[l.orden];
      if (sol) {
        forzado = validarForzado(incs, sol);
        if (forzado.codigos.includes('PRESCRIPCION_SOLO_PA') && ctxL.medicamento)
          await this.validarSoloPA(l, ctxL.medicamento, receta2);
      }
      let res: ResultadoDecision;
      if (ctxL.medicamento && ctxL.presentacion) {
        const candidatos = await this.med.candidatos(ctxL.medicamento.nregistro, ctxL.presentacion.cn);
        // Entrega pasada (alta manual o modo formación): el TPV ya descontó el stock; el de hoy no cuenta.
        const stock = pasada
          ? {
              stock: {
                [ctxL.presentacion.cn]: [
                  {
                    lote: '(entregado)',
                    caducidad: null,
                    disponible: l.cantidadEnvases ?? 1,
                    creadoAt: null,
                    variantId: 0,
                  },
                ],
              },
              avisos: [],
            }
          : await this.leerStock(
              ctxL.presentacion.cn,
              ctxL.medicamento,
              candidatos.map((x) => x.presentacion.cn),
            );
        // Después de las cajas y no a la vez: las dos lecturas pueden separar las fracciones guardadas como caja.
        const fracciones =
          stock.stock === 'NO_DISPONIBLE' ? null : await this.d.stock.fracciones(ctxL.presentacion.cn);
        res = decidirLinea({
          linea: l.orden,
          incidencias: incs,
          forzado,
          prescrito: {
            medicamento: ctxL.medicamento,
            presentacion: ctxL.presentacion,
            envases: l.cantidadEnvases ?? 1,
            unidadesForma: l.unidadesForma,
          },
          entregado: entregado.get(guardadas.get(l.orden)?.id ?? '') ?? [],
          entregaPasada: pasada,
          candidatos,
          stock: stock.stock,
          fracciones,
          omitirFraccion: sinFraccion === 'todas' || sinFraccion.includes(l.orden),
          avisosStock: [...stock.avisos, ...(fracciones?.avisos ?? [])],
          ctx: {
            especieId,
            especieProduccion: conf.especieProduccion,
            clase: conf.clasePrescripcion,
            indicacion: conf.indicacion,
            viaPrescritaId: null,
            duracionDias: l.posologia?.duracionDias ?? null,
          },
          exclusiones: this.d.rules.bundle.exclusiones.exclusiones,
          politica: pol,
          equivalencia: this.d.rules.bundle.equivalencia,
          config: {
            // Alta manual: se registra el envase que se entregó, también con el cambio de formato desactivado.
            allowPackSizeChange: this.d.config.ALLOW_PACK_SIZE_CHANGE || r.origen === 'manual',
            modoSustitucion: this.d.config.SUBSTITUTION_APPROVAL_MODE,
          },
          hoy: hoyDe(this.d),
          reglaVersion: ev.reglaVersion,
        });
      } else {
        res = decidirLinea({
          linea: l.orden,
          incidencias: incs,
          forzado: null,
          prescrito: null,
          candidatos: [],
          stock: {},
          ctx: {
            especieId,
            especieProduccion: conf.especieProduccion,
            clase: conf.clasePrescripcion,
            indicacion: conf.indicacion,
            viaPrescritaId: null,
            duracionDias: null,
          },
          exclusiones: [],
          politica: pol,
          equivalencia: this.d.rules.bundle.equivalencia,
          config: { allowPackSizeChange: false, modoSustitucion: 'POST' },
          hoy: hoyDe(this.d),
          reglaVersion: ev.reglaVersion,
        });
      }
      const soloPA = incs.some((i) => i.code === 'PRESCRIPCION_SOLO_PA');
      resultado.push({
        orden: l.orden,
        lineaId: guardadas.get(l.orden)?.id ?? null,
        estado: guardadas.get(l.orden)?.estado ?? null,
        noQuerida: await this.quienNoLaQuiso(guardadas.get(l.orden)),
        resultado: res,
        incidencias: incs,
        forzado,
        opcionesSoloPA: soloPA ? await this.med.opcionesSoloPA(l.principioActivoTexto, especieId) : null,
      });
    }

    // El resumen habla de lo que falta por entregar; si no falta nada, de toda la receta.
    const queridas = sinNoQueridas(resultado);
    const porEntregar = queridas.filter((x) => x.estado !== 'DISPENSADA');
    const evaluacion: EvaluacionReceta = {
      recetaId: id,
      resumen: resumenReceta((porEntregar.length ? porEntregar : queridas).map((x) => x.resultado.decision)),
      validez: ev.validez
        ? { efectiva: ev.validez.efectiva, caso: ev.validez.caso, maximoLegal: ev.validez.maximoLegal }
        : null,
      incidenciasReceta: ev.incidencias.filter((i) => i.ambito === 'receta'),
      lineas: resultado,
      reglaVersion: ev.reglaVersion,
      evaluadaAt: ahoraDe(this.d).toISOString(),
    };
    if (persistir)
      await this.persistirEvaluacion(id, r.estado, evaluacion, c, sinFraccion === 'todas' ? [] : sinFraccion);
    return evaluacion;
  }

  private async validarSoloPA(
    l: RecetaConfirmada['lineas'][number],
    elegido: NonNullable<Awaited<ReturnType<MedicamentosService['info']>>>,
    rec: RecetaConfirmada,
  ) {
    const paIds = await this.med.idsPorTexto(MAESTRA.PRINCIPIOS_ACTIVOS, l.principioActivoTexto, 1);
    const formaIds = await this.med.idsPorTexto(MAESTRA.FORMAS, l.formaTexto, 1);
    const viaIds = await this.med.idsPorTexto(MAESTRA.VIAS, l.posologia?.via ?? null, 1);
    const conc = /(\d+(?:[.,]\d+)?)\s*([a-zµ%]+)(?:\s*\/\s*(\d+(?:[.,]\d+)?)?\s*([a-z]+))?/i.exec(
      l.concentracionTexto ?? '',
    );
    const virtual = prescripcionVirtual({
      pas: paIds.map((paId) => ({
        paId,
        nombre: l.principioActivoTexto ?? '',
        cantidad: conc?.[1] ?? null,
        unidad: conc?.[2] ?? null,
      })),
      porCantidad: conc?.[4] ? (conc[3] ?? '1') : '1',
      porUnidad: conc?.[4] ?? (l.formaTexto && /comprim|c[aá]psul/i.test(l.formaTexto) ? 'Comprimido' : null),
      formaId: formaIds[0] ?? null,
      viaId: viaIds[0] ?? null,
      especieId: rec.especie.especieId,
    });
    validarEleccionSoloPA(
      virtual,
      elegido,
      {
        especieId: rec.especie.especieId,
        especieProduccion: rec.especieProduccion,
        clase: rec.clasePrescripcion,
        indicacion: rec.indicacion,
        viaPrescritaId: viaIds[0] ?? null,
        duracionDias: null,
      },
      this.d.rules.bundle.equivalencia,
    );
  }

  /** Stock del prescrito y candidatos. El prescrito sin stock confirmable → NO_DISPONIBLE (PENDIENTE_STOCK). */
  async leerStock(
    cn: string,
    m: { nombre: string; labtitular: string | null },
    otros: string[],
  ): Promise<{ stock: StockPorCn; avisos: Incidencia[]; sinMapeo: boolean }> {
    const p = await this.d.stock.lotes(cn, m);
    if (p.estado !== 'OK')
      return { stock: 'NO_DISPONIBLE', avisos: p.avisos, sinMapeo: p.estado === 'SIN_MAPEO' };
    const stock: Record<string, typeof p.lotes> = { [cn]: p.lotes };
    const avisos = [...p.avisos];
    // Los equivalentes pueden ser decenas: se leen a la vez (máx. 4) para no tardar minutos.
    const leidos = await enParalelo(otros, 4, (o) => this.d.stock.lotes(o, null));
    otros.forEach((o, i) => {
      const s = leidos[i]!;
      stock[o] = s.estado === 'OK' ? s.lotes : [];
      avisos.push(...s.avisos);
    });
    return { stock, avisos, sinMapeo: false };
  }

  private async persistirEvaluacion(
    id: string,
    estadoActual: EstadoReceta,
    e: EvaluacionReceta,
    c: ContextoPeticion,
    sinFraccion: readonly number[],
  ) {
    await this.d.db.transaction(async (tx) => {
      const activas = await tx
        .select({ id: reglaVersion.id })
        .from(reglaVersion)
        .where(and(eq(reglaVersion.activa, true), eq(reglaVersion.nombreFichero, 'receta-campos.v1.yaml')));
      const todasNoConformes =
        e.lineas.length > 0 &&
        sinNoQueridas(e.lineas).every(
          (l) => l.resultado.decision === 'NO_CONFORME' && !l.resultado.evidencias.forzable,
        );
      await tx
        .update(receta)
        .set({
          evaluacion: e as never,
          validezEfectiva: e.validez?.efectiva ?? null,
          reglaVersion: e.reglaVersion,
          reglaVersionId: activas[0]?.id ?? null,
          estado: estadoActual.startsWith('DISPENSADA')
            ? estadoActual
            : todasNoConformes
              ? 'NO_CONFORME'
              : 'EVALUADA',
        })
        .where(eq(receta.id, id));
      for (const l of e.lineas) {
        await tx
          .update(recetaLinea)
          .set({
            decision: l.resultado.decision,
            motivos: l.resultado.motivos as never,
            evidencias: l.resultado.evidencias as never,
            // Se conserva aunque luego haya existencias: abrir la receta no la saca de la lista (specs/024).
            ...(l.resultado.decision === 'PEDIR'
              ? {
                  esperaDesde: sql`coalesce(${recetaLinea.esperaDesde}, ${ahoraDe(this.d).toISOString()}::timestamptz)`,
                }
              : {}),
          })
          .where(
            and(
              eq(recetaLinea.recetaId, id),
              eq(recetaLinea.orden, l.orden),
              ne(recetaLinea.estado, 'DISPENSADA'),
            ),
          );
      }
      await audit(tx, c, 'receta_evaluar', 'receta', id, null, {
        resumen: e.resumen,
        reglaVersion: e.reglaVersion,
        lineas: e.lineas.map((l) => ({
          orden: l.orden,
          decision: l.resultado.decision,
          motivos: l.resultado.motivos.map((m) => m.code),
          forzado: l.forzado?.codigos ?? null,
          ...(sinFraccion.includes(l.orden) && ofreceFraccion(l.resultado.evidencias)
            ? { fraccionRechazada: true }
            : {}),
        })),
      });
    });
  }

  /** Para mostrar quién lo hizo: el registro solo guarda el código de la cuenta (specs/032). */
  private async recordarNombre({ id: entraOid, nombre }: Usuario) {
    if (nombre === SIN_NOMBRE) return;
    await this.d.db
      .insert(usuario)
      .values({ entraOid, nombre })
      .onConflictDoUpdate({
        target: usuario.entraOid,
        set: { nombre },
        setWhere: ne(usuario.nombre, nombre),
      });
  }

  /** Último «El propietario no lo quiere» de una línea que sigue marcada. */
  private async quienNoLaQuiso(l: { id: string; estado: string } | undefined) {
    if (l?.estado !== 'NO_QUERIDA') return null;
    const [e] = await this.d.db
      .select({ por: auditEvent.actor, nombre: usuario.nombre, at: auditEvent.at })
      .from(auditEvent)
      .leftJoin(usuario, eq(usuario.entraOid, auditEvent.actor))
      .where(
        and(
          eq(auditEvent.entidad, 'receta_linea'),
          eq(auditEvent.entidadId, l.id),
          eq(auditEvent.accion, 'linea_no_querida'),
        ),
      )
      .orderBy(desc(auditEvent.seq))
      .limit(1);
    return e ? { por: e.por, porNombre: e.nombre ?? e.por, at: e.at.toISOString() } : null;
  }

  /**
   * El propietario no quiere un medicamento recetado, o lo que faltaba por entregar (specs/032). No se borra nada: la
   * línea deja de impedir que la receta se cierre y sus pedidos se cancelan. Repetir la petición no cambia nada.
   */
  async marcarNoQuerida(id: string, orden: number, noQuerida: boolean, c: ContextoPeticion) {
    await this.recordarNombre(c.usuario);
    return this.d.db.transaction(async (tx) => {
      const [r] = await tx.select().from(receta).where(eq(receta.id, id)).for('update');
      const [l] = await tx
        .select()
        .from(recetaLinea)
        .where(and(eq(recetaLinea.recetaId, id), eq(recetaLinea.orden, orden)))
        .for('update');
      if (!r || !l) throw new DomainError('NO_ENCONTRADO');
      if (l.estado === 'NO_EN_RECETA') throw new DomainError('MEDICAMENTO_NO_DISPENSABLE');
      if (l.estado === 'DISPENSADA') throw new DomainError('MEDICAMENTO_YA_ENTREGADO');
      if ((l.estado === 'NO_QUERIDA') === noQuerida)
        return { estadoLinea: l.estado, estadoReceta: r.estado, pedidosCancelados: 0 };
      if (r.estado === 'DISPENSADA')
        throw new DomainError('CONFLICTO', 'La receta ya está cerrada: no se puede cambiar');
      const empezada = r.estado === 'DISPENSADA_PARCIAL';
      if (!empezada && !this.descifrarConfirmacion(r.confirmacion)?.comprobadoConOriginal)
        throw new DomainError('CONFLICTO', 'Confirma primero los datos de la receta');

      const estadoLinea = noQuerida ? 'NO_QUERIDA' : await estadoAlVolver(tx, id);
      await tx.update(recetaLinea).set({ estado: estadoLinea }).where(eq(recetaLinea.id, l.id));
      const pedidosCancelados = noQuerida ? await cancelarPedidos(tx, l.id, c) : 0;
      const estadoReceta = empezada ? await estadoRecetaSegunLineas(tx, id) : r.estado;
      if (empezada) await tx.update(receta).set({ estado: estadoReceta }).where(eq(receta.id, id));
      await audit(
        tx,
        c,
        noQuerida ? 'linea_no_querida' : 'linea_no_querida_deshacer',
        'receta_linea',
        l.id,
        { estado: l.estado },
        { recetaId: id, orden, estado: estadoLinea, pedidosCancelados },
      );
      return { estadoLinea, estadoReceta, pedidosCancelados };
    });
  }

  /**
   * Sobreescribe la sustitución de una línea de receta registrando el motivo obligatorio (FR-017).
   * Valida que no exista un BLOQUEANTE_DURO, genera la fila en sustitucion con modo POST
   * y registra el evento inmutable de auditoría SUSTITUCION_SOBREESCRITA.
   */
  async sustituirManual(
    recetaId: string,
    lineaOrden: number,
    input: PeticionSobreescribirSustitucion,
    c: ContextoPeticion,
  ) {
    const peticion = PeticionSobreescribirSustitucion.parse(input);
    const [r] = await this.d.db.select().from(receta).where(eq(receta.id, recetaId));
    if (!r) throw new DomainError('NO_ENCONTRADO', 'Receta no encontrada');
    const [linea] = await this.d.db
      .select()
      .from(recetaLinea)
      .where(and(eq(recetaLinea.recetaId, recetaId), eq(recetaLinea.orden, lineaOrden)));
    if (!linea) throw new DomainError('NO_ENCONTRADO', 'Línea de receta no encontrada');
    exigirDispensable(linea);

    if (r.clasePrescripcion === 'excepcional') {
      throw new DomainError(
        'SUSTITUCION_BLOQUEO_DURO',
        'Las prescripciones excepcionales (en cascada) no admiten sustitución por el dispensador',
      );
    }

    const nregPrescrito = linea.nregistro;
    if (nregPrescrito) {
      const medPrescrito = await this.med.info(nregPrescrito);
      if (medPrescrito?.biologico || medPrescrito?.inmunologico) {
        throw new DomainError(
          'SUSTITUCION_BLOQUEO_DURO',
          'Los medicamentos biológicos o inmunológicos no son sustituibles por ley',
        );
      }
    }

    const presCandidato = await this.med.presentacion(peticion.cn);
    if (!presCandidato) throw new DomainError('NO_ENCONTRADO', 'Medicamento sustituto no encontrado');
    const nregCandidato = peticion.nregistro ?? presCandidato.nregistro;
    const medCandidato = nregCandidato ? await this.med.info(nregCandidato) : null;
    if (!medCandidato)
      throw new DomainError('NO_ENCONTRADO', 'Ficha del medicamento candidato no encontrada');

    if (medCandidato.biologico || medCandidato.inmunologico) {
      throw new DomainError(
        'SUSTITUCION_BLOQUEO_DURO',
        'El medicamento sustituto candidato es biológico o inmunológico y no admite sustitución',
      );
    }
    if (medCandidato.estado === 'revocado' || medCandidato.estado === 'suspendido') {
      throw new DomainError(
        'SUSTITUCION_BLOQUEO_DURO',
        'El medicamento sustituto candidato no está debidamente autorizado (suspendido o revocado)',
      );
    }

    const proc = await procedimientoVigente(this.d);
    const ahora = ahoraDe(this.d);
    const modo = this.d.config.SUBSTITUTION_APPROVAL_MODE;

    return this.d.db.transaction(async (tx) => {
      const [sust] = await tx
        .insert(sustitucion)
        .values({
          recetaLineaId: linea.id,
          cnPrescrito: linea.cnPrescrito,
          cnPropuesto: peticion.cn,
          nregistroPropuesto: medCandidato.nregistro,
          equivalencia: {
            cn: peticion.cn,
            nregistro: medCandidato.nregistro,
            nombre: presCandidato.nombre,
            labtitular: medCandidato.labtitular,
            modo,
            sobreescritura: true,
            motivo: peticion.motivo,
            envases: linea.cantidadEnvases ?? 1,
          } as never,
          estado: 'AVISO_VETERINARIO',
          modo,
          consentimientoTutor: {
            consiente: true,
            fechaHora: ahora.toISOString(),
            empleado: c.usuario.id,
            medio: 'mostrador',
            motivo: peticion.motivo,
          } as never,
          avisoVeterinario: {
            fechaHora: ahora.toISOString(),
            empleado: c.usuario.id,
            medio: 'telefono',
          } as never,
          procedimientoVersion: proc ? `${proc.codigo}@${proc.version}` : null,
          historial: [
            { estado: 'PROPUESTA', por: c.usuario.id, at: ahora.toISOString() },
            { estado: 'CONSENTIMIENTO_TUTOR', por: c.usuario.id, at: ahora.toISOString() },
            { estado: 'AVISO_VETERINARIO', por: c.usuario.id, at: ahora.toISOString() },
          ] as never,
        })
        .returning();

      await tx
        .update(recetaLinea)
        .set({
          decision: 'SUSTITUIR',
          evidencias: {
            ...((linea.evidencias as object) ?? {}),
            sustitucionId: sust!.id,
            sustitucionManual: {
              cn: peticion.cn,
              nregistro: medCandidato.nregistro,
              motivo: peticion.motivo,
              por: c.usuario.id,
              at: ahora.toISOString(),
            },
          } as never,
        })
        .where(eq(recetaLinea.id, linea.id));

      if (r.evaluacion && typeof r.evaluacion === 'object') {
        const ev = r.evaluacion as {
          lineas?: Array<{
            orden: number;
            resultado: {
              decision: string;
              evidencias: Record<string, unknown>;
            };
          }>;
        };
        if (Array.isArray(ev.lineas)) {
          const lEv = ev.lineas.find((x) => x.orden === lineaOrden);
          if (lEv) {
            lEv.resultado.decision = 'SUSTITUIR';
            lEv.resultado.evidencias = {
              ...lEv.resultado.evidencias,
              sustitutoElegido: {
                cn: peticion.cn,
                nregistro: medCandidato.nregistro,
                nombre: presCandidato.nombre,
                sustitucionId: sust!.id,
                motivo: peticion.motivo,
              },
              sustitutos: [
                {
                  cn: peticion.cn,
                  nregistro: medCandidato.nregistro,
                  nombre: presCandidato.nombre,
                  labtitular: medCandidato.labtitular,
                  modo,
                  id: sust!.id,
                  sustitucionId: sust!.id,
                  equivalencia: { envases: linea.cantidadEnvases ?? 1 },
                },
                ...(((lEv.resultado.evidencias.sustitutos as unknown[]) ?? []) as unknown[]),
              ],
            };
          }
        }
        await tx
          .update(receta)
          .set({ evaluacion: ev as never })
          .where(eq(receta.id, recetaId));
      }

      await audit(tx, c, 'SUSTITUCION_SOBREESCRITA', 'receta_linea', linea.id, null, {
        recetaId,
        orden: lineaOrden,
        cnOriginal: linea.cnPrescrito,
        cnSustituto: peticion.cn,
        motivo: peticion.motivo,
        sustitucionId: sust!.id,
      });

      return { ok: true as const, sustitucionId: sust!.id };
    });
  }
}
