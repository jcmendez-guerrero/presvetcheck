import {
  and,
  asc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  OPERACION_CONTACTO,
  appendAudit,
  clinica,
  contactoConciliacion,
  contactoDiferencia,
  outbox,
  veterinario,
  veterinarioClinica,
  type Db,
  type DbOrTx,
} from '@mmx/db';
import {
  claveCampo,
  claveClinica,
  claveVeterinario,
  compararCampo,
  correoTecnico,
  esCorreoTecnico,
  faltaClinica,
  faltaVeterinario,
  normalizarCif,
} from '@mmx/domain';
import {
  CAMPOS_ENTIDAD,
  DomainError,
  escribirNotas,
  leerNotas,
  type BloqueNotas,
  type CampoContacto,
  type EntidadContacto,
  type EstadoContacto,
  type MotivoContacto,
  type ResumenConciliacionContactos,
} from '@mmx/shared';
import { HttpError } from '@mmx/shared/node';
import type { SiwebClient } from './client';
import type { ActualizarContacto, ContactDetail } from './schemas';

/**
 * Veterinarios y clínicas como proveedores de Siweb360 (specs/027). Comparte la tabla `outbox`, con despachador propio:
 * no depende de la prueba de stock. Las filas y la auditoría guardan identificadores y nombres de campo, nunca valores;
 * los valores se leen de la ficha al enviar.
 */

const ACTOR = 'contactos-siweb';
const REINTENTO_LECTURA_MS = 30 * 60_000;
const BLOQUEO_CADUCADO_MS = 10 * 60_000;
const CONCILIACION_CADUCADA_MS = 60 * 60_000;
export const MAX_CANDIDATOS_CONTACTO = 10;

/** Hasta que una persona decida, no se envía nada nuevo de estas fichas. */
const DETENIDOS: EstadoContacto[] = ['dudoso', 'por_comprobar', 'fallido', 'no_disponible'];

export interface FichaContacto {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  cif?: string | null;
  direccion?: string | null;
  ciudad?: string | null;
  provincia?: string | null;
  codigoPostal?: string | null;
  numColegiado?: string | null;
  colegio?: string | null;
  clave?: string | null;
  siwebContactId: number | null;
  siwebCreadoPorApp: boolean;
  siwebEstado: EstadoContacto;
  siwebMotivo: MotivoContacto | null;
  siwebNotasAt: Date | null;
  siwebNotasPendientes: boolean;
  siwebRevision: number;
}
type Copia = Partial<Record<CampoContacto, string | null>>;

/** Tabla de una entidad. El tipo es el de `clinica`; del veterinario solo se usan las columnas que comparten. */
export const tablaContacto = (e: EntidadContacto) =>
  (e === 'veterinario' ? veterinario : clinica) as typeof clinica;

const otraEntidad = (e: EntidadContacto): EntidadContacto =>
  e === 'veterinario' ? 'clinica' : 'veterinario';

export async function leerFicha(
  db: DbOrTx,
  entidad: EntidadContacto,
  id: string,
  bloquear = false,
): Promise<FichaContacto | undefined> {
  const t = tablaContacto(entidad);
  const q = db.select().from(t).where(eq(t.id, id));
  return (await (bloquear ? q.for('update') : q))[0] as FichaContacto | undefined;
}

/** Contacto de Siweb360 con los nombres de la app. Un campo que no vino sigue sin venir. */
export function datosDeContacto(c: ContactDetail): Copia {
  const datos: Record<CampoContacto, string | null | undefined> = {
    nombre: c.nombre_empresa,
    telefono: c.telefono_principal,
    email: c.email_general,
    cif: c.cif,
    direccion: c.direccion,
    ciudad: c.ciudad,
    provincia: c.provincia,
    codigoPostal: c.codigo_postal,
  };
  return Object.fromEntries(Object.entries(datos).filter(([, v]) => v !== undefined)) as Copia;
}

const CAMPO_PUT: Record<CampoContacto, keyof ActualizarContacto> = {
  nombre: 'nombre',
  telefono: 'telefono',
  email: 'email',
  cif: 'cif',
  direccion: 'direccion',
  ciudad: 'ciudad',
  provincia: 'provincia',
  codigoPostal: 'codigo_postal',
};
const correoValido = (e: string | null | undefined) => z.email().safeParse(e?.trim()).success;
const texto = (v: string | null | undefined) => v?.trim() || undefined;

/** Rellena solo lo que siga vacío: la ficha pudo cambiar mientras se leía Siweb360. */
const soloHuecos = (entidad: EntidadContacto, v: Partial<Record<CampoContacto, string>>) =>
  Object.fromEntries(
    Object.entries(v).map(([k, x]) => {
      const col = tablaContacto(entidad)[k as CampoContacto];
      return [k, sql`coalesce(nullif(${col}, ''), ${x})`];
    }),
  );

/** Abre una diferencia. Devuelve false si una persona ya descartó ese mismo valor. */
export async function abrirDiferencia(
  tx: DbOrTx,
  d: Omit<typeof contactoDiferencia.$inferInsert, 'id' | 'estado'>,
): Promise<boolean> {
  const [descartada] = await tx
    .select({ id: contactoDiferencia.id })
    .from(contactoDiferencia)
    .where(
      and(
        eq(contactoDiferencia.entidad, d.entidad),
        eq(contactoDiferencia.entidadId, d.entidadId),
        eq(contactoDiferencia.campo, d.campo),
        eq(contactoDiferencia.valorClave, d.valorClave),
        eq(contactoDiferencia.estado, 'descartada'),
      ),
    )
    .limit(1);
  if (descartada) return false;
  await tx.insert(contactoDiferencia).values(d).onConflictDoNothing();
  return true;
}

