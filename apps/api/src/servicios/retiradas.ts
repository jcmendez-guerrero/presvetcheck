import { and, asc, desc, eq, exists, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { ESTADO_SUPERADO } from '@mmx/siweb';
import {
  OPERACION_RETIRADA,
  appendAudit,
  cimavetMedicamento,
  cimavetPresentacion,
  distribuidor,
  entradaImportada,
  estadosLineasRetirada,
  importacion,
  dispensacion,
  movimientoJustificacion,
  outbox,
  recepcion,
  recepcionLinea,
  lineaVigente,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  siwebMovimiento,
  unidadesVinculadas,
  type DbOrTx,
} from '@mmx/db';
import { hoy, normalizarCaducidad, numeroRetirada, taparDnis, validarRetirada } from '@mmx/domain';
import { textoSinDni } from '@mmx/reports';
import {
  DomainError,
  MAX_RETIRADAS_LISTA,
  claveLote,
  diaMadrid,
  normalizeText,
  type AvisoStockRetirada,
  type CrearRetiradaBody,
  type CrearRetiradaResponse,
  type EscrituraStockRetirada,
  type EstadoLineaRetirada,
  type LineaRetiradaBody,
  type ListaRetiradasQuery,
  type LotesRetiradaResponse,
  type MotivoRetirada,
  type ProveedorConocido,
  type RecordatorioStock,
  type RetiradaResponse,
  type RetiradaResumen,
} from '@mmx/shared';
import { ahoraDe, type AppDeps } from '../deps';
import type { ContextoPeticion } from './recetas';

/**
 * Retiradas de medicamentos con albarán (specs/018). Todo es de solo inserción: confirmar numera e inserta, anular
 * añade una fila. La salida en Siweb360 de las líneas marcadas la encola el outbox (constitución 1.2.0).
 */

/** Bloqueo de la numeración (pg_advisory_xact_lock). */
const BLOQUEO_NUMERACION = 7210018;

interface Presentacion {
  cn: string;
  nombre: string;
  nregistro: string;
  psicotropo: boolean;
  labtitular: string | null;
  nombreMedicamento: string;
}

interface LoteConocido {
  lote: string;
  caducidad: string;
  proveedores: ProveedorConocido[];
}

/** Línea lista para guardar: lo que el servidor calcula o comprueba, nunca lo que diga el cliente. */
export interface LineaPreparada {
  cn: string;
  nregistro: string;
  nombre: string;
  lote: string;
  caducidad: string;
  unidades: number;
  motivo: MotivoRetirada;
  referenciaAlerta: string | null;
  nota: string | null;
  distribuidorId: string | null;
  proveedorTexto: string | null;
  origenDatos: 'entradas' | 'manual';
  actualizarStock: boolean;
  devueltoPorCliente: boolean;
  avisoStock: AvisoStockRetirada | null;
  stockLeido: number | null;
}

export class RetiradasService {
  constructor(private readonly d: AppDeps) {}

  /** Presentación de CIMAVet por código nacional (también las dadas de baja). */
  async presentacion(cn: string, db: DbOrTx = this.d.db): Promise<Presentacion> {
    const [p] = await db
      .select({
        cn: cimavetPresentacion.cn,
        nombre: cimavetPresentacion.nombre,
        nregistro: cimavetPresentacion.nregistro,
        psicotropo: cimavetMedicamento.psicotropo,
        labtitular: cimavetMedicamento.labtitular,
        nombreMedicamento: cimavetMedicamento.nombre,
      })
      .from(cimavetPresentacion)
      .innerJoin(cimavetMedicamento, eq(cimavetMedicamento.nregistro, cimavetPresentacion.nregistro))
      .where(eq(cimavetPresentacion.cn, cn.trim()));
    if (!p) throw new DomainError('RETIRADA_CN_DESCONOCIDO');
    return { ...p, psicotropo: p.psicotropo === true };
  }

  /**
   * Lotes de un CN en el registro de entradas: recepciones finalizadas y entradas importadas vigentes, con su
   * caducidad y sus proveedores (R7).
   */
  async lotesConocidos(cn: string, db: DbOrTx = this.d.db): Promise<Map<string, LoteConocido>> {
    const propias = await db
      .select({
        lote: recepcionLinea.lote,
        caducidad: recepcionLinea.caducidad,
        distribuidorId: distribuidor.id,
        nombre: distribuidor.nombre,
      })
      .from(recepcionLinea)
      .innerJoin(recepcion, eq(recepcion.id, recepcionLinea.recepcionId))
      .innerJoin(distribuidor, eq(distribuidor.id, recepcion.distribuidorId))
      .where(
        and(
          eq(recepcionLinea.cn, cn),
          eq(recepcionLinea.tipo, 'medicamento'),
          lineaVigente,
          inArray(recepcion.estado, ['FINALIZADA', 'SINCRONIZADA', 'ERROR_SINCRONIZACION']),
        ),
      )
      .orderBy(desc(recepcion.finalizadaAt));
    const importadas = await db
      .select({
        lote: entradaImportada.lote,
        caducidad: entradaImportada.caducidad,
        nombre: entradaImportada.distribuidor,
      })
      .from(entradaImportada)
      .innerJoin(importacion, eq(importacion.id, entradaImportada.importacionId))
      .where(and(eq(entradaImportada.cn, cn), sql`${importacion.anuladaAt} is null`))
      .orderBy(desc(entradaImportada.fecha));
    // Un proveedor importado con el mismo nombre que un distribuidor de la app se trata como ese distribuidor.
    const dists = await db.select({ id: distribuidor.id, nombre: distribuidor.nombre }).from(distribuidor);
    const porNombre = new Map(dists.map((x) => [normalizeText(x.nombre), x.id]));
    const r = new Map<string, LoteConocido>();
    const anadir = (lote: string | null, caducidad: string | null, prov: ProveedorConocido) => {
      if (!lote?.trim() || !caducidad) return;
      const k = claveLote(lote);
      const e = r.get(k) ?? { lote: lote.trim(), caducidad, proveedores: [] };
      const clave = (p: ProveedorConocido) => p.id ?? normalizeText(p.nombre);
      if (!e.proveedores.some((p) => clave(p) === clave(prov))) e.proveedores.push(prov);
      r.set(k, e);
    };
    for (const p of propias) anadir(p.lote, p.caducidad, { id: p.distribuidorId, nombre: p.nombre });
    for (const p of importadas) {
      const nombre = p.nombre.trim();
      anadir(p.lote, p.caducidad, { id: porNombre.get(normalizeText(nombre)) ?? null, nombre });
    }
    return r;
  }

  /** Stock por lote en Siweb360; null si no se ha podido consultar (R8). */
  private async stockPorLote(p: Presentacion): Promise<Map<string, number> | null> {
    try {
      const s = await this.d.stock.lotes(p.cn, { nombre: p.nombreMedicamento, labtitular: p.labtitular });
      if (s.estado !== 'OK') return null;
      const m = new Map<string, number>();
      for (const l of s.lotes) {
        if (!l.lote) continue;
        const k = claveLote(l.lote);
        m.set(k, (m.get(k) ?? 0) + (l.disponible ?? 0));
      }
      return m;
    } catch {
      return null;
    }
  }

  /** Relleno de una línea: nombre CIMAVet, lotes del registro de entradas y stock de Siweb360. */
  async lotes(cn: string): Promise<LotesRetiradaResponse> {
    const p = await this.presentacion(cn);
    const [conocidos, stock] = await Promise.all([this.lotesConocidos(p.cn), this.stockPorLote(p)]);
    return {
      cn: p.cn,
      nombre: p.nombre,
      psicotropo: p.psicotropo,
      lotes: [...conocidos.values()],
      stock: stock ? [...stock.entries()].map(([lote, unidades]) => ({ lote, unidades })) : null,
    };
  }

  /**
   * Comprueba y completa las líneas del cliente: nombre y nregistro de CIMAVet, caducidad normalizada, proveedor
   * existente, origen de los datos y aviso de stock. `conStock: false` en importaciones (no se consulta Siweb360).
   */
  async prepararLineas(
    entrada: LineaRetiradaBody[],
    o: { conStock: boolean } = { conStock: true },
  ): Promise<LineaPreparada[]> {
    const pres = new Map<string, Presentacion>();
    const conocidos = new Map<string, Map<string, LoteConocido>>();
    const stock = new Map<string, Map<string, number> | null>();
    const todos = await this.d.db
      .select({ id: distribuidor.id, nombre: distribuidor.nombre })
      .from(distribuidor);
    const dists = new Set(todos.map((x) => x.id));
    // Un nombre escrito a mano que ya es un proveedor de la app se guarda como ese proveedor (FR-005).
    const porNombre = new Map(todos.map((x) => [normalizeText(x.nombre), x.id]));
    const lineas = entrada.map((l): LineaRetiradaBody => {
      const id =
        l.proveedor && 'texto' in l.proveedor ? porNombre.get(normalizeText(l.proveedor.texto)) : undefined;
      return id ? { ...l, proveedor: { distribuidorId: id } } : l;
    });
    validarRetirada(lineas);
    const r: LineaPreparada[] = [];
    for (const l of lineas) {
      const cn = l.cn.trim();
      if (!pres.has(cn)) {
        const p = await this.presentacion(cn);
        pres.set(cn, p);
        conocidos.set(cn, await this.lotesConocidos(cn));
        if (o.conStock) stock.set(cn, await this.stockPorLote(p));
      }
      const p = pres.get(cn)!;
      const caducidad = normalizarCaducidad(l.caducidad);
      if (!caducidad) throw new DomainError('VALIDACION', 'Caducidad no válida');
      const prov = l.proveedor;
      if (prov && 'distribuidorId' in prov && !dists.has(prov.distribuidorId))
        throw new DomainError('VALIDACION', 'Proveedor desconocido');
      const conocido = conocidos.get(cn)!.get(claveLote(l.lote));
      const lecturas = o.conStock ? stock.get(cn) : undefined;
      const disponible = lecturas ? (lecturas.get(claveLote(l.lote)) ?? 0) : null;
      r.push({
        cn,
        nregistro: p.nregistro,
        nombre: p.nombre,
        lote: l.lote.trim(),
        caducidad,
        unidades: l.unidades,
        motivo: l.motivo,
        referenciaAlerta: l.referenciaAlerta ?? null,
        nota: l.nota ?? null,
        distribuidorId: prov && 'distribuidorId' in prov ? prov.distribuidorId : null,
        proveedorTexto: prov && 'texto' in prov ? prov.texto.trim() : null,
        origenDatos: conocido && conocido.caducidad === caducidad ? 'entradas' : 'manual',
        actualizarStock: l.actualizarStock,
        devueltoPorCliente: l.devueltoPorCliente,
        avisoStock: !o.conStock
          ? null
          : lecturas === null
            ? 'STOCK_NO_CONSULTADO'
            : disponible !== null && disponible < l.unidades
              ? 'STOCK_INSUFICIENTE'
              : null,
        stockLeido: disponible,
      });
    }
    return r;
  }

  /**
   * Posiciones de las líneas «Lo devolvió un cliente» sin una devolución confirmada, de ese medicamento y lote, que las
   * cubra y no se haya retirado ya (specs/030). Si Siweb360 no dio el lote, vale el de la dispensación.
   */
  async devolucionesSinCubrir(
    lineas: { cn: string; lote: string; unidades: number; devueltoPorCliente: boolean }[],
    db: DbOrTx = this.d.db,
  ): Promise<Set<number>> {
    const cns = [...new Set(lineas.filter((l) => l.devueltoPorCliente).map((l) => l.cn))];
    const sinCubrir = new Set<number>();
    if (!cns.length) return sinCubrir;
    const cnMov = sql<string>`left(trim(${siwebMovimiento.cn}), 6)`;
    const [devueltas, retiradas] = await Promise.all([
      db
        .select({
          cn: cnMov,
          lote: sql<
            string | null
          >`coalesce(nullif(trim(${siwebMovimiento.batchNumber}), ''), ${dispensacion.lote})`,
          unidades: siwebMovimiento.quantity,
        })
        .from(movimientoJustificacion)
        .innerJoin(siwebMovimiento, eq(siwebMovimiento.id, movimientoJustificacion.movimientoId))
        .leftJoin(dispensacion, eq(dispensacion.id, movimientoJustificacion.dispensacionId))
        .where(
          and(
            eq(movimientoJustificacion.tipo, 'MOTIVO'),
            eq(movimientoJustificacion.motivo, 'DEVOLUCION_CLIENTE'),
            inArray(cnMov, cns),
            sql`not exists (select 1 from movimiento_justificacion s where s.sustituye_a = ${movimientoJustificacion.id})`,
          ),
        ),
      db
        .select({ cn: retiradaLinea.cn, lote: retiradaLinea.lote, unidades: retiradaLinea.unidades })
        .from(retiradaLinea)
        .leftJoin(retiradaAnulacion, eq(retiradaAnulacion.retiradaId, retiradaLinea.retiradaId))
        .where(
          and(
            eq(retiradaLinea.devueltoPorCliente, true),
            inArray(retiradaLinea.cn, cns),
            isNull(retiradaAnulacion.id),
          ),
        ),
    ]);
    const quedan = new Map<string, number>();
    const sumar = (x: { cn: string; lote: string | null; unidades: number }, signo: 1 | -1) => {
      const k = `${x.cn}|${claveLote(x.lote ?? '')}`;
      const n = (quedan.get(k) ?? 0) + signo * x.unidades;
      quedan.set(k, n);
      return n;
    };
    for (const x of devueltas) sumar(x, 1);
    for (const x of retiradas) sumar(x, -1);
    lineas.forEach((l, i) => {
      if (l.devueltoPorCliente && sumar(l, -1) < 0) sinCubrir.add(i);
    });
    return sinCubrir;
  }

  /**
   * Numera (sin huecos: bloqueo + máximo del año en Europe/Madrid, R2) e inserta cabecera y líneas. Llamar dentro
   * de una transacción: si falla, no queda número gastado.
   */
  async insertar(
    tx: DbOrTx,
    a: {
      fecha: string;
      nota: string | null;
      importacionId: string | null;
      actor: string;
      ahora: Date;
      lineas: LineaPreparada[];
    },
  ): Promise<{ id: string; numero: string; lineaIds: string[] }> {
    await tx.execute(sql`select pg_advisory_xact_lock(${BLOQUEO_NUMERACION})`);
    // Con el bloqueo: dos retiradas a la vez no usan la misma devolución.
    if ((await this.devolucionesSinCubrir(a.lineas, tx)).size)
      throw new DomainError('DEVOLUCION_CLIENTE_NO_ENCONTRADA');
    // El año en que se confirma o importa, no el de la fecha de la retirada (spec, Assumptions).
    const anio = Number(diaMadrid(a.ahora).slice(0, 4));
    const [ult] = await tx
      .select({ max: sql<number | null>`max(${retirada.secuencia})` })
      .from(retirada)
      .where(eq(retirada.anio, anio));
    const secuencia = Number(ult?.max ?? 0) + 1;
    const numero = numeroRetirada(anio, secuencia);
    const [cab] = await tx
      .insert(retirada)
      .values({
        anio,
        secuencia,
        numero,
        fecha: a.fecha,
        nota: a.nota,
        importacionId: a.importacionId,
        creadaPor: a.actor,
        confirmadaAt: a.ahora,
      })
      .returning({ id: retirada.id });
    const ins = await tx
      .insert(retiradaLinea)
      .values(a.lineas.map((l, i) => ({ ...l, retiradaId: cab!.id, numero: i + 1 })))
      .returning({ id: retiradaLinea.id, numero: retiradaLinea.numero });
    return {
      id: cab!.id,
      numero,
      lineaIds: ins.sort((x, y) => x.numero - y.numero).map((x) => x.id),
    };
  }

  /** Confirma una retirada: valida, numera, guarda, audita y encola la salida de las líneas marcadas. */
  async confirmar(b: CrearRetiradaBody, c: ContextoPeticion): Promise<CrearRetiradaResponse> {
    const lineas = await this.prepararLineas(b.lineas);
    const ahora = ahoraDe(this.d);
    const modoRetiradas = this.d.config.SIWEB_STOCK_WRITE_MODE === 'entries_and_withdrawals';
    const res = await this.d.db.transaction(async (tx) => {
      const r = await this.insertar(tx, {
        fecha: hoy(this.d.clock),
        nota: b.nota ?? null,
        importacionId: null,
        actor: c.usuario.id,
        ahora,
        lineas,
      });
      let noEncoladas = new Set(r.lineaIds.filter((_, i) => lineas[i]!.actualizarStock));
      let encoladas = 0;
      if (noEncoladas.size && modoRetiradas && this.d.siweb) {
        const e = await this.d.siweb.outbox.encolarRetirada(tx, r.id);
        encoladas = e.encoladas;
        noEncoladas = new Set(e.noEncoladas);
      }
      const escrituraStock: EscrituraStockRetirada = !lineas.some((l) => l.actualizarStock)
        ? 'no_marcada'
        : encoladas > 0
          ? 'encolada'
          : 'desactivada';
      // Recordatorio para dar la salida a mano: líneas desmarcadas o que no se han podido encolar.
      const recordatorios: RecordatorioStock[] = lineas
        .filter((l, i) => !l.actualizarStock || noEncoladas.has(r.lineaIds[i]!))
        .map((l) => ({ cn: l.cn, lote: l.lote, unidades: l.unidades }));
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'retirada_confirmar',
        entidad: 'retirada',
        entidadId: r.id,
        despues: {
          numero: r.numero,
          lineas: lineas.map((l) => ({
            cn: l.cn,
            lote: l.lote,
            unidades: l.unidades,
            motivo: l.motivo,
            actualizarStock: l.actualizarStock,
            devueltoPorCliente: l.devueltoPorCliente,
            avisoStock: l.avisoStock,
          })),
          escrituraStock,
          encoladas,
        },
        ip: c.ip,
        userAgent: c.userAgent,
        at: ahora,
      });
      return { id: r.id, numero: r.numero, escrituraStock, recordatorios };
    });
    if (res.escrituraStock === 'encolada') void this.d.siweb?.outbox.despachar().catch(() => {});
    return res;
  }

  /**
   * Anula una retirada entera con motivo (una fila nueva, nunca se edita). No escribe stock: devuelve las líneas
   * cuya salida escribió (o va a escribir) la app, para recordar que hay que dar la entrada a mano.
   */
  async anular(
    id: string,
    motivo: string,
    c: ContextoPeticion,
    o: { tx?: DbOrTx; importacionId?: string } = {},
  ): Promise<{ recordatorios: RecordatorioStock[] }> {
    const run = async (tx: DbOrTx) => {
      const [r] = await tx.select({ id: retirada.id }).from(retirada).where(eq(retirada.id, id));
      if (!r) throw new DomainError('NO_ENCONTRADO', 'Retirada no encontrada');
      const [ya] = await tx
        .select({ id: retiradaAnulacion.id })
        .from(retiradaAnulacion)
        .where(eq(retiradaAnulacion.retiradaId, id));
      if (ya) throw new DomainError('RETIRADA_YA_ANULADA');
      const ahora = ahoraDe(this.d);
      await tx.insert(retiradaAnulacion).values({
        retiradaId: id,
        motivo,
        actor: c.usuario.id,
        at: ahora,
        importacionId: o.importacionId ?? null,
      });
      const lineas = await tx.select().from(retiradaLinea).where(eq(retiradaLinea.retiradaId, id));
      // Una salida aún en cola (sin bloquear por el despachador) ya no se envía: la retirada está anulada.
      const descartadas = lineas.length
        ? await tx
            .update(outbox)
            .set({ status: ESTADO_SUPERADO })
            .where(
              and(
                eq(outbox.operation, OPERACION_RETIRADA),
                inArray(
                  outbox.entidadId,
                  lineas.map((l) => l.id),
                ),
                eq(outbox.status, 'pending'),
                isNull(outbox.lockedAt),
              ),
            )
            .returning({ id: outbox.id })
        : [];
      const escritas = lineas.length
        ? await tx
            .select({ id: outbox.entidadId })
            .from(outbox)
            .where(
              and(
                eq(outbox.operation, OPERACION_RETIRADA),
                inArray(
                  outbox.entidadId,
                  lineas.map((l) => l.id),
                ),
                inArray(outbox.status, ['pending', 'sent', 'needs_reconciliation', 'resolved_manually']),
              ),
            )
        : [];
      const ids = new Set(escritas.map((e) => e.id));
      // También las dadas a mano que ya constan en Siweb360, con las unidades que constan.
      const aMano = await unidadesVinculadas(
        tx,
        lineas.map((l) => l.id),
      );
      const recordatorios = lineas
        .filter((l) => ids.has(l.id) || aMano.has(l.id))
        .sort((a, b) => a.numero - b.numero)
        .map((l) => ({
          cn: l.cn,
          lote: l.lote,
          unidades: ids.has(l.id) ? l.unidades : aMano.get(l.id)!.vinculadas,
        }));
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'retirada_anular',
        entidad: 'retirada',
        entidadId: id,
        despues: {
          motivo,
          importacionId: o.importacionId ?? null,
          recordatorios: recordatorios.length,
          salidasDescartadas: descartadas.map((d) => d.id),
        },
        ip: c.ip,
        userAgent: c.userAgent,
        at: ahora,
      });
      return { recordatorios };
    };
    try {
      return o.tx ? await run(o.tx) : await this.d.db.transaction(run);
    } catch (e) {
      // Dos anulaciones a la vez: la segunda choca con la restricción única.
      if (!(e instanceof DomainError) && /retirada_anulacion_retirada_id_unique/.test(cadena(e)))
        throw new DomainError('RETIRADA_YA_ANULADA');
      throw e;
    }
  }

  /** Proveedores de la app para elegir en una línea (FR-005): todos, no solo los del lote. */
  proveedores(): Promise<{ id: string; nombre: string }[]> {
    return this.d.db
      .select({ id: distribuidor.id, nombre: distribuidor.nombre })
      .from(distribuidor)
      .orderBy(asc(distribuidor.nombre));
  }

  /** Cabecera, líneas (con su estado frente a Siweb360) y anulación: lo que pinta el albarán. */
  async detalle(id: string): Promise<RetiradaResponse> {
    const [r] = await this.d.db.select().from(retirada).where(eq(retirada.id, id));
    if (!r) throw new DomainError('NO_ENCONTRADO', 'Retirada no encontrada');
    const [an] = await this.d.db.select().from(retiradaAnulacion).where(eq(retiradaAnulacion.retiradaId, id));
    const lineas = await this.d.db
      .select({ l: retiradaLinea, dist: distribuidor.nombre })
      .from(retiradaLinea)
      .leftJoin(distribuidor, eq(distribuidor.id, retiradaLinea.distribuidorId))
      .where(eq(retiradaLinea.retiradaId, id))
      .orderBy(asc(retiradaLinea.numero));
    const estados = await estadosLineasRetirada(
      this.d.db,
      lineas.map(({ l }) => ({
        id: l.id,
        confirmadaAt: r.confirmadaAt,
        importada: r.importacionId !== null,
      })),
      ahoraDe(this.d),
      this.d.config.WITHDRAWAL_LINK_WINDOW_DAYS,
    );
    const estadoDe = (lineaId: string): EstadoLineaRetirada => {
      const e = estados.get(lineaId) ?? 'en_plazo';
      // Anulada: ya no hay ninguna salida que dar ni que esperar.
      return an && (e === 'pendiente' || e === 'en_plazo') ? 'anulada' : e;
    };
    return {
      id: r.id,
      numero: r.numero,
      fecha: r.fecha,
      nota: textoSinDni(r.nota),
      creadaPor: r.creadaPor,
      confirmadaAt: r.confirmadaAt.toISOString(),
      importada: r.importacionId !== null,
      estado: an ? 'anulada' : 'vigente',
      anulacion: an ? { motivo: taparDnis(an.motivo), actor: an.actor, at: an.at.toISOString() } : null,
      lineas: lineas.map(({ l, dist }) => ({
        numero: l.numero,
        cn: l.cn,
        nombre: l.nombre,
        lote: l.lote,
        caducidad: l.caducidad,
        unidades: l.unidades,
        motivo: l.motivo as MotivoRetirada,
        referenciaAlerta: textoSinDni(l.referenciaAlerta),
        nota: textoSinDni(l.nota),
        proveedor: dist ?? l.proveedorTexto,
        origenDatos: l.origenDatos as 'entradas' | 'manual',
        actualizarStock: l.actualizarStock,
        avisoStock: l.avisoStock as AvisoStockRetirada | null,
        stockLeido: l.stockLeido,
        estado: estadoDe(l.id),
      })),
    };
  }

  /** Lista con filtros (fechas, motivo, proveedor, código nacional y lote) y estado resumido. */
  async listar(q: ListaRetiradasQuery): Promise<RetiradaResumen[]> {
    // Una misma línea tiene que cumplir todos los filtros; van en la consulta para que el límite no oculte las antiguas.
    const porLinea = [
      ...(q.motivo ? [eq(retiradaLinea.motivo, q.motivo)] : []),
      ...(q.cn ? [eq(retiradaLinea.cn, q.cn)] : []),
      ...(q.lote ? [sql`lower(trim(${retiradaLinea.lote})) = ${claveLote(q.lote)}::text`] : []),
      ...(q.proveedor
        ? [
            sql`position(${q.proveedor.toLowerCase()}::text in lower(coalesce(${distribuidor.nombre}, ${retiradaLinea.proveedorTexto}))) > 0`,
          ]
        : []),
    ];
    const cabeceras = await this.d.db
      .select()
      .from(retirada)
      .where(
        and(
          ...(q.desde ? [gte(retirada.fecha, q.desde)] : []),
          ...(q.hasta ? [lte(retirada.fecha, q.hasta)] : []),
          ...(porLinea.length
            ? [
                exists(
                  this.d.db
                    .select({ x: sql`1` })
                    .from(retiradaLinea)
                    .leftJoin(distribuidor, eq(distribuidor.id, retiradaLinea.distribuidorId))
                    .where(and(eq(retiradaLinea.retiradaId, retirada.id), ...porLinea)),
                ),
              ]
            : []),
        ),
      )
      .orderBy(desc(retirada.fecha), desc(retirada.secuencia))
      .limit(MAX_RETIRADAS_LISTA);
    if (!cabeceras.length) return [];
    const ids = cabeceras.map((c) => c.id);
    const lineas = await this.d.db
      .select({ l: retiradaLinea, dist: distribuidor.nombre })
      .from(retiradaLinea)
      .leftJoin(distribuidor, eq(distribuidor.id, retiradaLinea.distribuidorId))
      .where(inArray(retiradaLinea.retiradaId, ids));
    const anuladas = new Set(
      (
        await this.d.db
          .select({ id: retiradaAnulacion.retiradaId })
          .from(retiradaAnulacion)
          .where(inArray(retiradaAnulacion.retiradaId, ids))
      ).map((a) => a.id),
    );
    const porId = new Map(cabeceras.map((c) => [c.id, c]));
    const estados = await estadosLineasRetirada(
      this.d.db,
      lineas.map(({ l }) => {
        const c = porId.get(l.retiradaId)!;
        return { id: l.id, confirmadaAt: c.confirmadaAt, importada: c.importacionId !== null };
      }),
      ahoraDe(this.d),
      this.d.config.WITHDRAWAL_LINK_WINDOW_DAYS,
    );
    const res: RetiradaResumen[] = [];
    for (const c of cabeceras) {
      const ls = lineas.filter((x) => x.l.retiradaId === c.id);
      const anulada = anuladas.has(c.id);
      res.push({
        id: c.id,
        numero: c.numero,
        fecha: c.fecha,
        estado: anulada ? 'anulada' : 'vigente',
        pendienteSiweb: !anulada && ls.some(({ l }) => estados.get(l.id) === 'pendiente'),
        importada: c.importacionId !== null,
        lineas: ls.length,
        motivos: [...new Set(ls.map(({ l }) => l.motivo as MotivoRetirada))],
        proveedores: [...new Set(ls.map(({ l, dist }) => dist ?? l.proveedorTexto ?? 'Desconocido'))],
      });
    }
    return res;
  }
}

/** Mensajes de la cadena de `cause` (Drizzle envuelve el error de PostgreSQL). */
function cadena(e: unknown): string {
  const msgs: string[] = [];
  for (let c: unknown = e; c; c = (c as { cause?: unknown }).cause) msgs.push(String((c as Error).message));
  return msgs.join(' | ');
}
