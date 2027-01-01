import { createHash } from 'node:crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  albaranDocumento,
  appendAudit,
  auditEvent,
  clinica,
  distribuidor,
  outbox,
  pedidoPendiente,
  recepcion,
  recepcionAjuste,
  recepcionLinea,
  LINEA_ANULADA,
  movimientoJustificacion,
  siwebVariantMap,
  MAESTRA,
  type DbOrTx,
  veterinario,
} from '@mmx/db';
import { sha256, textoSinDni } from '@mmx/reports';
import { unirLecturas, type LecturaAlbaran } from '@mmx/extraction';
import {
  acumularEscaneo,
  avisosEntrada,
  calcularPrecioCoste,
  camposFaltantes,
  elegirIvaProducto,
  entradaCaducada,
  fechaEs,
  ivaConfigurado,
  necesitaTareaIva,
  normalizarCn,
  precioConDescuento,
  totalesCompra,
  type IvaElegido,
  type LineaEntrada,
  taparDnis,
} from '@mmx/domain';
import {
  codigosDe,
  crearTareaProducto,
  descartarTareaIva,
  ivaDeVariante,
  HttpError,
  type CodigoBarrasPendiente,
  type Variant,
} from '@mmx/siweb';
import {
  DomainError,
  ESTADOS_RECEPCION_POR_TEXTO,
  MAX_PAGINAS_DOCUMENTO,
  enParalelo,
  normalizeText,
  rangoMadrid,
  type LecturaAlbaranDto,
} from '@mmx/shared';
import type { ListaRecepcionesDto, ListarRecepcionesQuery } from '../schemas';
import { hoyDe, politica, type AppDeps } from '../deps';
import { MedicamentosService } from './medicamentos';
import { marcaPresente } from './identificacion';
import type { ContextoPeticion } from './recetas';

interface EnlaceSiweb {
  siwebVariantId: number | null;
  siwebSku: string | null;
}
interface AvisoEan {
  code: 'EAN_VARIAS_VARIANTES' | 'EAN_DE_OTRA_VARIANTE' | 'SIWEB_NO_DISPONIBLE';
  sku?: string | null;
}

/** Espera máxima al buscar un código de barras: la persona está escaneando y no puede quedarse parada. */
const ESPERA_EAN_MS = 5000;

/** La lectura va aparte (`lectura`) y la ruta del fichero es interna. */
const sinDocumento = ({
  lecturaDocumento: _l,
  documentoPath: _d,
  version: _v,
  ...r
}: typeof recepcion.$inferSelect) => r;

/** Línea finalizada sin SKU que aún tiene algo que enviar: su entrada de stock o, sin ella, el coste del proveedor. */
const esperaSku = (r: typeof recepcion.$inferSelect, l: typeof recepcionLinea.$inferSelect) =>
  l.tipo === 'producto' &&
  r.productosSiweb &&
  l.siwebVariantId === null &&
  (l.estado === 'PENDIENTE_ALTA_SIWEB' ||
    (l.estado === 'SIN_ACTUALIZAR_STOCK' && r.costeProveedor && l.precioNetoCompra !== null));

/** Tamaño máximo de todas las páginas de un albarán juntas: cada una se guarda en memoria al subirla. */
export const MAX_BYTES_ALBARAN = 25 * 1024 * 1024;

export interface NuevaLineaEntrada {
  tipo: 'medicamento' | 'producto';
  cn: string | null;
  nombre: string | null;
  lote: string | null;
  caducidad: string | null;
  unidades: number;
  serie: string | null;
  gtin: string | null;
  /** CN leído del código; si no coincide con el seleccionado → bloqueo (camino A). */
  cnEscaneado: string | null;
  precioNetoCompra: string | null;
  ivaPct: number | null;
  /** Precio del documento antes del descuento y descuento en %; si vienen, el neto se calcula con ellos. */
  precioBruto?: string | null;
  descuentoPct?: number | null;
  actualizarStock?: boolean;
  actualizarPrecio?: boolean;
}

/** IVA recién elegido, con la versión de las reglas que lo decidió (para la auditoría). */
type IvaConRegla = IvaElegido & { reglaVersion: string };
const auditoriaIva = (i: IvaConRegla) => ({
  ivaPct: i.ivaPct,
  ivaOrigen: i.origen,
  reglaVersion: i.reglaVersion,
});

/** Recepción de mercancía (SPEC §4.9). */
export class RecepcionesService {
  private readonly med: MedicamentosService;
  constructor(private readonly d: AppDeps) {
    this.med = new MedicamentosService(d);
  }

  /** Distribuidor escrito a mano: el existente con el mismo nombre (sin distinguir mayúsculas ni tildes) o uno nuevo. */
  private async distribuidorPorNombre(nombre: string, c: ContextoPeticion) {
    const limpio = nombre.trim().replace(/\s+/g, ' ');
    const todos = await this.d.db.select().from(distribuidor);
    const existente = todos.find((x) => normalizeText(x.nombre) === normalizeText(limpio));
    if (existente) return existente;
    const [nuevo] = await this.d.db.insert(distribuidor).values({ nombre: limpio }).returning();
    await appendAudit(this.d.db, {
      actor: c.usuario.id,
      accion: 'distribuidor_alta',
      entidad: 'distribuidor',
      entidadId: nuevo!.id,
      despues: { nombre: limpio },
      ip: c.ip,
      userAgent: c.userAgent,
    });
    return nuevo!;
  }