/** Una clínica propuesta por una receta no se registra hasta que alguien confirme el cambio (R9). */
export const faltaContacto = (entidad: EntidadContacto, f: FichaContacto) =>
  entidad === 'veterinario'
    ? faltaVeterinario({ numColegiado: f.numColegiado, colegio: f.colegio })
    : faltaClinica(f);

interface PayloadContacto {
  entidad: EntidadContacto;
  id: string;
  /** Campos en los que manda el valor de la app aunque Siweb360 tenga otro. */
  sobrescribir: CampoContacto[];
  /** Una persona ha revisado las notas en Siweb360 y pide escribirlas. */
  escribir_notas: boolean;
  /** Una persona ha decidido dar de alta un contacto nuevo: no se busca. */
  crear: boolean;
}
export type OpcionesEnvio = Partial<Pick<PayloadContacto, 'sobrescribir' | 'escribir_notas' | 'crear'>>;

export interface ResultadoContactos {
  sent: number;
  failed: number;
  needs_reconciliation: number;
  /** Coincidencia por decidir o contacto que ya no está: no se ha escrito nada. */
  por_revisar: number;
  /** Siweb360 no respondió a la lectura previa: se reintenta. */
  aplazados: number;
}

/** Fallo de una escritura: puede haberse aplicado. Las lecturas previas no pasan por aquí. */
class EscrituraFallida extends Error {
  constructor(readonly causa: unknown) {
    super('escritura');
  }
}
/** Hace falta una persona; no se ha escrito nada. */
class PorRevisar extends Error {
  constructor(
    readonly estado: 'dudoso' | 'no_disponible',
    readonly motivo: MotivoContacto,
  ) {
    super(motivo);
  }
}
const escribir = async <T>(f: () => Promise<T>): Promise<T> => {
  try {
    return await f();
  } catch (e) {
    throw new EscrituraFallida(e);
  }
};
/** Código del error, nunca el cuerpo: puede repetir el correo o el teléfono enviados (R13). */
const codigoError = (e: unknown) =>
  e instanceof HttpError ? (e.status ? `HTTP ${e.status}` : e.kind) : 'RESPUESTA_NO_VALIDA';

type Outbox = typeof outbox.$inferSelect;

export class ContactosService {
  constructor(
    private readonly db: Db,
    private readonly client: SiwebClient,
    private readonly cfg: {
      /** `SIWEB_CONTACTS_WRITE` y `SIWEB_STOCK_WRITE_MODE` distinto de `off`. */
      activo: boolean;
      /** Hay una prueba de contactos superada (R5). */
      pruebaSuperada: () => Promise<boolean>;
    },
    private readonly opts: { now?: () => Date; log?: (m: string, d?: Record<string, unknown>) => void } = {},
  ) {}

  get activo() {
    return this.cfg.activo;
  }
  private now() {
    return (this.opts.now ?? (() => new Date()))();
  }

  /** Deja una ficha en cola. Llamar dentro de la transacción que la cambia. No hace nada con el envío apagado. */
  async encolar(tx: DbOrTx, entidad: EntidadContacto, id: string, o: OpcionesEnvio = {}): Promise<boolean> {
    if (!this.cfg.activo) return false;
    const f = await leerFicha(tx, entidad, id, true);
    if (!f || f.siwebMotivo === 'CLINICA_POR_CONFIRMAR' || faltaContacto(entidad, f)) return false;
    const t = tablaContacto(entidad);
    const [espera] = await tx
      .select()
      .from(outbox)
      .where(
        and(
          eq(outbox.operation, OPERACION_CONTACTO),
          eq(outbox.entidadId, id),
          eq(outbox.status, 'pending'),
          isNull(outbox.lockedAt),
        ),
      )
      .limit(1)
      .for('update');
    const previo = espera?.payload as PayloadContacto | undefined;
    const payload: PayloadContacto = {
      entidad,
      id,
      sobrescribir: [...new Set([...(previo?.sobrescribir ?? []), ...(o.sobrescribir ?? [])])],
      escribir_notas: Boolean(previo?.escribir_notas || o.escribir_notas),
      crear: Boolean(previo?.crear || o.crear),
    };
    const revision = espera ? f.siwebRevision : f.siwebRevision + 1;
    if (espera)
      await tx
        .update(outbox)
        .set({ payload: payload as never, nextAttemptAt: null })
        .where(eq(outbox.id, espera.id));
    else
      await tx.insert(outbox).values({
        operation: OPERACION_CONTACTO,
        payload: payload as never,
        idempotencyKey: `MMX-CTO-${entidad === 'veterinario' ? 'VET' : 'CLI'}-${id}-${revision}`,
        entidad,
        entidadId: id,
      });
    await tx
      .update(t)
      .set({
        siwebRevision: revision,
        ...(f.siwebEstado === 'sin_registrar' || f.siwebEstado === 'incompleto'
          ? { siwebEstado: 'pendiente' as const, siwebMotivo: null }
          : {}),
      })
      .where(eq(t.id, id));
    return true;
  }

