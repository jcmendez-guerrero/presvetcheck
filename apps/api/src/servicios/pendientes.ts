import { and, asc, desc, eq, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import {
  appendAudit,
  cimavetPresentacion,
  discrepancia,
  dispensacion,
  dispensacionVigente,
  enviosPorRevisar,
  lineasRetiradaPendientes,
  pedidoPendiente,
  receta,
  recetaLinea,
  sustitucion,
} from '@mmx/db';
import { DomainError, type DiscrepanciaDto, type EquivalenciaIndicacion } from '@mmx/shared';
import { ahoraDe, type AppDeps } from '../deps';
import type { ContextoPeticion } from './recetas';
import { ConciliacionService } from './conciliacion';
import { NO_DISPENSABLES, cancelarPedidos, entregadoPorLinea, loQueFalta } from './pedidos';
import { ContactosApp } from './contactos';

const DIA = 24 * 3600 * 1000;

const pedidoEn = (...estados: (typeof pedidoPendiente.$inferSelect.estado)[]) => sql<boolean>`exists (
  select 1 from ${pedidoPendiente}
  where ${pedidoPendiente.recetaLineaId} = ${recetaLinea.id} and ${inArray(pedidoPendiente.estado, estados)})`;

/**
 * Línea a la espera de pedido (specs/024). No mira la última decisión: abrir la receta la vuelve a evaluar. Las de
 * alta manual registran entregas pasadas y solo las abre la veterinaria responsable.
 */
const lineaEnEspera = and(
  ne(receta.origen, 'manual'),
  notInArray(recetaLinea.estado, ['DISPENSADA', ...NO_DISPENSABLES]),
  isNull(recetaLinea.esperaDescartadaAt),
  sql`(${recetaLinea.esperaDesde} is not null or ${recetaLinea.estado} = 'PENDIENTE_ENTREGA'
    or ${pedidoEn('pendiente', 'recibido')})`,
);

/** Sustituciones que esperan algún paso. Aprobar la de un medicamento que ya no se va a entregar no hace falta (specs/032). */
const sustitucionEnCurso = or(
  inArray(sustitucion.estado, ['DISPENSADA', 'RECETA_APARTADA']),
  and(
    eq(sustitucion.estado, 'PENDIENTE_AUTORIZACION_PREVIA'),
    sql`not exists (select 1 from ${recetaLinea}
      where ${recetaLinea.id} = ${sustitucion.recetaLineaId} and ${inArray(recetaLinea.estado, NO_DISPENSABLES)})`,
  ),
);

const diaMadrid = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' });

export interface RecetaEnEspera {
  recetaId: string;
  numero: string | null;
  fecha: string;
  entregadaEnParte: boolean;
  haLlegado: boolean;
  lineas: {
    orden: number;
    cn: string | null;
    nombre: string;
    faltanEnvases: number;
    faltanUnidadesForma: number | null;
    situacion: 'recibido' | 'pedido' | 'sin_pedido';
  }[];
}

/**
 * Pendientes de la operativa (SPEC §8.1, §8.9). El farmacéutico garante no usa la app: lo que hace
 * fuera (autorizar, firmar la receta en papel, revisar) lo registra el empleado. Las dispensaciones
 * forzadas y las recetas no conformes le llegan en el reporte semanal.
 */
export class PendientesService {
  constructor(private readonly d: AppDeps) {}

  async listado() {
    const ahora = ahoraDe(this.d).getTime();
    const sust = await this.d.db
      .select()
      .from(sustitucion)
      .where(sustitucionEnCurso)
      .orderBy(sustitucion.createdAt);
    const discrepancias = await this.d.db
      .select()
      .from(discrepancia)
      .where(eq(discrepancia.estado, 'abierta'))
      .orderBy(desc(discrepancia.fecha))
      .limit(100);
    return {
      enEspera: await this.recetasEnEspera(),
      registros: await this.registrosPendientes(),
      sinConciliar: await new ConciliacionService(this.d).pendientes(),
      sustituciones: sust.map((s) => {
        const dias = Math.floor((ahora - s.createdAt.getTime()) / DIA);
        return {
          id: s.id,
          estado: s.estado,
          modo: s.modo,
          cnPrescrito: s.cnPrescrito,
          cnPropuesto: s.cnPropuesto,
          indicacion:
            (s.equivalencia as { equivalencia?: { indicacion?: EquivalenciaIndicacion } }).equivalencia
              ?.indicacion ?? null,
          antiguedadDias: dias,
          // Firma del garante en papel fuera de plazo (SUBSTITUTION_SIGN_MAX_DAYS).
          alerta:
            s.estado !== 'PENDIENTE_AUTORIZACION_PREVIA' && dias > this.d.config.SUBSTITUTION_SIGN_MAX_DAYS,
        };
      }),
      discrepancias: discrepancias as DiscrepanciaDto[],
      // Veterinarios y clínicas por revisar (specs/027): solo el número; se ven en su página.
      contactos: await new ContactosApp(this.d).totalPendientes(),
      // Retiradas sin dar de baja en Siweb360 pasado el plazo de vinculación (specs/018).
      retiradasSiweb: (
        await lineasRetiradaPendientes(this.d.db, ahoraDe(this.d), this.d.config.WITHDRAWAL_LINK_WINDOW_DAYS)
      ).map((l) => ({ ...l, confirmadaAt: l.confirmadaAt.toISOString() })),
    };
  }

  /**
   * Recetas a las que les falta un medicamento por llegar o por entregar (specs/024). Sin límite de filas: una receta
   * que no sale aquí no se encuentra. No lee ningún dato del tutor.
   */
  async recetasEnEspera(): Promise<RecetaEnEspera[]> {
    const lineas = await this.d.db
      .select({
        id: recetaLinea.id,
        recetaId: receta.id,
        numero: receta.numero,
        fechaEmision: receta.fechaEmision,
        createdAt: receta.createdAt,
        orden: recetaLinea.orden,
        cn: recetaLinea.cnPrescrito,
        nombre: cimavetPresentacion.nombre,
        texto: recetaLinea.textoMedicamento,
        cantidadEnvases: recetaLinea.cantidadEnvases,
        unidadesFormaPrescritas: recetaLinea.unidadesFormaPrescritas,
        recibido: pedidoEn('recibido'),
        pedido: pedidoEn('pendiente'),
        entregadaEnParte: sql<boolean>`exists (
          select 1 from ${dispensacion} where ${dispensacion.recetaId} = ${receta.id} and ${dispensacionVigente})`,
      })
      .from(recetaLinea)
      .innerJoin(receta, eq(receta.id, recetaLinea.recetaId))
      .leftJoin(cimavetPresentacion, eq(cimavetPresentacion.cn, recetaLinea.cnPrescrito))
      .where(lineaEnEspera)
      .orderBy(asc(receta.createdAt), asc(receta.id), asc(recetaLinea.orden));
    const entregado = await entregadoPorLinea(
      this.d.db,
      lineas.map((l) => l.id),
    );
    const recetas = new Map<string, RecetaEnEspera>();
    for (const l of lineas) {
      const r = recetas.get(l.recetaId) ?? {
        recetaId: l.recetaId,
        numero: l.numero,
        fecha: l.fechaEmision ?? diaMadrid.format(l.createdAt),
        entregadaEnParte: l.entregadaEnParte,
        haLlegado: false,
        lineas: [],
      };
      recetas.set(l.recetaId, r);
      r.haLlegado ||= l.recibido;
      r.lineas.push({
        orden: l.orden,
        cn: l.cn,
        nombre: l.nombre ?? l.texto ?? 'Medicamento sin identificar',
        ...loQueFalta(l, entregado.get(l.id)),
        situacion: l.recibido ? 'recibido' : l.pedido ? 'pedido' : 'sin_pedido',
      });
    }
    return [...recetas.values()].sort(
      (a, b) => Number(b.haLlegado) - Number(a.haLlegado) || a.fecha.localeCompare(b.fecha),
    );
  }

  /** «Ya no se espera»: la línea sale de la lista y su pedido se cancela. Las entregas no cambian (specs/024). */
  async dejarDeEsperar(recetaId: string, orden: number, c: ContextoPeticion) {
    await this.d.db.transaction(async (tx) => {
      const deLinea = and(eq(recetaLinea.recetaId, recetaId), eq(recetaLinea.orden, orden));
      const [l] = await tx.select().from(recetaLinea).where(deLinea).for('update');
      if (!l) throw new DomainError('NO_ENCONTRADO');
      if (l.esperaDescartadaAt && l.estado !== 'DISPENSADA') return;
      const [espera] = await tx
        .select({ id: recetaLinea.id })
        .from(recetaLinea)
        .innerJoin(receta, eq(receta.id, recetaLinea.recetaId))
        .where(and(deLinea, lineaEnEspera));
      if (!espera) throw new DomainError('CONFLICTO', 'Este medicamento ya no está a la espera de pedido');
      await tx
        .update(recetaLinea)
        .set({ esperaDescartadaAt: ahoraDe(this.d) })
        .where(eq(recetaLinea.id, l.id));
      await cancelarPedidos(tx, l.id, c);
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'espera_descartar',
        entidad: 'receta_linea',
        entidadId: l.id,
        ip: c.ip,
        userAgent: c.userAgent,
      });
    });
    return { ok: true };
  }

  /** Recetas dispensadas con la transcripción para el registro aún pendiente (dispensación ágil). */
  async registrosPendientes() {
    const filas = await this.d.db
      .select({
        id: receta.id,
        numero: receta.numero,
        fecha: receta.primeraDispensacionAt,
        estado: receta.estado,
      })
      .from(receta)
      .where(
        and(
          inArray(receta.estado, ['DISPENSADA', 'DISPENSADA_PARCIAL']),
          isNull(receta.registroCompletadoAt),
          sql`${receta.confirmacion}->>'registroDiferido' = 'true'`,
        ),
      )
      .orderBy(receta.primeraDispensacionAt)
      .limit(200);
    return filas.map((f) => ({ ...f, fecha: f.fecha?.toISOString() ?? null }));
  }

  /** El empleado deja resuelta una discrepancia con una nota (auditada). */
  async resolverDiscrepancia(id: string, nota: string, c: ContextoPeticion) {
    if (nota.trim().length < 10) throw new DomainError('VALIDACION', 'Explica cómo se ha resuelto');
    return this.d.db.transaction(async (tx) => {
      const [r] = await tx
        .update(discrepancia)
        .set({
          estado: 'resuelta',
          resueltaPor: c.usuario.id,
          resueltaAt: ahoraDe(this.d),
          notaResolucion: nota.trim(),
        })
        .where(eq(discrepancia.id, id))
        .returning();
      if (!r) throw new DomainError('NO_ENCONTRADO');
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'discrepancia_resolver',
        entidad: 'discrepancia',
        entidadId: id,
        despues: { nota: nota.trim() },
        ip: c.ip,
        userAgent: c.userAgent,
      });
      return r as DiscrepanciaDto;
    });
  }

  /** Contadores de la pantalla de Inicio. */
  async inicio() {
    const contar = async (q: Promise<unknown[]>) => (await q).length;
    return {
      sustitucionesPendientes: await contar(
        this.d.db.select({ id: sustitucion.id }).from(sustitucion).where(sustitucionEnCurso),
      ),
      recetasNoConformes: await contar(
        this.d.db.select({ id: receta.id }).from(receta).where(eq(receta.estado, 'NO_CONFORME')),
      ),
      discrepanciasAbiertas: await contar(
        this.d.db
          .select({ id: discrepancia.id })
          .from(discrepancia)
          .where(eq(discrepancia.estado, 'abierta')),
      ),
      outboxIncidencias: await contar(enviosPorRevisar(this.d.db)),
      registrosPendientes: (await this.registrosPendientes()).length,
      // Recetas con algún medicamento recibido: las mismas que Pendientes señala con «Ha llegado».
      pedidosRecibidosPendientesEntrega: (await this.recetasEnEspera()).filter((r) => r.haLlegado).length,
    };
  }
}