  async crear(
    b: {
      distribuidorId?: string | undefined;
      distribuidor?: string | undefined;
      albaran: string | null;
      fechaCompra: string | null;
      fechaRecepcion?: string | null;
      /** Albarán ya leído (POST /api/recepciones/albaranes): se enlaza con su foto y lo leído. */
      documentoId?: string | null | undefined;
      /** La persona confirma que es otro albarán aunque coincida el número con uno ya registrado. */
      confirmarDuplicado?: boolean | undefined;
    },
    c: ContextoPeticion,
  ) {
    const [doc] = b.documentoId
      ? await this.d.db.select().from(albaranDocumento).where(eq(albaranDocumento.id, b.documentoId))
      : [];
    if (b.documentoId && (!doc || doc.recepcionId))
      throw new DomainError('VALIDACION', 'El documento leído no existe o ya pertenece a otra recepción', {
        campo: 'documentoId',
      });
    const [dist] = b.distribuidor
      ? [await this.distribuidorPorNombre(b.distribuidor, c)]
      : await this.d.db
          .select()
          .from(distribuidor)
          .where(and(eq(distribuidor.id, b.distribuidorId ?? ''), eq(distribuidor.activo, true)));
    if (!dist) throw new DomainError('VALIDACION', 'Distribuidor no válido');
    if (b.albaran && !b.confirmarDuplicado) {
      const dup = await this.duplicados(dist.id, b.albaran);
      if (dup.length)
        throw new DomainError(
          'CONFLICTO',
          `Ya hay una recepción del albarán ${b.albaran} de ${dist.nombre} (compra del ${fechaEs(dup[0]!.fechaCompra)}). Si es otro albarán distinto, confírmalo.`,
          { duplicados: dup },
        );
    }
    return this.d.db.transaction(async (tx) => {
      const [r] = await tx
        .insert(recepcion)
        .values({
          distribuidorId: dist.id,
          albaran: b.albaran,
          fechaCompra: b.fechaCompra ?? hoyDe(this.d),
          fechaRecepcion: b.fechaRecepcion ?? hoyDe(this.d),
          empleado: c.usuario.id,
          ...(doc ? { lecturaDocumento: doc.lectura, documentoPath: doc.documentoPath } : {}),
        })
        .returning();
      if (doc)
        await tx.update(albaranDocumento).set({ recepcionId: r!.id }).where(eq(albaranDocumento.id, doc.id));
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'recepcion_crear',
        entidad: 'recepcion',
        entidadId: r!.id,
        despues: {
          distribuidor: dist.nombre,
          albaran: b.albaran,
          documento: doc?.id ?? null,
          duplicadoConfirmado: !!b.confirmarDuplicado,
        },
        ip: c.ip,
        userAgent: c.userAgent,
      });
      return sinDocumento(r!);
    });
  }

  /**
   * Distribuidores para elegir al empezar una recepción: los ya usados en la app y los proveedores de Siweb360
   * (si Siweb360 no responde, solo los de la app). Sin duplicados (sin distinguir mayúsculas ni tildes).
   */
  async proveedores() {
    const locales = (await this.d.db.select().from(distribuidor).where(eq(distribuidor.activo, true))).map(
      (x) => ({ nombre: x.nombre, origen: 'app' as const }),
    );
    let siweb: { nombre: string; origen: 'siweb' }[] = [];
    let siwebDisponible = this.d.siweb !== null;
    if (this.d.siweb) {
      try {
        const excluidos = await this.contactosDeRecetas();
        const lista = await this.d.siweb.proveedores(200 + excluidos.size);
        siweb = lista
          .filter((p) => !excluidos.has(p.id))
          .map(({ nombre }) => ({ nombre, origen: 'siweb' as const }));
      } catch {
        siwebDisponible = false;
      }
    }
    const vistos = new Set<string>();
    const lista = [...locales, ...siweb].filter((p) => {
      const k = normalizeText(p.nombre);
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
    return { proveedores: lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')), siwebDisponible };
  }

  /**
   * Veterinarios y clínicas que la app dio de alta como proveedores (specs/027): no son distribuidores, salvo que
   * alguien los haya vinculado a uno. Los que ya existían en Siweb360 se mantienen: podrían serlo.
   */
  private async contactosDeRecetas(): Promise<Set<number>> {
    const ids = async (t: typeof veterinario | typeof clinica) =>
      (await this.d.db.select({ id: t.siwebContactId }).from(t).where(eq(t.siwebCreadoPorApp, true))).map(
        (x) => x.id,
      );
    const vinculados = (await this.d.db.select({ id: distribuidor.siwebContactId }).from(distribuidor)).map(
      (x) => x.id,
    );
    return new Set(
      [...(await ids(veterinario)), ...(await ids(clinica))].filter(
        (x): x is number => x !== null && !vinculados.includes(x),
      ),
    );
  }

  /**
   * Lee el albarán o la factura con Document Intelligence y guarda la PROPUESTA (proveedor, número, fecha y
   * líneas con su medicamento de CIMAVet si se identifica). No añade ninguna línea: la persona revisa cada una
   * con el envase. Si la cabecera no tenía nº de albarán, se completa con el leído. Se guarda el documento.
   */
  async leerDocumento(id: string, doc: { bytes: Uint8Array; mime: string }, c: ContextoPeticion) {
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    if (r.estado !== 'ABIERTA') throw new DomainError('RECEPCION_NO_EDITABLE');
    if (!this.d.lectorAlbaranes)
      throw new DomainError(
        'EXTRACTOR_NO_CONFIGURADO',
        'La lectura de albaranes no está configurada (Document Intelligence)',
      );
    const lectura = await this.d.lectorAlbaranes.leer(doc.bytes, doc.mime);
    const lineas = await this.proponerLineas(lectura);
    const path = await this.guardarFichero(doc, `${id}/${Date.now()}`);
    const guardada = {
      proveedor: lectura.proveedor,
      numero: lectura.numero,
      fecha: lectura.fecha,
      totales: lectura.totales,
      modelo: lectura.modelo,
      simulada: this.d.lectorAlbaranes.simulado,
      lineas,
    };
    await this.d.db.transaction(async (tx) => {
      await tx.insert(albaranDocumento).values({
        sha256: sha256(doc.bytes),
        documentoPath: path,
        mime: doc.mime,
        lectura: guardada,
        recepcionId: id,
        creadoPor: c.usuario.id,
      });
      await tx
        .update(recepcion)
        .set({
          lecturaDocumento: guardada,
          documentoPath: path,
          ...(r.albaran ? {} : { albaran: lectura.numero }),
        })
        .where(eq(recepcion.id, id));
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'recepcion_leer_documento',
        entidad: 'recepcion',
        entidadId: id,
        despues: { lineas: lineas.length, modelo: lectura.modelo },
        ip: c.ip,
        userAgent: c.userAgent,
      });
    });
    return guardada;
  }

  /** Líneas leídas → propuesta con su medicamento de CIMAVet (por código nacional o, si no, por la marca). */
  private async proponerLineas(lectura: LecturaAlbaran) {
    const lineas = [];
    for (const l of lectura.lineas) {
      let candidato: { cn: string; nombre: string } | null = null;
      if (l.cn) {
        const p = await this.med.presentacion(l.cn);
        if (p) candidato = { cn: p.cn, nombre: p.nombre };
      }
      if (!candidato && l.descripcion) {
        // Sin código nacional válido: por nombre, solo si la marca del documento coincide (marcaPresente).
        const m = (await this.d.cimavet.buscar(l.descripcion, { limite: 3 })).find(
          (x) => x.puntuacion >= 0.5 && marcaPresente(l.descripcion as string, x),
        );
        if (m) candidato = { cn: m.cn, nombre: m.nombre };
      }
      lineas.push({
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        precioUnitario: l.precioUnitario,
        descuentoPct: l.descuentoPct,
        ivaPct: l.ivaPct,
        cn: l.cn,
        lote: l.lote,
        caducidad: l.caducidad,
        candidato,
      });
    }
    return lineas;
  }

  /** Guarda el albarán en el contenedor `albaranes`; devuelve la ruta dentro del contenedor. */
  private async guardarFichero(doc: { bytes: Uint8Array; mime: string }, base: string) {
    const ext = doc.mime === 'application/pdf' ? 'pdf' : (doc.mime.split('/')[1] ?? 'bin');
    const path = `${base}.${ext}`;
    await this.d.blob.put('albaranes', path, doc.bytes, doc.mime);
    return path;
  }

  /** Recepciones del mismo distribuidor con el mismo nº de albarán (sin distinguir espacios, guiones ni mayúsculas). */
  async duplicados(distribuidorId: string, numero: string) {
    const clave = (x: string) => normalizeText(x).replace(/[^a-z0-9]/g, '');
    if (!clave(numero)) return [];
    const filas = await this.d.db
      .select()
      .from(recepcion)
      .where(eq(recepcion.distribuidorId, distribuidorId));
    return filas
      .filter((r) => r.estado !== 'DESCARTADA' && r.albaran && clave(r.albaran) === clave(numero))
      .map((r) => ({ id: r.id, albaran: r.albaran, fechaCompra: r.fechaCompra, estado: r.estado }));
  }

  /** Distribuidor de la app (o proveedor de Siweb360) que mejor encaja con el proveedor leído del documento. */
  private async distribuidorSugerido(proveedor: string | null) {
    if (!proveedor) return null;
    const palabras = (x: string) =>
      new Set(
        normalizeText(x)
          .replace(/[^a-z0-9 ]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length > 2 && !['s l', 'sl', 'sa', 'slu', 'the'].includes(w)),
      );
    const leido = palabras(proveedor);
    let mejor: { nombre: string; parecido: number } | null = null;
    for (const p of (await this.proveedores()).proveedores) {
      const otro = palabras(p.nombre);
      const comunes = [...otro].filter((w) => leido.has(w)).length;
      const parecido = otro.size ? comunes / Math.min(otro.size, leido.size || 1) : 0;
      if (parecido >= 0.5 && (!mejor || parecido > mejor.parecido)) mejor = { nombre: p.nombre, parecido };
    }
    if (!mejor) return null;
    const todos = await this.d.db.select().from(distribuidor);
    const local = todos.find((x) => normalizeText(x.nombre) === normalizeText(mejor!.nombre));
    return { nombre: mejor.nombre, id: local?.id ?? null };
  }

  /**
   * Primer paso de una recepción desde el documento: lee el albarán o la factura (número, proveedor, fecha y
   * líneas con lote y caducidad), lo guarda con su foto en el contenedor `albaranes` y avisa si ya hay una
   * recepción del mismo albarán y distribuidor (o si este mismo fichero ya se registró). No crea la recepción:
   * la persona revisa la cabecera y la crea con `documentoId`.
   */
  async leerAlbaran(paginas: { bytes: Uint8Array; mime: string }[], c: ContextoPeticion) {
    if (!this.d.lectorAlbaranes)
      throw new DomainError(
        'EXTRACTOR_NO_CONFIGURADO',
        'La lectura de albaranes no está configurada (Document Intelligence): registra la recepción a mano',
      );
    if (paginas.length < 1 || paginas.length > MAX_PAGINAS_DOCUMENTO)
      throw new DomainError('VALIDACION', `Un albarán admite de 1 a ${MAX_PAGINAS_DOCUMENTO} páginas`);
    const total = paginas.reduce((n, p) => n + p.bytes.length, 0);
    if (total > MAX_BYTES_ALBARAN)
      throw new DomainError(
        'VALIDACION',
        `El albarán pesa demasiado: ${MAX_BYTES_ALBARAN / 1024 / 1024} MB como máximo entre todas las páginas`,
      );
    // Con una sola página es el hash del fichero, como antes; con varias, el de todas seguidas (sin copiarlas).
    const h = createHash('sha256');
    for (const p of paginas) h.update(p.bytes);
    const hash = h.digest('hex');
    // Envío repetido (doble pulsación, reintento de red): se devuelve la lectura que ya hay, sin leer otra vez.
    const [repetida] = await this.d.db
      .select({ id: albaranDocumento.id })
      .from(albaranDocumento)
      .where(
        and(
          eq(albaranDocumento.sha256, hash),
          eq(albaranDocumento.creadoPor, c.usuario.id),
          isNull(albaranDocumento.recepcionId),
        ),
      )
      .limit(1);
    if (repetida) return this.lectura(repetida.id);
    const lectura = unirLecturas(
      await Promise.all(paginas.map((p) => this.d.lectorAlbaranes!.leer(p.bytes, p.mime))),
    );
    const guardada = {
      proveedor: lectura.proveedor,
      numero: lectura.numero,
      fecha: lectura.fecha,
      totales: lectura.totales,
      modelo: lectura.modelo,
      simulada: this.d.lectorAlbaranes.simulado,
      lineas: await this.proponerLineas(lectura),
    };
    const base = `lecturas/${Date.now()}-${hash.slice(0, 12)}`;
    const ficheros: { path: string; mime: string }[] = [];
    for (const [i, p] of paginas.entries())
      ficheros.push({ path: await this.guardarFichero(p, `${base}-p${i + 1}`), mime: p.mime });
    const [fila] = await this.d.db
      .insert(albaranDocumento)
      .values({
        sha256: hash,
        documentoPath: ficheros[0]!.path,
        mime: ficheros[0]!.mime,
        paginas: ficheros,
        lectura: guardada,
        creadoPor: c.usuario.id,
      })
      .returning();
    await appendAudit(this.d.db, {
      actor: c.usuario.id,
      accion: 'albaran_leer',
      entidad: 'albaran_documento',
      entidadId: fila!.id,
      despues: { lineas: guardada.lineas.length, paginas: paginas.length, modelo: lectura.modelo },
      ip: c.ip,
      userAgent: c.userAgent,
    });
    return this.lectura(fila!.id);
  }

  /**
   * Lo leído de un albarán que aún no tiene recepción, con el distribuidor sugerido y los posibles duplicados
   * (se calculan al consultar). Lo usan la subida desde el ordenador y la que llega desde el móvil.
   */
  async lectura(documentoId: string) {
    const [fila] = await this.d.db
      .select()
      .from(albaranDocumento)
      .where(eq(albaranDocumento.id, documentoId));
    if (!fila) throw new DomainError('NO_ENCONTRADO');
    if (fila.recepcionId)
      throw new DomainError('VALIDACION', 'El documento leído no existe o ya pertenece a otra recepción', {
        campo: 'documentoId',
      });
    const lectura = fila.lectura as LecturaAlbaranDto;
    const [mismo] = await this.d.db
      .select({ recepcionId: albaranDocumento.recepcionId })
      .from(albaranDocumento)
      .where(and(eq(albaranDocumento.sha256, fila.sha256), isNotNull(albaranDocumento.recepcionId)))
      .limit(1);
    const sugerido = await this.distribuidorSugerido(lectura.proveedor);
    return {
      documentoId: fila.id,
      lectura,
      distribuidorSugerido: sugerido?.nombre ?? null,
      duplicados: sugerido?.id && lectura.numero ? await this.duplicados(sugerido.id, lectura.numero) : [],
      mismoFichero: mismo?.recepcionId ? { recepcionId: mismo.recepcionId } : null,
    };
  }

  /** Páginas guardadas del albarán de una recepción; nulo en los albaranes antiguos (una sola página). */
  private async paginasDelDocumento(recepcionId: string) {
    const [d] = await this.d.db
      .select({ paginas: albaranDocumento.paginas })
      .from(albaranDocumento)
      .where(eq(albaranDocumento.recepcionId, recepcionId))
      .limit(1);
    return d?.paginas ?? null;
  }

  /** Foto o PDF del albarán de una recepción. */
  async documento(id: string, pagina = 1) {
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    if (!r?.documentoPath) throw new DomainError('NO_ENCONTRADO');
    let path = r.documentoPath;
    if (pagina > 1) {
      const p = (await this.paginasDelDocumento(id))?.[pagina - 1];
      if (!p) throw new DomainError('NO_ENCONTRADO');
      path = p.path;
    }
    const b = await this.d.blob.get('albaranes', path.replace(/^albaranes\//, ''));
    if (!b) throw new DomainError('NO_ENCONTRADO');
    return b;
  }

  /**
   * Lista filtrable, ordenable y paginada de recepciones (specs/014). Sin `estado`, oculta las descartadas.
   * La fecha de registro se filtra por días de Europe/Madrid.
   */
  async listar(q: ListarRecepcionesQuery): Promise<ListaRecepcionesDto> {
    const r = recepcion;
    const conds: SQL[] = [q.estado ? inArray(r.estado, q.estado) : ne(r.estado, 'DESCARTADA')];
    if (q.distribuidorId) conds.push(eq(r.distribuidorId, q.distribuidorId));
    // Búsqueda literal: `\`, `%` y `_` escapados para que no actúen como comodines de LIKE.
    if (q.numero) conds.push(ilike(r.albaran, `%${q.numero.replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
    if (q.recibidaDesde) conds.push(gte(r.fechaRecepcion, q.recibidaDesde));
    if (q.recibidaHasta) conds.push(lte(r.fechaRecepcion, q.recibidaHasta));
    if (q.compraDesde) conds.push(gte(r.fechaCompra, q.compraDesde));
    if (q.compraHasta) conds.push(lte(r.fechaCompra, q.compraHasta));
    if (q.registradaDesde) conds.push(gte(r.createdAt, rangoMadrid(q.registradaDesde, q.registradaDesde)[0]));
    if (q.registradaHasta) conds.push(lt(r.createdAt, rangoMadrid(q.registradaHasta, q.registradaHasta)[1]));
    const where = and(...conds);

    const columna = {
      albaran: r.albaran,
      proveedor: distribuidor.nombre,
      recibida: r.fechaRecepcion,
      compra: r.fechaCompra,
      registrada: r.createdAt,
      // Por el texto que ve el usuario, no por el código interno. `sql.raw` solo con códigos fijos de @mmx/shared.
      estado: sql`array_position(${sql.raw(`array[${ESTADOS_RECEPCION_POR_TEXTO.map((e) => `'${e}'`).join(',')}]`)}, ${r.estado})`,
    }[q.orden];
    const sentido = q.dir === 'asc' ? sql`asc` : sql`desc`;

    const [filas, [cuenta], proveedores] = await Promise.all([
      this.d.db
        .select({
          id: r.id,
          albaran: r.albaran,
          proveedor: distribuidor.nombre,
          fechaRecepcion: r.fechaRecepcion,
          fechaCompra: r.fechaCompra,
          registradaAt: r.createdAt,
          estado: r.estado,
        })
        .from(r)
        .innerJoin(distribuidor, eq(distribuidor.id, r.distribuidorId))
        .where(where)
        .orderBy(sql`${columna} ${sentido} nulls last`, desc(r.createdAt), asc(r.id))
        .limit(q.porPagina)
        .offset((q.pagina - 1) * q.porPagina),
      this.d.db
        .select({ n: count() })
        .from(r)
        .innerJoin(distribuidor, eq(distribuidor.id, r.distribuidorId))
        .where(where),
      this.d.db
        .selectDistinct({ id: distribuidor.id, nombre: distribuidor.nombre })
        .from(distribuidor)
        .innerJoin(r, eq(r.distribuidorId, distribuidor.id)),
    ]);
    return {
      filas: filas.map((f) => ({
        ...f,
        registradaAt: f.registradaAt.toISOString(),
        estado: f.estado as ListaRecepcionesDto['filas'][number]['estado'],
      })),
      total: cuenta?.n ?? 0,
      pagina: q.pagina,
      porPagina: q.porPagina,
      proveedores: proveedores.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    };
  }

  /**
   * Cambia la cabecera de una recepción abierta (distribuidor, nº de albarán, fechas, régimen). Si cambia el
   * régimen se recalcula el recargo de las líneas. Mismo aviso de duplicados que al crearla.
   */
  async editar(
    id: string,
    b: {
      distribuidor?: string | undefined;
      albaran?: string | null | undefined;
      fechaCompra?: string | undefined;
      fechaRecepcion?: string | null | undefined;
      regimen?: 'recargo_equivalencia' | 'nacional' | undefined;
      confirmarDuplicado?: boolean | undefined;
    },
    c: ContextoPeticion,
  ) {
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    if (r.estado !== 'ABIERTA') throw new DomainError('RECEPCION_NO_EDITABLE');
    const dist = b.distribuidor ? await this.distribuidorPorNombre(b.distribuidor, c) : null;
    const distribuidorId = dist?.id ?? r.distribuidorId;
    const albaran = b.albaran !== undefined ? b.albaran?.trim() || null : r.albaran;
    if (albaran && !b.confirmarDuplicado && (albaran !== r.albaran || distribuidorId !== r.distribuidorId)) {
      const dup = (await this.duplicados(distribuidorId, albaran)).filter((x) => x.id !== id);
      if (dup.length)
        throw new DomainError(
          'CONFLICTO',
          `Ya hay una recepción del albarán ${albaran} de ese distribuidor (compra del ${fechaEs(dup[0]!.fechaCompra)}). Si es otro albarán distinto, confírmalo.`,
          { duplicados: dup },
        );
    }
    const fechaCompra = b.fechaCompra ?? r.fechaCompra;
    const fechaRecepcion = b.fechaRecepcion !== undefined ? b.fechaRecepcion : r.fechaRecepcion;
    if (fechaRecepcion && fechaRecepcion < fechaCompra)
      throw new DomainError('VALIDACION', 'La mercancía no puede llegar antes de comprarla', {
        campo: 'fechaRecepcion',
      });
    const regimen = b.regimen ?? r.regimen;
    await this.d.db.transaction(async (tx) => {
      await tx
        .update(recepcion)
        .set({ distribuidorId, albaran, fechaCompra, fechaRecepcion, regimen })
        .where(eq(recepcion.id, id));
      if (regimen !== r.regimen) {
        const lineas = await tx.select().from(recepcionLinea).where(eq(recepcionLinea.recepcionId, id));
        for (const l of lineas) {
          const v = { bruto: l.precioBruto, descuentoPct: l.descuentoPct, neto: l.precioNetoCompra };
          const imp =
            l.tipo === 'producto'
              ? this.importesProducto(regimen, v, this.ivaGuardado(l))
              : this.importes(regimen, { ...v, iva: l.ivaPct !== null ? Number(l.ivaPct) : null });
          await tx.update(recepcionLinea).set(imp).where(eq(recepcionLinea.id, l.id));
        }
      }
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'recepcion_editar',
        entidad: 'recepcion',
        entidadId: id,
        despues: { distribuidor: dist?.nombre ?? null, albaran, fechaCompra, fechaRecepcion, regimen },
        ip: c.ip,
        userAgent: c.userAgent,
      });
    });
    return this.detalle(id);
  }

  /** Descarta una recepción abierta que no hace falta: no se borra (queda con quién, cuándo y por qué). */
  async descartar(id: string, motivo: string, c: ContextoPeticion) {
    if (motivo.trim().length < 5)
      throw new DomainError('VALIDACION', 'Indica por qué se descarta (5 caracteres como mínimo)', {
        campo: 'motivo',
      });
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    if (r.estado !== 'ABIERTA')
      throw new DomainError(
        'RECEPCION_NO_EDITABLE',
        'Solo se puede descartar una recepción abierta: una finalizada se corrige con ajustes',
      );
    await this.d.db.transaction(async (tx) => {
      await tx
        .update(recepcion)
        .set({
          estado: 'DESCARTADA',
          descartadaAt: new Date(this.d.clock.now().epochMilliseconds),
          descartadaPor: c.usuario.id,
          motivoDescarte: motivo.trim(),
        })
        .where(eq(recepcion.id, id));
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'recepcion_descartar',
        entidad: 'recepcion',
        entidadId: id,
        despues: { motivo: motivo.trim() },
        ip: c.ip,
        userAgent: c.userAgent,
      });
    });
  }

  /**
   * Corrige la cabecera de una recepción ya finalizada (distribuidor, nº de albarán, fechas) cuando se registró
   * mal. Las líneas no cambian (son de solo inserción) ni el régimen (recalcularía sus importes). Pide motivo y
   * deja en la auditoría los valores de antes y de después.
   */
  async corregir(
    id: string,
    b: {
      distribuidor?: string | undefined;
      albaran?: string | null | undefined;
      fechaCompra?: string | undefined;
      fechaRecepcion?: string | null | undefined;
      motivo: string;
      confirmarDuplicado?: boolean | undefined;
    },
    c: ContextoPeticion,
  ) {
    const motivo = b.motivo.trim();
    if (motivo.length < 5)
      throw new DomainError('VALIDACION', 'Indica por qué se corrige (5 caracteres como mínimo)', {
        campo: 'motivo',
      });
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    if (r.estado === 'ABIERTA')
      throw new DomainError('VALIDACION', 'La recepción está abierta: modifícala directamente');
    if (r.estado === 'DESCARTADA')
      throw new DomainError('RECEPCION_NO_EDITABLE', 'Una recepción descartada no se corrige');
    const [distAntes] = await this.d.db
      .select()
      .from(distribuidor)
      .where(eq(distribuidor.id, r.distribuidorId));
    const nombreNuevo = b.distribuidor?.trim().replace(/\s+/g, ' ');
    const cambiaDist = !!nombreNuevo && normalizeText(nombreNuevo) !== normalizeText(distAntes?.nombre ?? '');
    const dist = cambiaDist ? await this.distribuidorPorNombre(nombreNuevo, c) : null;
    const distribuidorId = dist?.id ?? r.distribuidorId;
    const albaran = b.albaran !== undefined ? b.albaran?.trim() || null : r.albaran;
    const fechaCompra = b.fechaCompra ?? r.fechaCompra;
    const fechaRecepcion = b.fechaRecepcion !== undefined ? b.fechaRecepcion : r.fechaRecepcion;
    const hoy = hoyDe(this.d);
    if (fechaCompra > hoy)
      throw new DomainError('VALIDACION', 'La fecha de compra no puede ser posterior a hoy', {
        campo: 'fechaCompra',
      });
    if (fechaRecepcion && fechaRecepcion > hoy)
      throw new DomainError('VALIDACION', 'La fecha de recepción no puede ser posterior a hoy', {
        campo: 'fechaRecepcion',
      });
    if (fechaRecepcion && fechaRecepcion < fechaCompra)
      throw new DomainError('VALIDACION', 'La mercancía no puede llegar antes de comprarla', {
        campo: 'fechaRecepcion',
      });
    const antes = {
      distribuidor: distAntes?.nombre ?? null,
      albaran: r.albaran,
      fechaCompra: r.fechaCompra,
      fechaRecepcion: r.fechaRecepcion,
    };
    const despues = {
      distribuidor: dist?.nombre ?? antes.distribuidor,
      albaran,
      fechaCompra,
      fechaRecepcion,
    };
    const cambios = (Object.keys(antes) as Array<keyof typeof antes>).filter((k) => antes[k] !== despues[k]);
    if (!cambios.length) throw new DomainError('VALIDACION', 'No has cambiado ningún dato');
    if (albaran && !b.confirmarDuplicado && (albaran !== r.albaran || distribuidorId !== r.distribuidorId)) {
      const dup = (await this.duplicados(distribuidorId, albaran)).filter((x) => x.id !== id);
      if (dup.length)
        throw new DomainError(
          'CONFLICTO',
          `Ya hay una recepción del albarán ${albaran} de ese distribuidor (compra del ${fechaEs(dup[0]!.fechaCompra)}). Si es otro albarán distinto, confírmalo.`,
          { duplicados: dup },
        );
    }
    await this.d.db.transaction(async (tx) => {
      await tx
        .update(recepcion)
        .set({ distribuidorId, albaran, fechaCompra, fechaRecepcion })
        .where(eq(recepcion.id, id));
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'recepcion_corregir',
        entidad: 'recepcion',
        entidadId: id,
        antes: Object.fromEntries(cambios.map((k) => [k, antes[k]])),
        despues: { ...Object.fromEntries(cambios.map((k) => [k, despues[k]])), motivo },
        ip: c.ip,
        userAgent: c.userAgent,
      });
    });
    return this.detalle(id);
  }

  /** Correcciones de la cabecera tras finalizar (de la auditoría), de la más reciente a la más antigua. */
  private async correcciones(id: string) {
    const filas = await this.d.db
      .select({
        at: auditEvent.at,
        actor: auditEvent.actor,
        antes: auditEvent.antes,
        despues: auditEvent.despues,
      })
      .from(auditEvent)
      .where(
        and(
          eq(auditEvent.entidad, 'recepcion'),
          eq(auditEvent.entidadId, id),
          eq(auditEvent.accion, 'recepcion_corregir'),
        ),
      )
      .orderBy(desc(auditEvent.seq));
    return filas.map((f) => {
      const { motivo, ...despues } = (f.despues ?? {}) as Record<string, string | null>;
      return {
        at: f.at,
        actor: f.actor,
        motivo: motivo ?? null,
        antes: (f.antes ?? {}) as Record<string, string | null>,
        despues,
      };
    });
  }

  async detalle(id: string) {
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    const [dist] = await this.d.db.select().from(distribuidor).where(eq(distribuidor.id, r.distribuidorId));
    const lineas = await this.d.db
      .select()
      .from(recepcionLinea)
      .where(eq(recepcionLinea.recepcionId, id))
      .orderBy(asc(recepcionLinea.numero));
    const cns = [...new Set(lineas.map((l) => l.cn).filter((x): x is string => !!x))];
    const mapeos = cns.length
      ? await this.d.db.select().from(siwebVariantMap).where(inArray(siwebVariantMap.cn, cns))
      : [];
    const skuDe = (variantId: number | null) =>
      variantId === null ? null : (mapeos.find((m) => m.variantId === variantId)?.sku ?? null);
    const totales = totalesCompra(
      lineas
        .filter((l) => l.estado !== LINEA_ANULADA)
        .map((l) => ({
          neto: l.precioNetoCompra,
          unidades: l.unidades,
          ivaPct: l.ivaPct,
          rePct: l.rePct,
        })),
    );
    // Costes de proveedor que esperan a que se vincule el proveedor en Siweb360 (specs/016).
    const lineaIds = lineas.map((l) => l.id);
    const ajustes = lineaIds.length
      ? await this.d.db
          .select()
          .from(recepcionAjuste)
          .where(inArray(recepcionAjuste.recepcionLineaId, lineaIds))
      : [];
    const anulacionDe = (lineaId: string) => {
      const a = ajustes.find((x) => x.recepcionLineaId === lineaId);
      return a ? { motivo: taparDnis(a.motivo), empleado: a.empleado, at: a.createdAt } : null;
    };
    const pendientesProveedor = lineaIds.length
      ? await this.d.db
          .select({ motivo: outbox.lastError })
          .from(outbox)
          .where(
            and(
              inArray(outbox.entidadId, lineaIds),
              eq(outbox.operation, 'siweb_actualizar_coste_proveedor'),
              eq(outbox.status, 'needs_supplier'),
            ),
          )
      : [];
    // Si no se pudo consultar Siweb360 no hay nada que vincular: el aviso es otro.
    const costeProveedorSinConsulta = pendientesProveedor.filter(
      (f) => f.motivo === 'SIWEB_NO_DISPONIBLE' || f.motivo === 'SIWEB_CONSULTA_RECHAZADA',
    ).length;
    const costeProveedorPendiente = pendientesProveedor.length - costeProveedorSinConsulta;
    return {
      ...sinDocumento(r),
      motivoDescarte: textoSinDni(r.motivoDescarte),
      totales,
      costeProveedorPendiente,
      costeProveedorSinConsulta,
      distribuidor: dist?.nombre ?? null,
      correcciones: r.estado === 'ABIERTA' ? [] : await this.correcciones(id),
      lectura: (r.lecturaDocumento ?? null) as LecturaAlbaranDto | null,
      documento: r.documentoPath
        ? {
            url: `/api/recepciones/${id}/documento`,
            pdf: r.documentoPath.endsWith('.pdf'),
            paginas: (await this.paginasDelDocumento(id))?.length ?? 1,
          }
        : null,
      fechaCorte: this.d.config.ENTRY_CUTOVER_DATE ?? null,
      escrituraStock: this.d.config.SIWEB_STOCK_WRITE_MODE,
      lineas: lineas.map((l) => ({
        ...l,
        siwebSku: l.tipo === 'producto' ? l.siwebSku : skuDe(l.siwebVariantId),
        esperaSku: esperaSku(r, l),
        anulacion: anulacionDe(l.id),
        // Un IVA leído que no es válido impide calcular el coste: hay que elegir uno antes de finalizar (specs/019).
        faltan: [
          ...camposFaltantes(this.aEntrada(l)),
          ...(l.ivaRevisar && l.precioNetoCompra !== null ? ['iva'] : []),
        ],
        avisos: avisosEntrada(
          this.aEntrada(l),
          hoyDe(this.d),
          this.d.config.ENTRY_MIN_SHELF_LIFE_DAYS,
          politica(this.d),
        ),
      })),
    };
  }

  private aEntrada(l: typeof recepcionLinea.$inferSelect): LineaEntrada {
    return {
      tipo: l.tipo as LineaEntrada['tipo'],
      unidades: l.unidades,
      nombreFarmaco: l.nombreFarmaco,
      principioActivo: l.principioActivoTxt,
      forma: l.formaTxt,
      caducidad: l.caducidad,
      lote: l.lote,
      cn: l.cn,
      seriales: l.seriales ?? [],
    };
  }

  /**
   * Añade una línea (o suma unidades si ya existe el mismo CN + lote, deduplicando por nº de serie).
   * Principio activo y forma salen SIEMPRE de CIMAVet; si no se encuentra el producto → origen manual.
   */
  async anadirLinea(id: string, b: NuevaLineaEntrada, c: ContextoPeticion) {
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    if (r.estado !== 'ABIERTA') throw new DomainError('RECEPCION_NO_EDITABLE');
    this.comprobarCaducidad(b.caducidad, b.lote);
    const cn = b.cn ? normalizarCn(b.cn) : null;
    if (b.tipo === 'medicamento' && cn && b.cnEscaneado && normalizarCn(b.cnEscaneado) !== cn) {
      throw new DomainError(
        'VALIDACION',
        'El código nacional escaneado no coincide con el medicamento seleccionado',
        { cnEscaneado: b.cnEscaneado, cnSeleccionado: cn },
      );
    }
    const lineas = await this.d.db.select().from(recepcionLinea).where(eq(recepcionLinea.recepcionId, id));
    const existente = lineas.find(
      (l) => l.cn === cn && l.lote === b.lote && l.tipo === b.tipo && cn !== null,
    );
    if (existente) {
      const { linea, duplicado } = acumularEscaneo(
        { ...this.aEntrada(existente), unidades: existente.unidades },
        b.serie,
      );
      if (duplicado) return { linea: existente, duplicado: true };
      const extra = b.unidades - 1;
      const [u] = await this.d.db
        .update(recepcionLinea)
        .set({ unidades: (linea.unidades ?? 0) + extra, seriales: linea.seriales })
        .where(eq(recepcionLinea.id, existente.id))
        .returning();
      return { linea: u!, duplicado: false };
    }

    const { datos, siwebVariantId } = await this.datosProducto(b.tipo, cn, b.nombre);
    const v = { bruto: b.precioBruto, descuentoPct: b.descuentoPct, neto: b.precioNetoCompra };
    let imp;
    let enlace: Partial<EnlaceSiweb> = { siwebVariantId };
    let aviso: AvisoEan | null = null;
    let iva: IvaConRegla | null = null;
    if (b.tipo === 'producto') {
      ({ enlace, aviso } = await this.enlacePorEan(b.gtin));
      iva = await this.ivaProducto(b, enlace.siwebVariantId ?? null);
      imp = this.importesProducto(r.regimen, v, iva);
    } else imp = this.importes(r.regimen, { ...v, iva: b.ivaPct });
    const numero = Math.max(0, ...lineas.map((l) => l.numero)) + 1;
    const nueva = await this.d.db.transaction(async (tx) => {
      const [l] = await tx
        .insert(recepcionLinea)
        .values({
          recepcionId: id,
          numero,
          tipo: b.tipo,
          cn,
          nregistro: datos.nregistro,
          nombreFarmaco: datos.nombre,
          principioActivoTxt: datos.pa,
          formaTxt: datos.forma,
          lote: b.lote,
          caducidad: b.caducidad,
          unidades: b.unidades,
          seriales: b.serie ? [b.serie] : [],
          gtin: b.gtin,
          ...imp,
          origenDatos: datos.origen,
          ...enlace,
          actualizarStock: b.actualizarStock ?? true,
          actualizarPrecio: b.actualizarPrecio ?? true,
          empleado: c.usuario.id,
        })
        .returning();
      if (iva) {
        await appendAudit(tx, {
          actor: c.usuario.id,
          accion: 'recepcion_linea_anadir',
          entidad: 'recepcion',
          entidadId: id,
          despues: { linea: numero, ...auditoriaIva(iva) },
          ip: c.ip,
          userAgent: c.userAgent,
        });
        await this.auditarEnlaceEan(tx, id, numero, null, enlace.siwebSku ?? null, aviso, c);
      }
      return l!;
    });
    return { linea: nueva, duplicado: false, ...(aviso ? { aviso } : {}) };
  }

  // ── «Otros productos» en Siweb360 (specs/019) ─────────────────────────────────

  /** Busca en Siweb360 el producto con ese código de barras. Si no responde, la línea queda sin enlazar y se avisa. */
  private async enlacePorEan(
    gtin: string | null | undefined,
  ): Promise<{ enlace: EnlaceSiweb; aviso: AvisoEan | null }> {
    const sinEnlace = { siwebVariantId: null, siwebSku: null };
    if (!gtin || !this.d.siweb) return { enlace: sinEnlace, aviso: null };
    let reloj: NodeJS.Timeout | undefined;
    try {
      const r = await Promise.race([
        this.d.siweb.resolver.buscarPorEan(gtin),
        new Promise<never>((_, rechazar) => {
          reloj = setTimeout(() => rechazar(new Error('Siweb360 tarda demasiado')), ESPERA_EAN_MS);
        }),
      ]);
      if (r.estado === 'UNICA')
        return {
          enlace: { siwebVariantId: r.variante.id, siwebSku: r.variante.sku ?? null },
          aviso: null,
        };
      return { enlace: sinEnlace, aviso: r.estado === 'VARIAS' ? { code: 'EAN_VARIAS_VARIANTES' } : null };
    } catch {
      return { enlace: sinEnlace, aviso: { code: 'SIWEB_NO_DISPONIBLE' } };
    } finally {
      clearTimeout(reloj);
    }
  }

  /** Enlace que pone, cambia o quita el código de barras (FR-009). Sin cambio ni aviso no hay nada que registrar. */
  private async auditarEnlaceEan(
    tx: DbOrTx,
    id: string,
    linea: number,
    antes: string | null,
    despues: string | null,
    aviso: AvisoEan | null,
    c: ContextoPeticion,
  ) {
    if (antes === despues && !aviso) return;
    await appendAudit(tx, {
      actor: c.usuario.id,
      accion: 'recepcion_linea_vincular_sku',
      entidad: 'recepcion',
      entidadId: id,
      antes: { linea, sku: antes },
      despues: { linea, sku: despues, origen: 'ean', aviso: aviso?.code ?? null },
      ip: c.ip,
      userAgent: c.userAgent,
    });
  }

  /** Detalle de una variante en Siweb360, o null si no se puede leer. */
  private async varianteSiweb(variantId: number): Promise<Variant | null> {
    try {
      return (await this.d.siweb?.client?.variant(variantId)) ?? null;
    } catch {
      return null;
    }
  }

  /** IVA de un «otro producto»: el que indica la persona o el documento; si no, el de Siweb360 o el de por defecto. */
  private async ivaProducto(
    b: { ivaPct?: number | null | undefined; ivaOrigen?: 'documento' | 'manual' | undefined },
    variantId: number | null,
  ): Promise<IvaConRegla> {
    const precios = this.d.rules.bundle.precios;
    const conRegla = (e: ReturnType<typeof elegirIvaProducto>) => ({
      ...e.decision,
      reglaVersion: e.reglaVersion,
    });
    if (b.ivaPct !== null && b.ivaPct !== undefined) {
      if (b.ivaOrigen === 'documento') return conRegla(elegirIvaProducto({ documento: b.ivaPct }, precios));
      if (!ivaConfigurado(b.ivaPct, precios))
        throw new DomainError('VALIDACION', 'Elige un IVA válido', { campo: 'ivaPct' });
      return conRegla(elegirIvaProducto({ manual: b.ivaPct }, precios));
    }
    const v = variantId !== null ? await this.varianteSiweb(variantId) : null;
    return conRegla(elegirIvaProducto({ siweb: v ? ivaDeVariante(v) : null }, precios));
  }

  /** IVA que ya tiene la línea. Sin origen (líneas anteriores a specs/019): lo puso la persona. */
  private ivaGuardado(l: typeof recepcionLinea.$inferSelect): IvaElegido {
    if (l.ivaPct === null) return elegirIvaProducto({}, this.d.rules.bundle.precios).decision;
    return {
      ivaPct: Number(l.ivaPct),
      origen: (l.ivaOrigen as IvaElegido['origen'] | null) ?? 'manual',
      revisar: l.ivaRevisar,
    };
  }

  /** Importes con el IVA elegido. Con un IVA por revisar no hay recargo ni coste. */
  private importesProducto(
    regimen: string,
    v: Omit<Parameters<RecepcionesService['importes']>[1], 'iva'>,
    iva: IvaElegido,
  ) {
    const imp = this.importes(regimen, { ...v, iva: iva.revisar ? null : iva.ivaPct });
    return {
      ...imp,
      ivaPct: String(iva.ivaPct),
      ...(iva.revisar ? { rePct: null, precioCoste: null } : {}),
      ivaOrigen: iva.origen,
      ivaRevisar: iva.revisar,
    };
  }

  /**
   * Enlaza un «otro producto» con el SKU que escribe la persona. Con la recepción abierta puede cambiarse; ya
   * finalizada, solo una línea pendiente de alta, una vez, y sin tocar su IVA ni sus costes.
   */
  async vincularSku(id: string, lineaId: string, sku: string, c: ContextoPeticion) {
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    const [l] = await this.d.db
      .select()
      .from(recepcionLinea)
      .where(and(eq(recepcionLinea.id, lineaId), eq(recepcionLinea.recepcionId, id)));
    if (!r || !l) throw new DomainError('NO_ENCONTRADO');
    if (l.tipo !== 'producto')
      throw new DomainError('VALIDACION', 'El SKU de un medicamento se relaciona con su código nacional');
    const abierta = r.estado === 'ABIERTA';
    if (!abierta && !esperaSku(r, l)) throw new DomainError('RECEPCION_NO_EDITABLE');
    const siweb = this.d.siweb;
    if (!siweb) throw new DomainError('SIWEB_NO_DISPONIBLE', 'Siweb360 no está configurado (modo demo)');
    let variante;
    try {
      variante = await siweb.resolver.buscarPorSku(sku);
    } catch {
      throw new DomainError(
        'SIWEB_NO_DISPONIBLE',
        'Siweb360 no responde ahora. Vuelve a intentarlo en unos segundos.',
      );
    }
    if (!variante) throw new DomainError('SKU_NO_ENCONTRADO', undefined, { campo: 'sku' });
    const enlace: EnlaceSiweb = { siwebVariantId: variante.id, siwebSku: variante.sku ?? null };
    // El código escaneado puede ser ya de otro producto: se avisa y no se añade a este.
    let aviso: AvisoEan | null = null;
    if (l.gtin) {
      const e = await siweb.resolver.buscarPorEan(l.gtin).catch(() => null);
      const otros = e?.estado === 'UNICA' ? [e.variante] : e?.estado === 'VARIAS' ? e.variantes : [];
      if (otros.length && !otros.some((v) => v.id === variante.id))
        aviso = { code: 'EAN_DE_OTRA_VARIANTE', sku: otros[0]!.sku ?? null };
    }
    // Enlazar no pisa el IVA del documento ni el puesto a mano.
    const reelige = abierta && ['siweb', 'defecto'].includes(this.ivaGuardado(l).origen);
    const iva = reelige ? await this.ivaProducto({}, variante.id) : null;
    const imp = iva
      ? this.importesProducto(
          r.regimen,
          { bruto: l.precioBruto, descuentoPct: l.descuentoPct, neto: l.precioNetoCompra },
          iva,
        )
      : {};
    // El IVA se decide con todas las líneas de ese producto en la recepción, no solo con la que se enlaza ahora.
    const mismas = abierta
      ? []
      : await this.d.db
          .select()
          .from(recepcionLinea)
          .where(
            and(
              eq(recepcionLinea.recepcionId, id),
              eq(recepcionLinea.tipo, 'producto'),
              eq(recepcionLinea.siwebVariantId, variante.id),
            ),
          );
    const revision = abierta ? null : await this.revisarProductos([{ ...l, ...enlace }], mismas);
    const linea = await this.d.db.transaction(async (tx) => {
      if (abierta) {
        // Solo si sigue abierta (otra persona puede estar finalizándola).
        const [sigue] = await tx.select().from(recepcion).where(eq(recepcion.id, id)).for('update');
        if (sigue?.estado !== 'ABIERTA') throw new DomainError('RECEPCION_NO_EDITABLE');
        await tx
          .update(recepcionLinea)
          .set({ ...enlace, ...imp })
          .where(eq(recepcionLinea.id, lineaId));
      } else {
        await siweb.outbox.reencolarLinea(tx, lineaId, variante.id, enlace.siwebSku);
        await revision!.guardar(tx, c.usuario.id);
      }
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'recepcion_linea_vincular_sku',
        entidad: 'recepcion',
        entidadId: id,
        antes: { linea: l.numero, sku: l.siwebSku },
        despues: {
          linea: l.numero,
          sku: enlace.siwebSku,
          origen: 'manual',
          aviso: aviso?.code ?? null,
          ...(iva ? auditoriaIva(iva) : {}),
          ...(revision?.ivaEnConflicto.length ? { ivaEnConflicto: revision.ivaEnConflicto } : {}),
        },
        ip: c.ip,
        userAgent: c.userAgent,
      });
      const [u] = await tx.select().from(recepcionLinea).where(eq(recepcionLinea.id, lineaId));
      return u!;
    });
    if (!abierta) void siweb.outbox.despachar().catch(() => {});
    return { linea, aviso, ivaEnConflicto: revision?.ivaEnConflicto ?? [] };
  }

  /**
   * Qué falta en Siweb360 de los productos recibidos: su código de barras y su IVA. Lee Siweb360 antes de la
   * transacción y devuelve cómo guardarlo dentro. Si Siweb360 no responde, quedan tareas manuales: nunca bloquea.
   * `yaEnlazadas`: líneas de la recepción revisadas antes; solo cuentan para saber si su IVA coincide.
   */
  private async revisarProductos(
    lineas: (typeof recepcionLinea.$inferSelect)[],
    yaEnlazadas: typeof lineas = [],
  ) {
    const siweb = this.d.siweb;
    const porVariante = new Map<number, typeof lineas>();
    if (siweb)
      for (const l of lineas)
        if (l.tipo === 'producto' && l.siwebVariantId !== null)
          porVariante.set(l.siwebVariantId, [...(porVariante.get(l.siwebVariantId) ?? []), l]);
    const codigos: CodigoBarrasPendiente[] = [];
    const ivas: Parameters<typeof crearTareaProducto>[1][] = [];
    const ivaEnConflicto: string[] = [];
    const conflictos: { variantId: number; lineaIds: string[]; reglaVersion: string }[] = [];
    let caido = false;
    await enParalelo([...porVariante], 4, async ([variantId, ls]) => {
      const primera = ls[0]!;
      const sku = primera.siwebSku;
      let variante: Variant | null = null;
      if (!caido)
        try {
          variante = (await siweb!.client?.variant(variantId)) ?? null;
        } catch (e) {
          // Solo si no responde se deja de preguntar: un producto borrado (404) no dice nada de los demás.
          if (!(e instanceof HttpError) || e.retryable) caido = true;
        }
      for (const gtin of new Set(ls.map((l) => l.gtin))) {
        if (!gtin) continue;
        const ean = variante ? await siweb!.resolver.buscarPorEan(gtin).catch(() => null) : null;
        // Ya lo tiene este producto, u otro (se avisó al enlazar): no se añade.
        if (ean && ean.estado !== 'NINGUNA') continue;
        codigos.push({
          lineaId: ls.find((l) => l.gtin === gtin)!.id,
          variantId,
          sku,
          gtin,
          // Con dos códigos nuevos a la vez, solo el primero es el principal.
          sinCodigos:
            ean && variante
              ? codigosDe(variante).length === 0 && !codigos.some((c) => c.variantId === variantId)
              : null,
        });
      }
      const ivaSiweb = variante ? ivaDeVariante(variante) : null;
      const todas = [...yaEnlazadas.filter((l) => l.siwebVariantId === variantId), ...ls];
      const t = necesitaTareaIva(
        todas.map((l) => ({
          ivaPct: l.ivaPct !== null ? Number(l.ivaPct) : null,
          origen: l.ivaOrigen,
          revisar: l.ivaRevisar,
        })),
        ivaSiweb,
        this.d.rules.bundle.precios,
      );
      if (t.decision === 'CONFLICTO') {
        ivaEnConflicto.push(sku ?? primera.nombreFarmaco);
        conflictos.push({ variantId, lineaIds: todas.map((l) => l.id), reglaVersion: t.reglaVersion });
      }
      if (t.decision === 'CREAR')
        ivas.push({
          tipo: 'iva',
          variantId,
          propuesta: { sku, ivaPct: t.ivaPct!, ivaSiweb },
          lineaId: primera.id,
          reglaVersion: t.reglaVersion,
          actor: '',
        });
    });
    return {
      ivaEnConflicto,
      guardar: async (tx: DbOrTx, actor: string) => {
        for (const p of codigos) await siweb!.outbox.anadirCodigoBarras(tx, p, actor);
        for (const t of ivas) await crearTareaProducto(tx, { ...t, actor });
        for (const x of conflictos) await descartarTareaIva(tx, { ...x, actor });
      },
    };
  }

  /** Un producto caducado no se recibe (se comprueba antes de guardar la línea). */
  private comprobarCaducidad(caducidad: string | null | undefined, lote: string | null | undefined) {
    if (caducidad && entradaCaducada(caducidad, hoyDe(this.d))) {
      throw new DomainError(
        'ENTRADA_CADUCADA',
        `${lote ? `El lote ${lote}` : 'El producto'} caducó el ${fechaEs(caducidad)}: no se puede dar entrada a un producto caducado.`,
        {
          campo: 'caducidad',
        },
      );
    }
  }

  /**
   * Importes de una línea: el neto sale del precio del documento menos el descuento (o se da directamente), y el
   * coste añade el recargo de equivalencia salvo en régimen «nacional» (solo IVA).
   */
  private importes(
    regimen: string,
    v: {
      bruto: string | null | undefined;
      descuentoPct: number | string | null | undefined;
      neto: string | null | undefined;
      iva: number | null | undefined;
    },
  ) {
    const bruto = v.bruto ?? null;
    const dto =
      v.descuentoPct !== null && v.descuentoPct !== undefined && Number(v.descuentoPct) > 0
        ? String(v.descuentoPct)
        : null;
    let neto = v.neto ?? null;
    if (bruto) {
      try {
        neto = precioConDescuento(bruto, dto);
      } catch (e) {
        throw new DomainError('VALIDACION', (e as Error).message, { campo: 'descuentoPct' });
      }
    }
    if (!neto)
      return {
        precioBruto: bruto,
        descuentoPct: dto,
        precioNetoCompra: null,
        ivaPct: v.iva !== null && v.iva !== undefined ? String(v.iva) : null,
        rePct: null,
        precioCoste: null,
      };
    const p = calcularPrecioCoste(neto, v.iva ?? null, this.d.rules.bundle.precios, {
      conRecargo: regimen !== 'nacional',
    });
    return {
      precioBruto: bruto,
      descuentoPct: dto,
      precioNetoCompra: neto,
      ivaPct: p.ivaPct.toString(),
      rePct: p.rePct.toString(),
      precioCoste: p.costeAlmacen,
    };
  }

  /**
   * Datos del producto: de un medicamento, SIEMPRE de CIMAVet (principio activo y forma). Si el código nacional
   * no está en CIMAVet se avisa de que no se ha encontrado (se puede registrar como «otro producto»).
   */
  private async datosProducto(tipo: 'medicamento' | 'producto', cn: string | null, nombre: string | null) {
    let datos = {
      nregistro: null as string | null,
      nombre,
      pa: null as string | null,
      forma: null as string | null,
      origen: 'manual' as 'cimavet' | 'manual',
    };
    let siwebVariantId: number | null = null;
    if (tipo === 'medicamento' && cn) {
      const pres = await this.med.presentacion(cn);
      const m = pres ? await this.med.info(pres.nregistro) : null;
      if (!pres || !m) {
        if (!nombre)
          throw new DomainError(
            'MEDICAMENTO_NO_EN_SISTEMA',
            `No se ha encontrado ningún medicamento con el código nacional ${cn} en CIMAVet. Comprueba el código o regístralo como «otro producto».`,
            { campo: 'cn' },
          );
      } else {
        datos = {
          nregistro: m.nregistro,
          nombre: pres.nombre,
          pa: this.med.textoPrincipiosActivos(m),
          forma: await this.med.nombreMaestra(MAESTRA.FORMAS, m.formaId),
          origen: 'cimavet',
        };
        if (this.d.siweb) {
          try {
            const res = await this.d.siweb.resolver.resolver(cn, {
              nombre: m.nombre,
              labtitular: m.labtitular,
            });
            if (res.estado === 'MAPEADO') siwebVariantId = res.variantes[0]?.variantId ?? null;
          } catch {
            // Siweb360 no responde: la línea quedará PENDIENTE_ALTA_SIWEB al finalizar y se podrá mapear después.
          }
        }
      }
    }
    const nombreFinal = datos.nombre;
    if (!nombreFinal)
      throw new DomainError(
        'VALIDACION',
        tipo === 'medicamento'
          ? 'Elige el medicamento (búscalo por nombre o escanea su código)'
          : 'Indica el nombre del producto',
        { campo: tipo === 'medicamento' ? 'cn' : 'nombre' },
      );
    return { datos: { ...datos, nombre: nombreFinal }, siwebVariantId };
  }

  /**
   * Modifica una línea mientras la recepción está abierta (después de finalizar, las líneas no se modifican:
   * las correcciones son contramovimientos). Queda auditado qué campos cambian.
   */
  async editarLinea(
    id: string,
    lineaId: string,
    b: {
      cn?: string | null | undefined;
      nombre?: string | null | undefined;
      lote?: string | null | undefined;
      caducidad?: string | null | undefined;
      unidades?: number | undefined;
      precioNetoCompra?: string | null | undefined;
      ivaPct?: number | null | undefined;
      ivaOrigen?: 'documento' | 'manual' | undefined;
      gtin?: string | null | undefined;
      precioBruto?: string | null | undefined;
      descuentoPct?: number | null | undefined;
      actualizarStock?: boolean | undefined;
      actualizarPrecio?: boolean | undefined;
      /** Variante de Siweb360 elegida para esta línea (tras relacionar el CN con su SKU). */
      siwebVariantId?: number | null | undefined;
    },
    c: ContextoPeticion,
  ) {
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO');
    if (r.estado !== 'ABIERTA') throw new DomainError('RECEPCION_NO_EDITABLE');
    const [l] = await this.d.db
      .select()
      .from(recepcionLinea)
      .where(and(eq(recepcionLinea.id, lineaId), eq(recepcionLinea.recepcionId, id)));
    if (!l) throw new DomainError('NO_ENCONTRADO');
    const lote = b.lote !== undefined ? b.lote : l.lote;
    const caducidad = b.caducidad !== undefined ? b.caducidad : l.caducidad;
    this.comprobarCaducidad(caducidad, lote);
    const cn = b.cn !== undefined ? (b.cn ? normalizarCn(b.cn) : null) : l.cn;
    const esProducto = l.tipo === 'producto';
    if (esProducto ? b.siwebVariantId !== undefined : b.gtin !== undefined)
      throw new DomainError(
        'VALIDACION',
        esProducto
          ? 'Elige el SKU de este producto con «Elegir SKU»'
          : 'El código de barras de un medicamento no se modifica',
      );
    const cambiaProducto =
      cn !== l.cn || (b.nombre !== undefined && b.nombre !== l.nombreFarmaco && esProducto);
    const producto = cambiaProducto
      ? await this.datosProducto(
          l.tipo as 'medicamento' | 'producto',
          cn,
          b.nombre ?? (l.tipo === 'producto' ? l.nombreFarmaco : null),
        )
      : null;
    const iva = b.ivaPct !== undefined ? b.ivaPct : l.ivaPct !== null ? Number(l.ivaPct) : null;
    const bruto =
      b.precioBruto !== undefined ? b.precioBruto : b.precioNetoCompra !== undefined ? null : l.precioBruto;
    const dto =
      b.descuentoPct !== undefined
        ? b.descuentoPct
        : b.precioNetoCompra !== undefined
          ? null
          : l.descuentoPct;
    const neto = b.precioNetoCompra !== undefined ? b.precioNetoCompra : l.precioNetoCompra;
    // «Otro producto»: cambiar el nombre conserva el SKU; cambiar el código de barras lo vuelve a buscar.
    const nuevoEan =
      esProducto && b.gtin !== undefined && b.gtin !== l.gtin ? await this.enlacePorEan(b.gtin) : null;
    let imp;
    let ivaNuevo: IvaConRegla | null = null;
    if (esProducto) {
      const actual = this.ivaGuardado(l);
      let elegido: IvaElegido | IvaConRegla = actual;
      if (b.ivaPct === null || (nuevoEan && ['siweb', 'defecto'].includes(actual.origen)))
        elegido = await this.ivaProducto({}, nuevoEan ? nuevoEan.enlace.siwebVariantId : l.siwebVariantId);
      // El formulario reenvía el IVA aunque no cambie: entonces conserva su origen. Corregir el IVA mal leído de un
      // documento sigue contando como del documento.
      if (typeof b.ivaPct === 'number' && b.ivaPct !== actual.ivaPct)
        elegido = await this.ivaProducto(
          { ivaPct: b.ivaPct, ivaOrigen: actual.revisar ? 'documento' : b.ivaOrigen },
          null,
        );
      imp = this.importesProducto(r.regimen, { bruto, descuentoPct: dto, neto }, elegido);
      if ('reglaVersion' in elegido) ivaNuevo = elegido;
    } else imp = this.importes(r.regimen, { bruto, descuentoPct: dto, neto, iva });
    const cambios = {
      lote,
      caducidad,
      unidades: b.unidades ?? l.unidades,
      ...imp,
      actualizarStock: b.actualizarStock ?? l.actualizarStock,
      actualizarPrecio: b.actualizarPrecio ?? l.actualizarPrecio,
      ...(b.siwebVariantId !== undefined ? { siwebVariantId: b.siwebVariantId } : {}),
      ...(producto
        ? {
            cn,
            nregistro: producto.datos.nregistro,
            nombreFarmaco: producto.datos.nombre,
            principioActivoTxt: producto.datos.pa,
            formaTxt: producto.datos.forma,
            origenDatos: producto.datos.origen,
            ...(esProducto ? {} : { siwebVariantId: producto.siwebVariantId }),
          }
        : {}),
      ...(nuevoEan ? { gtin: b.gtin ?? null, ...nuevoEan.enlace } : {}),
    };
    const [u] = await this.d.db.transaction(async (tx) => {
      const res = await tx
        .update(recepcionLinea)
        .set(cambios)
        .where(eq(recepcionLinea.id, lineaId))
        .returning();
      const campos = Object.keys(cambios).filter(
        (k) =>
          String((cambios as Record<string, unknown>)[k] ?? '') !==
          String((l as Record<string, unknown>)[k] ?? ''),
      );
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'recepcion_linea_editar',
        entidad: 'recepcion',
        entidadId: id,
        despues: { linea: l.numero, campos, ...(ivaNuevo ? auditoriaIva(ivaNuevo) : {}) },
        ip: c.ip,
        userAgent: c.userAgent,
      });
      if (nuevoEan)
        await this.auditarEnlaceEan(
          tx,
          id,
          l.numero,
          l.siwebSku,
          nuevoEan.enlace.siwebSku,
          nuevoEan.aviso,
          c,
        );
      return res;
    });
    return { linea: u!, ...(nuevoEan?.aviso ? { aviso: nuevoEan.aviso } : {}) };
  }

  async eliminarLinea(id: string, lineaId: string) {
    const [r] = await this.d.db.select().from(recepcion).where(eq(recepcion.id, id));
    if (!r || r.estado !== 'ABIERTA') throw new DomainError('RECEPCION_NO_EDITABLE');
    await this.d.db
      .delete(recepcionLinea)
      .where(and(eq(recepcionLinea.id, lineaId), eq(recepcionLinea.recepcionId, id)));
  }

  /**
   * Anula una línea de una recepción finalizada con un contramovimiento por todas sus unidades. La línea se conserva,
   * pero deja de contar como entrada. Solo si no movió stock en Siweb360: si lo movió, haría falta además una salida,
   * que esta app no escribe. Lo que tuviera en cola (costes) ya no se envía.
   */
  async anularLinea(id: string, lineaId: string, motivoBruto: string, c: ContextoPeticion) {
    const motivo = motivoBruto.trim();
    if (motivo.length < 5)
      throw new DomainError('VALIDACION', 'Indica por qué se anula la línea (5 caracteres como mínimo)', {
        campo: 'motivo',
      });
    await this.d.db.transaction(async (tx) => {
      const [l] = await tx
        .select()
        .from(recepcionLinea)
        .where(and(eq(recepcionLinea.id, lineaId), eq(recepcionLinea.recepcionId, id)))
        .for('update');
      if (!l) throw new DomainError('NO_ENCONTRADO');
      const [r] = await tx.select().from(recepcion).where(eq(recepcion.id, id));
      if (!r || r.estado === 'DESCARTADA')
        throw new DomainError('RECEPCION_NO_EDITABLE', 'La recepción está descartada');
      if (r.estado === 'ABIERTA')
        throw new DomainError('VALIDACION', 'La recepción está abierta: quita la línea directamente');
      if (l.estado === LINEA_ANULADA) throw new DomainError('CONFLICTO', 'La línea ya está anulada');
      const [vinculo] = await tx
        .select({ id: movimientoJustificacion.id })
        .from(movimientoJustificacion)
        .where(
          and(
            eq(movimientoJustificacion.recepcionLineaId, lineaId),
            sql`not exists (select 1 from movimiento_justificacion s where s.sustituye_a = ${movimientoJustificacion.id})`,
          ),
        )
        .limit(1);
      if (vinculo || ['ENCOLADA', 'SINCRONIZADA', 'ERROR'].includes(l.estado))
        throw new DomainError(
          'CONFLICTO',
          'Esta línea tiene una entrada de stock en Siweb360, enviada o en curso: no se puede anular desde aquí',
        );
      await tx
        .insert(recepcionAjuste)
        .values({ recepcionLineaId: lineaId, unidades: -l.unidades, motivo, empleado: c.usuario.id });
      await tx.update(recepcionLinea).set({ estado: LINEA_ANULADA }).where(eq(recepcionLinea.id, lineaId));
      await tx
        .update(outbox)
        .set({ status: 'superseded', nextAttemptAt: null })
        .where(
          and(
            eq(outbox.entidad, 'recepcion_linea'),
            eq(outbox.entidadId, lineaId),
            inArray(outbox.status, ['pending', 'needs_supplier', 'failed']),
            isNull(outbox.lockedAt),
          ),
        );
      if (l.estado === 'PENDIENTE_ALTA_SIWEB') await this.d.siweb?.outbox.recalcularRecepcion(tx, id);
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'recepcion_linea_anular',
        entidad: 'recepcion_linea',
        entidadId: lineaId,
        antes: { estado: l.estado },
        despues: { estado: LINEA_ANULADA, recepcionId: id, numero: l.numero, unidades: -l.unidades, motivo },
        ip: c.ip,
        userAgent: c.userAgent,
      });
    });
    return this.detalle(id);
  }

  /**
   * Finaliza: valida completitud, bloquea la edición y encola los ajustes de stock en el outbox si la
   * política lo permite (SIWEB_STOCK_WRITE_MODE). Avisa de pedidos pendientes de esos CN.
   */
  async finalizar(id: string, c: ContextoPeticion) {
    const det = await this.detalle(id);
    if (det.estado !== 'ABIERTA') throw new DomainError('RECEPCION_NO_EDITABLE');
    if (!det.lineas.length) throw new DomainError('RECEPCION_INCOMPLETA', 'La recepción no tiene líneas');
    const incompletas = det.lineas.filter((l) => l.faltan.length);
    if (incompletas.length)
      throw new DomainError('RECEPCION_INCOMPLETA', undefined, {
        lineas: incompletas.map((l) => ({ numero: l.numero, faltan: l.faltan })),
      });
    const revision = await this.revisarProductos(det.lineas);
    const res = await this.d.db.transaction(async (tx) => {
      // Solo si sigue abierta: un doble envío no vuelve a encolar ni devuelve las líneas sincronizadas a ENCOLADA.
      const [abierta] = await tx
        .update(recepcion)
        .set({
          estado: 'FINALIZADA',
          finalizadaAt: new Date(this.d.clock.now().epochMilliseconds),
          productosSiweb: true,
        })
        .where(and(eq(recepcion.id, id), eq(recepcion.estado, 'ABIERTA')))
        .returning({ id: recepcion.id });
      if (!abierta) throw new DomainError('RECEPCION_NO_EDITABLE');
      const enc = this.d.siweb
        ? await this.d.siweb.outbox.encolarRecepcion(tx, id)
        : { encoladas: 0, pendientesAlta: 0, escrituraDesactivada: true };
      await revision.guardar(tx, c.usuario.id);
      if (!this.d.siweb)
        await tx.update(recepcion).set({ syncEstado: 'ESCRITURA_DESACTIVADA' }).where(eq(recepcion.id, id));
      const cns = det.lineas.map((l) => l.cn).filter((x): x is string => !!x);
      const pedidos = cns.length
        ? await tx
            .update(pedidoPendiente)
            .set({ estado: 'recibido' })
            .where(and(inArray(pedidoPendiente.cn, cns), eq(pedidoPendiente.estado, 'pendiente')))
            .returning({ id: pedidoPendiente.id })
        : [];
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'recepcion_finalizar',
        entidad: 'recepcion',
        entidadId: id,
        despues: {
          lineas: det.lineas.length,
          ...enc,
          pedidosRecibidos: pedidos.length,
          ...(revision.ivaEnConflicto.length ? { ivaEnConflicto: revision.ivaEnConflicto } : {}),
        },
        ip: c.ip,
        userAgent: c.userAgent,
      });
      return { ...enc, pedidosRecibidos: pedidos.length, ivaEnConflicto: revision.ivaEnConflicto };
    });
    // Disparo inmediato del dispatcher (sin bloquear la respuesta).
    if (this.d.siweb && !res.escrituraDesactivada) void this.d.siweb.outbox.despachar().catch(() => {});
    return res;
  }
}