  // ── Envío ───────────────────────────────────────────────────────────────────

  async despachar(limite = 20): Promise<ResultadoContactos> {
    const cuenta: ResultadoContactos = {
      sent: 0,
      failed: 0,
      needs_reconciliation: 0,
      por_revisar: 0,
      aplazados: 0,
    };
    if (!this.cfg.activo) return cuenta;
    if (!(await this.cfg.pruebaSuperada())) {
      this.opts.log?.('contactos: falta la prueba de contactos en Siweb360; no se envía nada');
      return cuenta;
    }
    cuenta.needs_reconciliation += await this.cerrarCortados();
    for (let i = 0; i < limite; i++) {
      const o = await this.tomar();
      if (!o) break;
      cuenta[await this.enviar(o)]++;
    }
    return cuenta;
  }

  /** Un envío que se cortó pudo aplicarse: lo comprueba una persona. */
  private async cerrarCortados(): Promise<number> {
    const caducado = new Date(this.now().getTime() - BLOQUEO_CADUCADO_MS);
    return this.db.transaction(async (tx) => {
      const filas = await tx
        .update(outbox)
        .set({ status: 'needs_reconciliation', lockedAt: null, lastError: 'ENVIO_INTERRUMPIDO' })
        .where(
          and(
            eq(outbox.operation, OPERACION_CONTACTO),
            eq(outbox.status, 'pending'),
            lt(outbox.lockedAt, caducado),
          ),
        )
        .returning();
      const cortados = filas.map((f) => f.payload as PayloadContacto);
      for (const c of cortados) await this.marcar(tx, c.entidad, c.id, 'por_comprobar', 'RESPUESTA_DUDOSA');
      // La auditoría toma un bloqueo global: siempre después de los de las fichas.
      for (const c of cortados)
        await this.auditar(tx, 'contacto_siweb_por_comprobar', c.entidad, c.id, {
          motivo: 'ENVIO_INTERRUMPIDO',
        });
      return filas.length;
    });
  }

  /**
   * Toma el siguiente envío. Uno a la vez por ficha y por contacto compartido: dos revisiones en cola de una ficha nueva
   * harían dos altas. El bloqueo consultivo solo cubre esta selección, no la llamada a Siweb360.
   */
  private async tomar(): Promise<Outbox | null> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('contactos-siweb:tomar', 0))`);
      const enCurso = alias(outbox, 'en_curso');
      const v2 = alias(veterinario, 'v2');
      const c2 = alias(clinica, 'c2');
      // Fichas con las que no se puede enviar ahora: detenidas o con un envío en curso (propias o del contacto compartido).
      const ocupada = (t: typeof v2 | typeof c2) =>
        or(
          inArray((t as typeof c2).siwebEstado, DETENIDOS),
          exists(
            tx
              .select({ x: sql`1` })
              .from(enCurso)
              .where(
                and(
                  eq(enCurso.operation, OPERACION_CONTACTO),
                  eq(enCurso.entidadId, (t as typeof c2).id),
                  eq(enCurso.status, 'pending'),
                  isNotNull(enCurso.lockedAt),
                ),
              ),
          ),
        );
      const contactoDe = sql`coalesce((select siweb_contact_id from veterinario where id = ${outbox.entidadId}), (select siweb_contact_id from clinica where id = ${outbox.entidadId}))`;
      const [f] = await tx
        .select({ id: outbox.id })
        .from(outbox)
        .where(
          and(
            eq(outbox.operation, OPERACION_CONTACTO),
            eq(outbox.status, 'pending'),
            isNull(outbox.lockedAt),
            or(isNull(outbox.nextAttemptAt), lte(outbox.nextAttemptAt, this.now())),
            notExists(
              tx
                .select({ x: sql`1` })
                .from(v2)
                .where(
                  and(
                    or(eq(v2.id, outbox.entidadId), sql`${v2.siwebContactId} = ${contactoDe}`),
                    ocupada(v2),
                  ),
                ),
            ),
            notExists(
              tx
                .select({ x: sql`1` })
                .from(c2)
                .where(
                  and(
                    or(eq(c2.id, outbox.entidadId), sql`${c2.siwebContactId} = ${contactoDe}`),
                    ocupada(c2),
                  ),
                ),
            ),
          ),
        )
        // A igual hora (misma receta), la clínica (`CLI`) antes que el veterinario (`VET`).
        .orderBy(asc(outbox.createdAt), asc(outbox.idempotencyKey))
        .limit(1);
      if (!f) return null;
      const [o] = await tx
        .update(outbox)
        .set({ lockedAt: this.now(), attempts: sql`${outbox.attempts} + 1` })
        .where(and(eq(outbox.id, f.id), eq(outbox.status, 'pending'), isNull(outbox.lockedAt)))
        .returning();
      return o ?? null;
    });
  }

  private async enviar(o: Outbox): Promise<keyof ResultadoContactos> {
    const p = o.payload as PayloadContacto;
    const cerrar = (tx: DbOrTx, v: Partial<typeof outbox.$inferInsert>) =>
      tx
        .update(outbox)
        .set({ lockedAt: null, ...v })
        .where(eq(outbox.id, o.id));
    try {
      const enviado = await this.sincronizar(p, (tx, response) =>
        cerrar(tx, { status: 'sent', sentAt: this.now(), lastError: null, response: response as never }),
      );
      // La ficha ya no existe (retención).
      if (!enviado) await cerrar(this.db, { status: 'superseded' });
      return enviado ? 'sent' : 'por_revisar';
    } catch (e) {
      const { entidad, id } = p;
      if (e instanceof PorRevisar) {
        await this.db.transaction(async (tx) => {
          await cerrar(tx, { status: 'superseded', lastError: e.motivo });
          await this.marcar(tx, entidad, id, e.estado, e.motivo);
          await this.auditar(tx, `contacto_siweb_${e.estado}`, entidad, id, { motivo: e.motivo });
        });
        return 'por_revisar';
      }
      if (!(e instanceof EscrituraFallida)) {
        // Solo se ha leído: no se ha escrito nada y se puede repetir.
        await cerrar(this.db, {
          lastError: codigoError(e),
          nextAttemptAt: new Date(this.now().getTime() + REINTENTO_LECTURA_MS),
        });
        this.opts.log?.('contactos: Siweb360 no respondió; se reintentará', { id: o.id });
        return 'aplazados';
      }
      const causa = e.causa;
      const rechazado =
        causa instanceof z.ZodError ||
        (causa instanceof HttpError &&
          causa.kind === 'HTTP' &&
          causa.status !== null &&
          causa.status >= 400 &&
          causa.status < 500);
      const status = rechazado ? 'failed' : 'needs_reconciliation';
      const error =
        causa instanceof z.ZodError
          ? `DATOS_NO_VALIDOS: ${causa.issues.map((i) => i.path.join('.') || i.code).join(', ')}`
          : codigoError(causa);
      await this.db.transaction(async (tx) => {
        await cerrar(tx, { status, lastError: error });
        await this.marcar(
          tx,
          entidad,
          id,
          rechazado ? 'fallido' : 'por_comprobar',
          rechazado ? 'RECHAZADO' : 'RESPUESTA_DUDOSA',
        );
        await this.auditar(
          tx,
          rechazado ? 'contacto_siweb_fallido' : 'contacto_siweb_por_comprobar',
          entidad,
          id,
          { error },
        );
      });
      this.opts.log?.('contactos: envío sin completar', { id: o.id, status });
      return status;
    }
  }

  /** Busca o crea el contacto, completa sus huecos y actualiza las notas. */
  private async sincronizar(
    p: PayloadContacto,
    cerrar: (tx: DbOrTx, response: unknown) => Promise<unknown>,
  ): Promise<boolean> {
    const { entidad, id } = p;
    const t = tablaContacto(entidad);
    // Se relee tras tomar el envío: otro pudo dar de alta el contacto entretanto.
    const f = await leerFicha(this.db, entidad, id);
    if (!f) return false;
    let contactId = f.siwebContactId;
    let creado = false;
    let yaEsCliente = false;
    let contacto: ContactDetail;
    if (contactId === null && !p.crear) {
      const hallado = await this.identificar(entidad, f);
      if (hallado) {
        contactId = hallado.id;
        yaEsCliente = hallado.tipo_relacion?.trim().toLowerCase() === 'cliente';
        await this.db.transaction(async (tx) => {
          await tx
            .update(t)
            .set({ siwebContactId: contactId, siwebMotivo: yaEsCliente ? 'YA_ES_CLIENTE' : null })
            .where(eq(t.id, id));
          await this.auditar(tx, 'contacto_siweb_relacionar', entidad, id, { contactId });
        });
      }
    }
    if (contactId === null) {
      const alta = {
        nombre: f.nombre.trim(),
        email: correoValido(f.email)
          ? f.email!.trim()
          : correoTecnico(entidad, entidad === 'veterinario' ? f.numColegiado! : f.id),
        ...(texto(f.telefono) ? { telefono: texto(f.telefono)! } : {}),
        ...(texto(f.cif) ? { cif: texto(f.cif)! } : {}),
        ...(texto(f.direccion) ? { direccion: texto(f.direccion)! } : {}),
        ...(texto(f.ciudad) ? { ciudad: texto(f.ciudad)! } : {}),
        ...(texto(f.codigoPostal) ? { cp: texto(f.codigoPostal)! } : {}),
        tipo: 'cliente' as const,
      };
      const nuevo = await escribir(() => this.client.crearContacto(alta));
      contactId = nuevo;
      creado = true;
      // Antes de seguir: si el segundo paso falla, no se vuelve a dar de alta.
      await escribir(() =>
        this.db.transaction(async (tx) => {
          await tx.update(t).set({ siwebContactId: nuevo, siwebCreadoPorApp: true }).where(eq(t.id, id));
          await this.auditar(tx, 'contacto_siweb_alta', entidad, id, { contactId: nuevo });
        }),
      );
      contacto = {
        id: nuevo,
        nombre_empresa: alta.nombre,
        email_general: alta.email,
        telefono_principal: alta.telefono ?? null,
        cif: alta.cif ?? null,
        direccion: alta.direccion ?? null,
        ciudad: alta.ciudad ?? null,
        codigo_postal: alta.cp ?? null,
        provincia: null,
        notas: null,
      };
    } else contacto = await this.leerContacto(contactId);

    const actual = (await leerFicha(this.db, entidad, id))!;
    // El alta queda incompleta hasta que el contacto sea proveedor y tenga sus notas.
    const altaIncompleta = actual.siwebCreadoPorApp && actual.siwebNotasAt === null;
    const comp = await this.comparar(entidad, actual, contacto, p.sobrescribir);
    const cuerpo: ActualizarContacto = altaIncompleta ? { tipo: 'Proveedor' } : {};
    for (const [campo, valor] of Object.entries(comp.paraSiweb))
      (cuerpo as Record<string, string>)[CAMPO_PUT[campo as CampoContacto]] = valor;

    const notas = await this.notas(entidad, actual, contacto, altaIncompleta, p.escribir_notas);
    if (notas.texto !== undefined) cuerpo.notas = notas.texto;
    if (Object.keys(cuerpo).length) await escribir(() => this.client.actualizarContacto(contactId!, cuerpo));

    // Lo escrito ya está en Siweb360: si falla el guardado, no se puede repetir a ciegas.
    await escribir(() =>
      this.db.transaction(async (tx) => {
        const campos = Object.keys(comp.paraSiweb);
        await tx
          .update(t)
          .set({
            ...soloHuecos(entidad, comp.paraApp),
            siwebEstado: 'registrado',
            siwebMotivo: notas.danadas
              ? 'NOTAS_DANADAS'
              : actual.siwebMotivo === 'YA_ES_CLIENTE'
                ? 'YA_ES_CLIENTE'
                : null,
            siwebNotasPendientes: notas.pendientes,
            ...(notas.texto !== undefined ? { siwebNotasAt: this.now() } : {}),
          })
          .where(eq(t.id, id));
        await this.guardarDiferencias(tx, entidad, actual, comp.distintos);
        await cerrar(tx, { contact_id: contactId, creado, campos });
        if (campos.length || Object.keys(comp.paraApp).length || notas.texto !== undefined)
          await this.auditar(tx, 'contacto_siweb_actualizar', entidad, id, {
            contactId,
            campos,
            camposApp: Object.keys(comp.paraApp),
            notas: notas.texto !== undefined,
          });
      }),
    );
    if (actual.siwebEstado !== 'registrado') await this.avisarRelacionados(entidad, id);
    return true;
  }

  private async leerContacto(contactId: number): Promise<ContactDetail> {
    let c: ContactDetail;
    try {
      c = await this.client.contacto(contactId);
    } catch (e) {
      if (e instanceof HttpError && e.kind === 'HTTP' && e.status === 404)
        throw new PorRevisar('no_disponible', 'YA_NO_EXISTE');
      throw e;
    }
    if (c.archived_at || c.activo === false) throw new PorRevisar('no_disponible', 'INACTIVO');
    return c;
  }

  /** Las notas del otro lado de la relación llevan este identificador, que hasta ahora no existía. */
  private async avisarRelacionados(entidad: EntidadContacto, id: string) {
    for (const otro of await this.relacionados(this.db, entidad, id))
      // Cada ficha en su transacción: así nunca se bloquean dos en orden contrario al de una receta.
      if (otro.contactId !== null)
        await this.db.transaction((tx) => this.encolar(tx, otraEntidad(entidad), otro.id));
  }

  private async relacionados(db: DbOrTx, entidad: EntidadContacto, id: string) {
    const propia =
      entidad === 'veterinario' ? veterinarioClinica.veterinarioId : veterinarioClinica.clinicaId;
    return db
      .select({
        id: entidad === 'veterinario' ? clinica.id : veterinario.id,
        contactId: entidad === 'veterinario' ? clinica.siwebContactId : veterinario.siwebContactId,
        nombre: entidad === 'veterinario' ? clinica.nombre : veterinario.nombre,
        telefono: veterinario.telefono,
        numColegiado: veterinario.numColegiado,
      })
      .from(veterinarioClinica)
      .innerJoin(veterinario, eq(veterinario.id, veterinarioClinica.veterinarioId))
      .innerJoin(clinica, eq(clinica.id, veterinarioClinica.clinicaId))
      .where(and(eq(propia, id), isNull(veterinarioClinica.hasta)))
      .orderBy(asc(veterinarioClinica.createdAt), asc(veterinarioClinica.id));
  }

  // ── Identificación en Siweb360 (R7) ─────────────────────────────────────────

  /** Contactos con el mismo nombre y si otra prueba confirma que son la misma persona o clínica. */
  async candidatos(entidad: EntidadContacto, f: FichaContacto) {
    const sinTildes = f.nombre.normalize('NFD').replace(/\p{M}/gu, '');
    const correo = correoValido(f.email) && !esCorreoTecnico(f.email) ? f.email!.trim() : null;
    const textos = [...new Set([f.nombre.trim(), sinTildes.trim(), ...(correo ? [correo] : [])])];
    const vistos = new Map<number, ContactDetail>();
    let completa = true;
    for (const q of textos) {
      const r = await this.client.buscarContactos(q, MAX_CANDIDATOS_CONTACTO);
      completa &&= r.completa;
      for (const c of r.contactos) vistos.set(c.id, c);
    }
    const nombre = claveCampo(entidad, 'nombre', f.nombre);
    // El teléfono de la receta es del veterinario, pero sirve para reconocer su clínica.
    const telefonos = [
      f.telefono,
      ...(entidad === 'clinica'
        ? (await this.relacionados(this.db, entidad, f.id)).map((v) => v.telefono)
        : []),
    ]
      .map((x) => claveCampo(entidad, 'telefono', x))
      .filter((x) => x !== null);
    const t = tablaContacto(entidad);
    const ids = [...vistos.keys()];
    const deOtros = new Set(
      ids.length
        ? (
            await this.db
              .select({ c: t.siwebContactId })
              .from(t)
              .where(and(inArray(t.siwebContactId, ids), ne(t.id, f.id)))
          ).map((x) => x.c)
        : [],
    );
    const lista = [...vistos.values()]
      .filter((c) => claveCampo(entidad, 'nombre', c.nombre_empresa) === nombre)
      .map((c) => {
        const d = datosDeContacto(c);
        const igual = (campo: CampoContacto) => {
          const a = claveCampo(entidad, campo, f[campo] ?? null);
          return a !== null && a === claveCampo(entidad, campo, d[campo]);
        };
        const bloque = leerNotas(c.notas).bloque;
        const claveNotas = claveVeterinario(bloque?.numColegiado, bloque?.colegio);
        const clavePropia = claveVeterinario(f.numColegiado, f.colegio);
        const contraria =
          entidad === 'veterinario'
            ? claveNotas !== null && claveNotas !== clavePropia
            : Boolean(normalizarCif(f.cif) && normalizarCif(c.cif) && !igual('cif'));
        const tel = claveCampo(entidad, 'telefono', c.telefono_principal);
        const prueba =
          !contraria &&
          (igual('cif') ||
            igual('email') ||
            igual('direccion') ||
            (tel !== null && telefonos.includes(tel)) ||
            (entidad === 'veterinario' && claveNotas !== null));
        return { contacto: c, prueba, contraria, deOtro: deOtros.has(c.id) };
      });
    return { lista, completa };
  }

  private async identificar(entidad: EntidadContacto, f: FichaContacto): Promise<ContactDetail | null> {
    const { lista, completa } = await this.candidatos(entidad, f);
    if (!completa) throw new PorRevisar('dudoso', 'VARIAS_COINCIDENCIAS');
    const conPrueba = lista.filter((c) => c.prueba);
    if (conPrueba.length > 1) throw new PorRevisar('dudoso', 'VARIAS_COINCIDENCIAS');
    if (conPrueba[0]?.deOtro) throw new PorRevisar('dudoso', 'CONTACTO_DE_OTRO');
    if (conPrueba[0]) return conPrueba[0].contacto;
    // Un contacto de otra ficha, o con otro CIF u otro número de colegiado, no es una coincidencia.
    const soloNombre = lista.filter((c) => !c.contraria && !c.deOtro);
    if (soloNombre.length)
      throw new PorRevisar('dudoso', soloNombre.length > 1 ? 'VARIAS_COINCIDENCIAS' : 'SOLO_NOMBRE');
    return null;
  }

  // ── Comparación ─────────────────────────────────────────────────────────────

  private async comparar(
    entidad: EntidadContacto,
    f: FichaContacto,
    contacto: ContactDetail,
    sobrescribir: CampoContacto[] = [],
  ) {
    const siweb = datosDeContacto(contacto);
    const r = {
      paraSiweb: {} as Record<string, string>,
      paraApp: {} as Partial<Record<CampoContacto, string>>,
      distintos: [] as { campo: CampoContacto; app: string; siweb: string }[],
      noComparables: [] as CampoContacto[],
    };
    // Contacto compartido: sus datos son los de la clínica; compararlos con los del veterinario daría avisos falsos.
    if (entidad === 'veterinario' && (await this.companera(this.db, entidad, contacto.id))) return r;
    const mantenidas = await this.mantenidas(entidad, f.id);
    for (const campo of CAMPOS_ENTIDAD[entidad]) {
      const app = texto(f[campo]) ?? null;
      const s = siweb[campo];
      const res = compararCampo(entidad, campo, app, s);
      const enviable = app !== null && (campo !== 'email' || correoValido(app));
      if (res === 'no_comparable') r.noComparables.push(campo);
      else if (res === 'completar_app') {
        if (campo !== 'cif' || !(await this.cifEnUso(f.id, s!))) r.paraApp[campo] = s!.trim();
      } else if (res === 'completar_siweb') {
        if (enviable) r.paraSiweb[campo] = app;
      } else if (res === 'distinto') {
        const decidido =
          sobrescribir.includes(campo) ||
          mantenidas.some((m) => m.campo === campo && m.valor === claveCampo(entidad, campo, s!));
        if (decidido && enviable) r.paraSiweb[campo] = app;
        else r.distintos.push({ campo, app: app!, siweb: s!.trim() });
      }
    }
    return r;
  }

  /**
   * Valores de Siweb360 que una persona rechazó con «Mantener». Se leen de la diferencia y no del envío: así la decisión
   * se cumple aunque aquel envío fallara o estuviera apagado.
   */
  private async mantenidas(entidad: EntidadContacto, id: string) {
    return this.db
      .select({ campo: contactoDiferencia.campo, valor: contactoDiferencia.valorClave })
      .from(contactoDiferencia)
      .where(
        and(
          eq(contactoDiferencia.entidad, entidad),
          eq(contactoDiferencia.entidadId, id),
          eq(contactoDiferencia.origen, 'siweb'),
          eq(contactoDiferencia.decision, 'mantener'),
        ),
      );
  }

  private async cifEnUso(id: string, cif: string) {
    const otras = await this.db
      .select({ cif: clinica.cif })
      .from(clinica)
      .where(and(isNotNull(clinica.cif), ne(clinica.id, id)));
    return otras.some((c) => normalizarCif(c.cif) === normalizarCif(cif));
  }

  private async guardarDiferencias(
    tx: DbOrTx,
    entidad: EntidadContacto,
    f: FichaContacto,
    distintos: { campo: CampoContacto; app: string; siweb: string }[],
  ): Promise<number> {
    let n = 0;
    for (const d of distintos)
      if (
        await abrirDiferencia(tx, {
          entidad,
          entidadId: f.id,
          campo: d.campo,
          valorConocido: d.app,
          valorNuevo: d.siweb,
          valorClave: claveCampo(entidad, d.campo, d.siweb)!,
          origen: 'siweb',
        })
      )
        n++;
    return n;
  }

  // ── Notas (R4) ──────────────────────────────────────────────────────────────

  /** Ficha del otro tipo que usa el mismo contacto. */
  private async companera(
    db: DbOrTx,
    entidad: EntidadContacto,
    contactId: number,
  ): Promise<FichaContacto | undefined> {
    const t = tablaContacto(otraEntidad(entidad));
    return (await db.select().from(t).where(eq(t.siwebContactId, contactId)))[0] as FichaContacto | undefined;
  }

  private async bloque(entidad: EntidadContacto, f: FichaContacto, contactId: number): Promise<BloqueNotas> {
    const otra = await this.companera(this.db, entidad, contactId);
    const vet = entidad === 'veterinario' ? f : otra;
    const cli = entidad === 'clinica' ? f : otra;
    return {
      version: 1,
      tipo: vet && cli ? 'veterinario_y_clinica' : entidad,
      ...(vet
        ? {
            numColegiado: vet.numColegiado ?? null,
            colegio: vet.colegio ?? null,
            clinicas: (await this.relacionados(this.db, 'veterinario', vet.id)).map((c) => ({
              id: c.contactId,
              nombre: c.nombre,
            })),
          }
        : {}),
      ...(cli
        ? {
            veterinarios: (await this.relacionados(this.db, 'clinica', cli.id)).map((v) => ({
              id: v.contactId,
              nombre: v.nombre,
              numColegiado: v.numColegiado,
            })),
          }
        : {}),
    };
  }

  private async notas(
    entidad: EntidadContacto,
    f: FichaContacto,
    contacto: ContactDetail,
    altaIncompleta: boolean,
    confirmadas: boolean,
  ): Promise<{ texto?: string; pendientes: boolean; danadas?: boolean }> {
    const legibles = contacto.notas !== undefined;
    // Sin poder leerlas, escribirlas borraría lo que haya puesto otra persona.
    if (!legibles && !altaIncompleta && !(f.siwebCreadoPorApp && confirmadas))
      return { pendientes: f.siwebCreadoPorApp };
    // Alguien ha escrito otra clínica en el bloque: primero se resuelve la diferencia.
    if (await this.diferenciasDeNotas(this.db, entidad, f, contacto)) return { pendientes: true };
    const nuevas = escribirNotas(contacto.notas, await this.bloque(entidad, f, contacto.id));
    if (nuevas === null) return { pendientes: true, danadas: true };
    return { pendientes: false, ...(nuevas === contacto.notas ? {} : { texto: nuevas }) };
  }

  /**
   * Clínicas del bloque de notas que la app no conoce para ese veterinario. Una clínica anterior no cuenta: el bloque
   * simplemente está sin actualizar.
   */
  private async diferenciasDeNotas(
    db: DbOrTx,
    entidad: EntidadContacto,
    f: FichaContacto,
    contacto: ContactDetail,
  ): Promise<number> {
    const enNotas = leerNotas(contacto.notas).bloque?.clinicas ?? [];
    const vet = entidad === 'veterinario' ? f : await this.companera(db, entidad, contacto.id);
    if (!vet || !enNotas.length) return 0;
    const conocidas = await db
      .select({
        id: clinica.id,
        nombre: clinica.nombre,
        contactId: clinica.siwebContactId,
        hasta: veterinarioClinica.hasta,
      })
      .from(veterinarioClinica)
      .innerJoin(clinica, eq(clinica.id, veterinarioClinica.clinicaId))
      .where(eq(veterinarioClinica.veterinarioId, vet.id));
    let n = 0;
    for (const c of enNotas) {
      const clave = claveClinica(c.nombre);
      if (!clave) continue;
      if (conocidas.some((k) => (c.id !== null && k.contactId === c.id) || claveClinica(k.nombre) === clave))
        continue;
      const [registrada] =
        c.id === null ? [] : await db.select().from(clinica).where(eq(clinica.siwebContactId, c.id));
      if (
        await abrirDiferencia(db, {
          entidad: 'veterinario',
          entidadId: vet.id,
          campo: 'clinica',
          valorConocido:
            conocidas
              .filter((k) => k.hasta === null)
              .map((k) => k.nombre)
              .join(', ') || null,
          valorNuevo: c.nombre,
          valorClave: clave,
          clinicaId: registrada?.id ?? null,
          origen: 'siweb',
        })
      )
        n++;
    }
    return n;
  }

  // ── Conciliación (R11) ──────────────────────────────────────────────────────

  /** Reserva la ejecución: solo una a la vez. Pasada una hora se da por cortada. */
  async iniciarConciliacion(origen: 'semanal' | 'manual', actor: string): Promise<string> {
    const ahora = this.now();
    await this.db
      .update(contactoConciliacion)
      .set({ estado: 'incompleta', fin: ahora })
      .where(
        and(
          eq(contactoConciliacion.estado, 'en_curso'),
          lt(contactoConciliacion.inicio, new Date(ahora.getTime() - CONCILIACION_CADUCADA_MS)),
        ),
      );
    const [r] = await this.db
      .insert(contactoConciliacion)
      .values({ origen, iniciadaPor: actor, inicio: ahora, estado: 'en_curso' })
      .onConflictDoNothing()
      .returning({ id: contactoConciliacion.id });
    if (!r) throw new DomainError('CONFLICTO', 'Ya hay una conciliación en curso');
    return r.id;
  }

  /** Compara cada contacto relacionado con Siweb360. No escribe allí: lo que falte se encola. */
  async conciliar(ejecucion: string): Promise<ResumenConciliacionContactos> {
    const r: ResumenConciliacionContactos = {
      revisados: 0,
      completados: 0,
      diferencias: 0,
      noDisponibles: 0,
      noComparados: 0,
      noComparables: [],
    };
    const noComparables = new Set<string>();
    let terminada = false;
    try {
      for (const entidad of ['clinica', 'veterinario'] as const) {
        const t = tablaContacto(entidad);
        const fichas = await this.db
          .select({ id: t.id })
          .from(t)
          .where(and(isNotNull(t.siwebContactId), eq(t.siwebEstado, 'registrado')))
          .orderBy(asc(t.id));
        for (const { id } of fichas) await this.conciliarFicha(entidad, id, r, noComparables);
      }
      terminada = true;
    } finally {
      r.noComparables = [...noComparables].sort();
      await this.db
        .update(contactoConciliacion)
        .set({
          fin: this.now(),
          estado: terminada && r.noComparados === 0 ? 'completa' : 'incompleta',
          resumen: r,
        })
        .where(and(eq(contactoConciliacion.id, ejecucion), eq(contactoConciliacion.estado, 'en_curso')));
    }
    return r;
  }

  private async conciliarFicha(
    entidad: EntidadContacto,
    id: string,
    r: ResumenConciliacionContactos,
    noComparables: Set<string>,
  ) {
    const t = tablaContacto(entidad);
    const f = await leerFicha(this.db, entidad, id);
    if (!f || f.siwebContactId === null) return;
    let contacto: ContactDetail;
    try {
      contacto = await this.leerContacto(f.siwebContactId);
    } catch (e) {
      if (!(e instanceof PorRevisar)) {
        // Un fallo de red no es un contacto eliminado.
        r.noComparados++;
        return;
      }
      await this.db.transaction(async (tx) => {
        await this.marcar(tx, entidad, id, e.estado, e.motivo);
        await this.auditar(tx, `contacto_siweb_${e.estado}`, entidad, id, { motivo: e.motivo });
      });
      r.revisados++;
      r.noDisponibles++;
      return;
    }
    r.revisados++;
    const comp = await this.comparar(entidad, f, contacto);
    for (const c of comp.noComparables) noComparables.add(c);
    if (contacto.notas === undefined) noComparables.add('notas');
    const camposApp = Object.keys(comp.paraApp);
    const camposSiweb = Object.keys(comp.paraSiweb);
    // Un bloque sin actualizar (p. ej. cambios hechos con el envío apagado) también se encola.
    const nuevas =
      contacto.notas === undefined
        ? null
        : escribirNotas(contacto.notas, await this.bloque(entidad, f, contacto.id));
    if (nuevas !== null && nuevas !== contacto.notas) camposSiweb.push('notas');
    await this.db.transaction(async (tx) => {
      if (camposApp.length) await tx.update(t).set(soloHuecos(entidad, comp.paraApp)).where(eq(t.id, id));
      r.diferencias += await this.guardarDiferencias(tx, entidad, f, comp.distintos);
      const deNotas = await this.diferenciasDeNotas(tx, entidad, f, contacto);
      r.diferencias += deNotas;
      const enviar = deNotas ? camposSiweb.filter((x) => x !== 'notas') : camposSiweb;
      const encolado = enviar.length > 0 && (await this.encolar(tx, entidad, id));
      if (camposApp.length || encolado) {
        r.completados++;
        await this.auditar(tx, 'contacto_conciliar', entidad, id, {
          camposApp,
          ...(encolado ? { camposSiweb: enviar } : {}),
        });
      }
    });
  }

  // ── Comunes ─────────────────────────────────────────────────────────────────

  private marcar(
    tx: DbOrTx,
    entidad: EntidadContacto,
    id: string,
    siwebEstado: EstadoContacto,
    siwebMotivo: MotivoContacto,
  ) {
    const t = tablaContacto(entidad);
    return tx.update(t).set({ siwebEstado, siwebMotivo }).where(eq(t.id, id));
  }

  private auditar(tx: DbOrTx, accion: string, entidad: EntidadContacto, id: string, despues: unknown) {
    return appendAudit(tx, { actor: ACTOR, accion, entidad, entidadId: id, despues });
  }
}
