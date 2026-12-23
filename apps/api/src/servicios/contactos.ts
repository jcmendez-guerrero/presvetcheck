import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import {
  OPERACION_CONTACTO,
  appendAudit,
  clinica,
  contactoConciliacion,
  contactoDiferencia,
  outbox,
  receta,
  veterinario,
  veterinarioClinica,
  type DbOrTx,
} from '@mmx/db';
import {
  claveCampo,
  claveClinica,
  claveColegio,
  claveNumColegiado,
  claveVeterinario,
  compararCampo,
  correoTecnico,
  decidirClinica,
  esCorreoTecnico,
  faltaClinica,
  identificarClinica,
  normalizarCif,
  recetaReciente,
} from '@mmx/domain';
import {
  CAMPOS_ENTIDAD,
  DomainError,
  diaMadrid,
  leerNotas,
  type AvisoContacto,
  type BuscarContactosRespuesta,
  type CampoContacto,
  type CompletarContactoBody,
  type ConciliacionContactos,
  type ContactoEncontrado,
  type ContactoPorRevisar,
  type DecisionDiferencia,
  type EntidadContacto,
  type PendientesContactos,
  type RecetaConfirmada,
  type ResolverContactoBody,
  type VeterinarioConocido,
} from '@mmx/shared';
import { HttpError } from '@mmx/shared/node';
import {
  abrirDiferencia,
  faltaContacto,
  leerFicha,
  tablaContacto,
  type ContactDetail,
  type FichaContacto,
  type OpcionesEnvio,
} from '@mmx/siweb';
import { hoyDe, type AppDeps } from '../deps';
import type { ContextoPeticion } from './recetas';

/**
 * Veterinarios y clínicas (specs/027): ficha, clínicas de cada veterinario con fechas y diferencias por resolver. Las
 * recetas solo rellenan huecos; un dato distinto lo decide una persona. Nada de esto espera a Siweb360.
 *
 * Orden de bloqueo, siempre el mismo para no cruzarse: veterinario, clínicas, cola de envío y, al final, auditoría.
 */

type Clinica = typeof clinica.$inferSelect;
type Relacion = { id: string; desde: string; hasta: string | null; c: Clinica };
interface Evento {
  accion: string;
  entidad: string;
  id: string;
  despues: unknown;
}

const limpio = (v: string | null | undefined) => v?.trim() || null;
const min = (a: string, b: string) => (a < b ? a : b);
const max = (a: string, b: string) => (a > b ? a : b);

export class ContactosApp {
  constructor(private readonly d: AppDeps) {}

  private get siweb() {
    return this.d.siweb?.contactos ?? null;
  }

  /** Envía lo encolado sin que la petición espere ni reciba sus errores (FR-009). */
  lanzar() {
    if (this.siweb?.activo) void this.siweb.despachar().catch(() => {});
  }

  private async auditar(tx: DbOrTx, c: ContextoPeticion, eventos: Evento[]) {
    for (const e of eventos)
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: e.accion,
        entidad: e.entidad,
        entidadId: e.id,
        despues: e.despues,
        ip: c.ip,
        userAgent: c.userAgent,
      });
  }

  private async bloquearClaves(tx: DbOrTx, claves: (string | null)[]) {
    for (const k of [...new Set(claves)].filter((x) => x !== null).sort())
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${k}, 0))`);
  }

  /** Recalcula si la ficha tiene lo necesario y la deja en cola. */
  private async preparar(tx: DbOrTx, entidad: EntidadContacto, id: string, o: OpcionesEnvio = {}) {
    const f = (await leerFicha(tx, entidad, id, true))!;
    if (f.siwebMotivo === 'CLINICA_POR_CONFIRMAR') return;
    if (f.siwebEstado === 'sin_registrar' || f.siwebEstado === 'incompleto') {
      const falta = faltaContacto(entidad, f);
      const t = tablaContacto(entidad);
      await tx
        .update(t)
        .set({ siwebEstado: falta ? 'incompleto' : 'sin_registrar', siwebMotivo: falta })
        .where(eq(t.id, id));
    }
    await this.siweb?.encolar(tx, entidad, id, o);
  }

  // ── Recetas ─────────────────────────────────────────────────────────────────

  /** Guarda lo que aporta una receta comprobada. Llamar dentro de su transacción, con la receta ya bloqueada. */
  async registrarDeReceta(
    tx: DbOrTx,
    r: { id: string; veterinarioId: string | null },
    conf: RecetaConfirmada,
    c: ContextoPeticion,
  ): Promise<{ veterinarioId: string | null; avisos: AvisoContacto[] }> {
    const v = conf.veterinario;
    const nombre = limpio(v.nombre);
    if (!nombre) return { veterinarioId: r.veterinarioId, avisos: [] };
    // Lo rellenado desde la ficha no lo dice la receta (R8). El colegio, aun así, sirve para reconocer al veterinario.
    const deFicha = new Set<string>(v.deFicha);
    const dato = (k: 'telefono' | 'email' | 'clinica' | 'direccion') =>
      deFicha.has(k) ? null : limpio(v[k]);
    const num = limpio(v.numColegiado);
    const colegio = limpio(v.colegio);
    const clave = claveVeterinario(num, colegio);
    const fecha = conf.fechaEmision;
    const eventos: Evento[] = [];
    const avisos = new Set<AvisoContacto>();

    const numClave = claveNumColegiado(num);
    if (numClave) await this.bloquearClaves(tx, [`vet:${numClave}`]);
    const { ficha, propia } = await this.buscarFicha(tx, r, { nombre, numClave, colegio, clave });
    const datos = { nombre, telefono: dato('telefono'), email: dato('email') };
    let vet: typeof veterinario.$inferSelect;
    let cambiado = !ficha;
    if (!ficha) {
      [vet] = (await tx
        .insert(veterinario)
        .values({ ...datos, numColegiado: num, colegio, clave, ultimaReceta: fecha })
        .returning()) as [typeof veterinario.$inferSelect];
      eventos.push({
        accion: 'contacto_crear',
        entidad: 'veterinario',
        id: vet.id,
        despues: { recetaId: r.id },
      });
    } else {
      const reciente = recetaReciente(fecha, ficha.ultimaReceta);
      const nuevo: Partial<typeof veterinario.$inferInsert> = {};
      for (const campo of ['nombre', 'telefono', 'email'] as const) {
        const valor = datos[campo];
        if (!valor || !claveCampo('veterinario', campo, valor)) continue;
        // `valor` hace de lado Siweb360: lo que se compara es la ficha con un dato que llega de fuera.
        const res = compararCampo('veterinario', campo, ficha[campo], valor);
        if (res === 'completar_app' || (propia && res === 'distinto')) nuevo[campo] = valor;
        else if (res === 'distinto' && reciente) {
          const abierta = await abrirDiferencia(tx, {
            entidad: 'veterinario',
            entidadId: ficha.id,
            campo,
            valorConocido: ficha[campo],
            valorNuevo: valor,
            valorClave: claveCampo('veterinario', campo, valor)!,
            origen: 'receta',
            recetaId: r.id,
          });
          if (abierta) avisos.add('DATO_DISTINTO');
        }
      }
      if (num && (propia ? num !== ficha.numColegiado : !limpio(ficha.numColegiado)))
        nuevo.numColegiado = num;
      if (colegio && (propia ? colegio !== ficha.colegio : !limpio(ficha.colegio))) nuevo.colegio = colegio;
      if (clave && ficha.clave !== clave) nuevo.clave = clave;
      const campos = Object.keys(nuevo);
      const ultimaReceta = fecha && (!ficha.ultimaReceta || fecha > ficha.ultimaReceta) ? fecha : null;
      if (campos.length || ultimaReceta)
        await tx
          .update(veterinario)
          .set({ ...nuevo, ...(ultimaReceta ? { ultimaReceta } : {}) })
          .where(eq(veterinario.id, ficha.id));
      vet = ficha;
      if (campos.length) {
        cambiado = true;
        eventos.push({
          accion: 'contacto_actualizar',
          entidad: 'veterinario',
          id: ficha.id,
          despues: { campos, recetaId: r.id },
        });
      }
    }

    const tocadas = await this.clinicaDeReceta(tx, r, vet, {
      nombre: dato('clinica'),
      direccion: dato('direccion'),
      telefono: datos.telefono,
      fecha,
      c,
      eventos,
      avisos,
    });
    if (tocadas.relacion || cambiado || vet.siwebEstado !== 'registrado')
      await this.preparar(tx, 'veterinario', vet.id);
    for (const id of [...tocadas.clinicas].sort()) await this.preparar(tx, 'clinica', id);
    await this.auditar(tx, c, eventos);
    return { veterinarioId: vet.id, avisos: [...avisos] };
  }

  /**
   * Ficha de este veterinario. `propia`: es la que creó esta misma receta sin poder identificarlo, y nadie más la usa;
   * al corregir la receta se corrige también la ficha.
   */
  private async buscarFicha(
    tx: DbOrTx,
    r: { id: string; veterinarioId: string | null },
    d: { nombre: string; numClave: string | null; colegio: string | null; clave: string | null },
  ): Promise<{ ficha: typeof veterinario.$inferSelect | null; propia: boolean }> {
    const iguales = d.numClave
      ? await tx
          .select()
          .from(veterinario)
          .where(sql`upper(regexp_replace(${veterinario.numColegiado}, '\\s', '', 'g')) = ${d.numClave}`)
          .orderBy(asc(veterinario.createdAt), asc(veterinario.id))
          .for('update')
      : [];
    const nombreClave = claveCampo('veterinario', 'nombre', d.nombre);
    const ficha =
      (d.clave &&
        (iguales.find((f) => f.clave === d.clave) ??
          // Ficha anterior a esta función: su clave se calcula ahora.
          iguales.find((f) => !f.clave && claveVeterinario(f.numColegiado, f.colegio) === d.clave))) ||
      // Falta el colegio en un lado: el número y el nombre bastan.
      iguales.find(
        (f) =>
          (!claveColegio(d.colegio) || !claveColegio(f.colegio)) &&
          claveCampo('veterinario', 'nombre', f.nombre) === nombreClave,
      );
    if (ficha) return { ficha, propia: false };
    if (r.veterinarioId) {
      const [mia] = await tx
        .select()
        .from(veterinario)
        .where(and(eq(veterinario.id, r.veterinarioId), isNull(veterinario.clave)))
        .for('update');
      const [otra] = await tx
        .select({ id: receta.id })
        .from(receta)
        .where(and(eq(receta.veterinarioId, r.veterinarioId), ne(receta.id, r.id)))
        .limit(1);
      if (mia && !otra) return { ficha: mia, propia: true };
    }
    return { ficha: null, propia: false };
  }

  private async vigentes(tx: DbOrTx, veterinarioId: string): Promise<Relacion[]> {
    return tx
      .select({
        id: veterinarioClinica.id,
        desde: veterinarioClinica.desde,
        hasta: veterinarioClinica.hasta,
        c: clinica,
      })
      .from(veterinarioClinica)
      .innerJoin(clinica, eq(clinica.id, veterinarioClinica.clinicaId))
      .where(and(eq(veterinarioClinica.veterinarioId, veterinarioId), isNull(veterinarioClinica.hasta)))
      .orderBy(asc(veterinarioClinica.createdAt), asc(veterinarioClinica.id));
  }

  private async clinicaDeReceta(
    tx: DbOrTx,
    r: { id: string },
    vet: typeof veterinario.$inferSelect,
    d: {
      nombre: string | null;
      direccion: string | null;
      telefono: string | null;
      fecha: string | null;
      c: ContextoPeticion;
      eventos: Evento[];
      avisos: Set<AvisoContacto>;
    },
  ): Promise<{ relacion: boolean; clinicas: Set<string> }> {
    const clinicas = new Set<string>();
    let relacion = false;
    await this.bloquearClaves(tx, this.clavesClinica(d.nombre, vet.clinica));
    let vigentes = await this.vigentes(tx, vet.id);
    const abrir = async (clinicaId: string, desde: string, origen: 'receta' | 'ficha_anterior') => {
      await this.abrirRelacion(tx, d.eventos, {
        veterinarioId: vet.id,
        clinicaId,
        desde,
        origen,
        recetaId: origen === 'receta' ? r.id : null,
        creadaPor: d.c.usuario.id,
      });
      relacion = true;
      clinicas.add(clinicaId);
    };
    const hoy = hoyDe(this.d);
    if (!vigentes.length && claveClinica(vet.clinica) && !(await this.tuvoClinica(tx, vet.id))) {
      // Clínica escrita como texto en una ficha anterior: es la conocida (R9).
      const id = await this.identificarOCrear(tx, d.eventos, {
        nombre: vet.clinica!,
        direccion: vet.direccion,
      });
      await abrir(id, min(diaMadrid(vet.createdAt), d.fecha ?? hoy), 'ficha_anterior');
      vigentes = await this.vigentes(tx, vet.id);
    }
    const nombre = d.nombre;
    if (!nombre) return { relacion, clinicas };
    const decision = decidirClinica(
      vigentes.map((v) => v.c),
      nombre,
      d.fecha,
      vet.ultimaReceta,
    );
    const clave = claveClinica(nombre)!;
    if (decision === 'primera') {
      const id = await this.identificarOCrear(tx, d.eventos, {
        nombre,
        direccion: d.direccion,
        telefono: d.telefono,
      });
      await abrir(id, d.fecha ?? hoy, 'receta');
    } else if (decision === 'ya_vigente') {
      const mismas = vigentes.filter((v) => claveClinica(v.c.nombre) === clave).map((v) => v.c);
      const conocida =
        mismas.find((x) => compararCampo('clinica', 'direccion', x.direccion, d.direccion) === 'igual') ??
        mismas[0]!;
      const res = compararCampo('clinica', 'direccion', conocida.direccion, d.direccion);
      if (res === 'completar_app') {
        await this.rellenar(tx, d.eventos, conocida, { direccion: d.direccion });
        clinicas.add(conocida.id);
      } else if (res === 'distinto' && recetaReciente(d.fecha, vet.ultimaReceta)) {
        const abierta = await abrirDiferencia(tx, {
          entidad: 'clinica',
          entidadId: conocida.id,
          campo: 'direccion',
          valorConocido: conocida.direccion,
          valorNuevo: d.direccion!,
          valorClave: claveCampo('clinica', 'direccion', d.direccion)!,
          origen: 'receta',
          recetaId: r.id,
        });
        if (abierta) d.avisos.add('DATO_DISTINTO');
      }
      if (conocida.siwebEstado !== 'registrado') clinicas.add(conocida.id);
    } else if (decision === 'distinta') {
      const [previa] = await tx
        .select({ estado: contactoDiferencia.estado })
        .from(contactoDiferencia)
        .where(
          and(
            eq(contactoDiferencia.entidad, 'veterinario'),
            eq(contactoDiferencia.entidadId, vet.id),
            eq(contactoDiferencia.campo, 'clinica'),
            eq(contactoDiferencia.valorClave, clave),
            inArray(contactoDiferencia.estado, ['abierta', 'descartada']),
          ),
        )
        // «abierta» antes que «descartada».
        .orderBy(asc(contactoDiferencia.estado))
        .limit(1);
      if (previa?.estado === 'descartada') return { relacion, clinicas };
      if (!previa)
        await abrirDiferencia(tx, {
          entidad: 'veterinario',
          entidadId: vet.id,
          campo: 'clinica',
          valorConocido: vigentes.map((x) => x.c.nombre).join(', '),
          valorNuevo: nombre,
          valorClave: clave,
          clinicaId: await this.identificarOCrear(
            tx,
            d.eventos,
            { nombre, direccion: d.direccion, telefono: d.telefono },
            true,
          ),
          origen: 'receta',
          recetaId: r.id,
        });
      d.avisos.add('CLINICA_DISTINTA');
    }
    return { relacion, clinicas };
  }

  private clavesClinica = (...nombres: (string | null | undefined)[]) =>
    nombres.map((n) => claveClinica(n)).map((k) => (k ? `clinica:${k}` : null));

  private async tuvoClinica(tx: DbOrTx, veterinarioId: string) {
    const [x] = await tx
      .select({ id: veterinarioClinica.id })
      .from(veterinarioClinica)
      .where(eq(veterinarioClinica.veterinarioId, veterinarioId))
      .limit(1);
    return Boolean(x);
  }

  private async abrirRelacion(
    tx: DbOrTx,
    eventos: Evento[],
    v: Omit<typeof veterinarioClinica.$inferInsert, 'id' | 'hasta'>,
  ) {
    await tx.insert(veterinarioClinica).values(v).onConflictDoNothing();
    eventos.push({
      accion: 'contacto_relacion_abrir',
      entidad: 'veterinario',
      id: v.veterinarioId,
      despues: { clinicaId: v.clinicaId, origen: v.origen },
    });
  }

  private async rellenar(
    tx: DbOrTx,
    eventos: Evento[],
    c: Clinica,
    datos: Pick<Partial<Clinica>, 'direccion'>,
  ) {
    await tx.update(clinica).set(datos).where(eq(clinica.id, c.id));
    eventos.push({
      accion: 'contacto_actualizar',
      entidad: 'clinica',
      id: c.id,
      despues: { campos: Object.keys(datos) },
    });
  }

  /** Clínica conocida o nueva. Hay que tener ya el bloqueo de su nombre: sin CIF no hay clave única que lo evite. */
  private async identificarOCrear(
    tx: DbOrTx,
    eventos: Evento[],
    d: { nombre: string; direccion?: string | null; telefono?: string | null },
    porConfirmar = false,
  ): Promise<string> {
    const nombreClave = claveClinica(d.nombre)!;
    const conocidas = await tx
      .select()
      .from(clinica)
      .where(eq(clinica.nombreClave, nombreClave))
      .orderBy(asc(clinica.createdAt), asc(clinica.id))
      .for('update');
    const r = identificarClinica(d, conocidas);
    if (typeof r === 'object') {
      if (d.direccion && !limpio(r.clinica.direccion))
        await this.rellenar(tx, eventos, r.clinica, { direccion: d.direccion });
      // Ya la confirma otro veterinario: deja de estar pendiente.
      if (!porConfirmar && r.clinica.siwebMotivo === 'CLINICA_POR_CONFIRMAR')
        await this.confirmarClinica(tx, r.clinica.id);
      return r.clinica.id;
    }
    const direccion = limpio(d.direccion);
    const falta = faltaClinica({ nombre: d.nombre, direccion });
    const estado: Pick<Clinica, 'siwebEstado' | 'siwebMotivo'> = porConfirmar
      ? { siwebEstado: 'incompleto', siwebMotivo: 'CLINICA_POR_CONFIRMAR' }
      : r === 'dudosa'
        ? { siwebEstado: 'dudoso', siwebMotivo: 'SOLO_NOMBRE' }
        : { siwebEstado: falta ? 'incompleto' : 'sin_registrar', siwebMotivo: falta };
    const [n] = await tx
      .insert(clinica)
      .values({ nombre: d.nombre.trim(), nombreClave, direccion, ...estado })
      .returning({ id: clinica.id });
    eventos.push({ accion: 'contacto_crear', entidad: 'clinica', id: n!.id, despues: { porConfirmar } });
    return n!.id;
  }

  private confirmarClinica(tx: DbOrTx, id: string) {
    return tx
      .update(clinica)
      .set({ siwebEstado: 'sin_registrar', siwebMotivo: null })
      .where(and(eq(clinica.id, id), eq(clinica.siwebMotivo, 'CLINICA_POR_CONFIRMAR')));
  }

  // ── Pendientes y diferencias ────────────────────────────────────────────────

  async pendientes(): Promise<PendientesContactos> {
    const porRevisar: ContactoPorRevisar[] = [];
    for (const entidad of ['veterinario', 'clinica'] as const) {
      const t = tablaContacto(entidad);
      const filas = await this.d.db
        .select()
        .from(t)
        .where(
          and(
            // La clínica por confirmar ya sale como diferencia.
            sql`${t.siwebMotivo} is distinct from 'CLINICA_POR_CONFIRMAR'`,
            or(
              sql`${t.siwebEstado} not in ('registrado', 'sin_registrar')`,
              eq(t.siwebMotivo, 'YA_ES_CLIENTE'),
              eq(t.siwebNotasPendientes, true),
            ),
          ),
        )
        .orderBy(asc(t.nombre), asc(t.id));
      const claves = entidad === 'clinica' ? filas.filter(esDudosa).map((f) => f.nombreClave) : [];
      const tocayas = claves.length
        ? await this.d.db
            .select()
            .from(clinica)
            .where(inArray(clinica.nombreClave, claves))
            .orderBy(asc(clinica.createdAt), asc(clinica.id))
        : [];
      porRevisar.push(
        ...filas.map((f) => ({
          entidad,
          id: f.id,
          nombre: f.nombre,
          estado: f.siwebEstado,
          motivo: f.siwebMotivo,
          contactId: f.siwebContactId,
          notasPendientes: f.siwebNotasPendientes,
          falta: faltaContacto(entidad, f),
          mismas: tocayas
            .filter((x) => puedenUnirse(f, x))
            .map((x) => ({ id: x.id, nombre: x.nombre, direccion: x.direccion })),
        })),
      );
    }
    const filas = await this.d.db
      .select({
        d: contactoDiferencia,
        nombre: sql<string>`coalesce(${veterinario.nombre}, ${clinica.nombre}, '')`,
      })
      .from(contactoDiferencia)
      .leftJoin(
        veterinario,
        and(eq(contactoDiferencia.entidad, 'veterinario'), eq(veterinario.id, contactoDiferencia.entidadId)),
      )
      .leftJoin(
        clinica,
        and(eq(contactoDiferencia.entidad, 'clinica'), eq(clinica.id, contactoDiferencia.entidadId)),
      )
      .where(eq(contactoDiferencia.estado, 'abierta'))
      .orderBy(desc(contactoDiferencia.createdAt));
    return {
      porRevisar,
      diferencias: filas.map(({ d, nombre }) => ({
        id: d.id,
        entidad: d.entidad,
        entidadId: d.entidadId,
        nombre,
        campo: d.campo,
        valorConocido: d.valorConocido,
        valorNuevo: d.valorNuevo,
        origen: d.origen,
        recetaId: d.recetaId,
        fecha: d.createdAt.toISOString(),
      })),
    };
  }

  /** Número para la página de pendientes, sin datos. */
  async totalPendientes(): Promise<number> {
    const p = await this.pendientes();
    // Lo que espera su envío no necesita a nadie.
    return p.diferencias.length + p.porRevisar.filter((x) => x.estado !== 'pendiente').length;
  }

  async resolverDiferencia(id: string, decision: DecisionDiferencia, c: ContextoPeticion) {
    await this.d.db.transaction(async (tx) => {
      const [d] = await tx
        .select()
        .from(contactoDiferencia)
        .where(eq(contactoDiferencia.id, id))
        .for('update');
      if (!d) throw new DomainError('NO_ENCONTRADO');
      if (d.estado !== 'abierta') throw new DomainError('CONFLICTO', 'Esta diferencia ya está resuelta');
      const deClinica = ['ha_cambiado', 'trabaja_en_las_dos', 'es_un_error'].includes(decision);
      if (deClinica !== (d.campo === 'clinica'))
        throw new DomainError('VALIDACION', 'Esa decisión no corresponde a este dato');
      const f = await leerFicha(tx, d.entidad, d.entidadId, true);
      if (!f) throw new DomainError('NO_ENCONTRADO');
      const eventos: Evento[] = [];
      if (d.campo === 'clinica') await this.resolverClinica(tx, d, f, decision, c, eventos);
      else await this.resolverCampo(tx, d, d.campo, decision);
      await tx
        .update(contactoDiferencia)
        .set({
          estado: decision === 'mantener' || decision === 'es_un_error' ? 'descartada' : 'resuelta',
          decision,
          resueltaPor: c.usuario.id,
          resueltaAt: new Date(this.d.clock.now().epochMilliseconds),
        })
        .where(eq(contactoDiferencia.id, id));
      eventos.push({
        accion: 'contacto_diferencia_resolver',
        entidad: d.entidad,
        id: d.entidadId,
        despues: { diferenciaId: id, campo: d.campo, decision },
      });
      await this.auditar(tx, c, eventos);
    });
    this.lanzar();
    return { ok: true };
  }

  private async resolverCampo(
    tx: DbOrTx,
    d: typeof contactoDiferencia.$inferSelect,
    campo: CampoContacto,
    decision: DecisionDiferencia,
  ) {
    const t = tablaContacto(d.entidad);
    if (decision === 'usar_nuevo') {
      if (campo === 'cif') await this.exigirCifLibre(tx, d.entidadId, d.valorNuevo);
      await tx
        .update(t)
        .set({
          [campo]: d.valorNuevo,
          ...(campo === 'nombre' && d.entidad === 'clinica'
            ? { nombreClave: claveClinica(d.valorNuevo)! }
            : {}),
        })
        .where(eq(t.id, d.entidadId));
    }
    // Lo ha decidido una persona: vale también para Siweb360, salvo que el valor elegido sea el suyo.
    if (d.origen === 'receta' ? decision === 'usar_nuevo' : decision === 'mantener')
      await this.preparar(tx, d.entidad, d.entidadId, { sobrescribir: [campo] });
  }

  private async resolverClinica(
    tx: DbOrTx,
    d: typeof contactoDiferencia.$inferSelect,
    vet: FichaContacto,
    decision: DecisionDiferencia,
    c: ContextoPeticion,
    eventos: Evento[],
  ) {
    const cambiadas = new Set<string>();
    if (decision !== 'es_un_error') {
      await this.bloquearClaves(tx, this.clavesClinica(d.valorNuevo));
      const destino = d.clinicaId ?? (await this.identificarOCrear(tx, eventos, { nombre: d.valorNuevo }));
      await this.confirmarClinica(tx, destino);
      const [r] = d.recetaId
        ? await tx.select({ f: receta.fechaEmision }).from(receta).where(eq(receta.id, d.recetaId))
        : [];
      const fecha = r?.f ?? hoyDe(this.d);
      const vigentes = await this.vigentes(tx, vet.id);
      if (decision === 'ha_cambiado')
        for (const v of vigentes.filter((x) => x.c.id !== destino)) {
          await tx
            .update(veterinarioClinica)
            .set({ hasta: max(v.desde, fecha) })
            .where(eq(veterinarioClinica.id, v.id));
          eventos.push({
            accion: 'contacto_relacion_cerrar',
            entidad: 'veterinario',
            id: vet.id,
            despues: { clinicaId: v.c.id },
          });
          if (v.c.siwebContactId !== null) cambiadas.add(v.c.id);
        }
      if (!vigentes.some((v) => v.c.id === destino))
        await this.abrirRelacion(tx, eventos, {
          veterinarioId: vet.id,
          clinicaId: destino,
          desde: fecha,
          origen: d.origen,
          recetaId: d.recetaId,
          creadaPor: c.usuario.id,
        });
      cambiadas.add(destino);
    }
    // Con «Es un error» en las notas de Siweb360, el envío vuelve a escribir las clínicas correctas.
    if (decision !== 'es_un_error' || d.origen === 'siweb') await this.preparar(tx, 'veterinario', vet.id);
    for (const id of [...cambiadas].sort()) await this.preparar(tx, 'clinica', id);
  }

  private async exigirCifLibre(tx: DbOrTx, id: string, cif: string) {
    const otras = await tx
      .select({ cif: clinica.cif })
      .from(clinica)
      .where(and(ne(clinica.id, id), sql`${clinica.cif} is not null`));
    if (otras.some((x) => normalizarCif(x.cif) === normalizarCif(cif)))
      throw new DomainError('CONFLICTO', 'Ese CIF ya es de otra clínica');
  }

  /** Completa a mano los datos que faltan. Un dato que ya consta no se cambia aquí. */
  async completar(entidad: EntidadContacto, id: string, body: CompletarContactoBody, c: ContextoPeticion) {
    await this.d.db.transaction(async (tx) => {
      const permitidos: readonly string[] = [
        ...CAMPOS_ENTIDAD[entidad],
        ...(entidad === 'veterinario' ? ['numColegiado', 'colegio'] : []),
      ];
      const claveDe = (campo: string, valor: string | null) =>
        campo === 'numColegiado'
          ? claveNumColegiado(valor)
          : campo === 'colegio'
            ? claveColegio(valor)
            : claveCampo(entidad, campo as CampoContacto, valor);
      const previa = await leerFicha(tx, entidad, id);
      if (!previa) throw new DomainError('NO_ENCONTRADO');
      const numero = claveNumColegiado(body.numColegiado ?? previa.numColegiado);
      if (entidad === 'veterinario' && numero) await this.bloquearClaves(tx, [`vet:${numero}`]);
      const f = (await leerFicha(tx, entidad, id, true))!;
      const nuevo: Record<string, string> = {};
      for (const [campo, valor] of Object.entries(body)) {
        if (valor === undefined) continue;
        if (!permitidos.includes(campo) || !claveDe(campo, valor))
          throw new DomainError('VALIDACION', undefined, { campo });
        const actual = claveDe(campo, (f as unknown as Record<string, string | null>)[campo] ?? null);
        if (actual === claveDe(campo, valor)) continue;
        if (actual)
          throw new DomainError(
            'CONFLICTO',
            'Ese dato ya consta con otro valor: aquí solo se completan los vacíos',
          );
        nuevo[campo] = campo === 'cif' ? normalizarCif(valor)! : valor.trim();
      }
      if (nuevo.cif) await this.exigirCifLibre(tx, id, nuevo.cif);
      if (entidad === 'veterinario') {
        const clave = claveVeterinario(nuevo.numColegiado ?? f.numColegiado, nuevo.colegio ?? f.colegio);
        if (clave && clave !== f.clave) {
          const [otro] = await tx
            .select({ id: veterinario.id })
            .from(veterinario)
            .where(and(eq(veterinario.clave, clave), ne(veterinario.id, id)));
          if (otro) throw new DomainError('CONFLICTO', 'Ya hay otra ficha con ese número y ese colegio');
          nuevo.clave = clave;
        }
      }
      if (!Object.keys(nuevo).length) return;
      const t = tablaContacto(entidad);
      // Con datos nuevos se puede volver a buscar en Siweb360 lo que quedó en duda sin contacto.
      const reabrir = f.siwebContactId === null && ['dudoso', 'fallido'].includes(f.siwebEstado);
      await tx
        .update(t)
        .set({ ...nuevo, ...(reabrir ? { siwebEstado: 'sin_registrar' as const, siwebMotivo: null } : {}) })
        .where(eq(t.id, id));
      await this.preparar(tx, entidad, id);
      const campos = Object.keys(nuevo).filter((k) => k !== 'clave');
      await this.auditar(tx, c, [{ accion: 'contacto_actualizar', entidad, id, despues: { campos } }]);
    });
    this.lanzar();
    return { ok: true };
  }

  // ── Coincidencias en Siweb360 ───────────────────────────────────────────────

  private exigirSiweb() {
    const contactos = this.siweb;
    const client = this.d.siweb?.client;
    if (!contactos || !client) throw new DomainError('SIWEB_NO_DISPONIBLE', 'Siweb360 no está configurado');
    return { contactos, client };
  }

  private async leer<T>(f: () => Promise<T>): Promise<T> {
    try {
      return await f();
    } catch (e) {
      if (e instanceof HttpError && e.kind === 'HTTP' && e.status === 404)
        throw new DomainError('NO_ENCONTRADO', 'Ese contacto no existe en Siweb360');
      throw new DomainError(
        'SIWEB_NO_DISPONIBLE',
        'Siweb360 no responde ahora. Vuelve a intentarlo en unos segundos.',
      );
    }
  }

  async candidatos(entidad: EntidadContacto, id: string): Promise<{ candidatos: ContactoEncontrado[] }> {
    const { contactos } = this.exigirSiweb();
    const f = await leerFicha(this.d.db, entidad, id);
    if (!f) throw new DomainError('NO_ENCONTRADO');
    const { lista } = await this.leer(() => contactos.candidatos(entidad, f));
    return { candidatos: lista.filter((x) => !x.deOtro).map((x) => encontrado(x.contacto)) };
  }

  async resolverContacto(
    entidad: EntidadContacto,
    id: string,
    body: ResolverContactoBody,
    c: ContextoPeticion,
  ) {
    if (body.accion === 'es_la_misma') return this.unirClinicas(entidad, id, body.fichaId, c);
    if (body.accion === 'visto' && !c.usuario.roles.includes('admin')) throw new DomainError('PROHIBIDO');
    let elegido: ContactDetail | null = null;
    if (body.accion !== 'visto') {
      const { contactos, client } = this.exigirSiweb();
      if (!contactos.activo) throw new DomainError('SIWEB_CONTACTOS_DESACTIVADO');
      if (body.accion === 'relacionar') elegido = await this.leer(() => client.contacto(body.contactId));
    }
    await this.d.db.transaction(async (tx) => {
      const t = tablaContacto(entidad);
      const f = await leerFicha(tx, entidad, id, true);
      if (!f) throw new DomainError('NO_ENCONTRADO');
      const exigir = (ok: boolean) => {
        if (!ok) throw new DomainError('CONFLICTO', 'Esto ya no está pendiente. Actualiza la lista.');
      };
      const detenido = ['dudoso', 'por_comprobar', 'fallido', 'no_disponible'].includes(f.siwebEstado);
      let cambios: Partial<Clinica> = {};
      let envio: OpcionesEnvio = {};
      if (body.accion === 'visto') {
        exigir(f.siwebMotivo === 'YA_ES_CLIENTE');
        cambios = { siwebMotivo: null };
      } else if (body.accion === 'escribir_notas') {
        exigir(f.siwebNotasPendientes && f.siwebEstado === 'registrado');
        envio = { escribir_notas: true };
      } else {
        exigir(detenido);
        const falta = faltaContacto(entidad, f);
        if (falta) throw new DomainError('CONTACTO_INCOMPLETO', undefined, { motivo: falta });
        cambios = { siwebEstado: 'pendiente', siwebMotivo: null };
        if (body.accion === 'crear_nuevo') {
          // Si el alta de la app llegó a existir, se retoma: crear otro lo duplicaría.
          exigir(!(f.siwebCreadoPorApp && f.siwebContactId !== null && f.siwebEstado !== 'no_disponible'));
          Object.assign(cambios, SIN_CONTACTO);
          envio = { crear: true };
        } else if (elegido) {
          Object.assign(cambios, await this.relacionar(tx, entidad, f, elegido));
        }
      }
      if (Object.keys(cambios).length) await tx.update(t).set(cambios).where(eq(t.id, id));
      if (body.accion !== 'visto') {
        // El envío que quedó en duda lo cierra esta decisión.
        await tx
          .update(outbox)
          .set({ status: 'resolved_manually', resolvedBy: c.usuario.id, resolution: body.accion })
          .where(
            and(
              eq(outbox.operation, OPERACION_CONTACTO),
              eq(outbox.entidadId, id),
              inArray(outbox.status, ['needs_reconciliation', 'failed']),
            ),
          );
        await this.siweb!.encolar(tx, entidad, id, envio);
      }
      await this.auditar(tx, c, [
        {
          accion: `contacto_resolver_${body.accion}`,
          entidad,
          id,
          despues: { estadoAnterior: f.siwebEstado, ...(elegido ? { contactId: elegido.id } : {}) },
        },
      ]);
    });
    this.lanzar();
    return { ok: true };
  }

  /** La clínica dudosa es `destinoId`: le pasa sus veterinarios, sus diferencias y los datos que aporte, y se borra. */
  private async unirClinicas(entidad: EntidadContacto, id: string, destinoId: string, c: ContextoPeticion) {
    if (entidad !== 'clinica') throw new DomainError('VALIDACION', 'Solo se pueden unir clínicas');
    await this.d.db.transaction(async (tx) => {
      // Mismo orden que al resolver una diferencia o guardar una receta: diferencias, veterinarios y clínicas.
      const difs = await tx
        .select()
        .from(contactoDiferencia)
        .where(
          or(
            eq(contactoDiferencia.clinicaId, id),
            and(eq(contactoDiferencia.entidad, 'clinica'), eq(contactoDiferencia.entidadId, id)),
          ),
        )
        .orderBy(asc(contactoDiferencia.createdAt), asc(contactoDiferencia.id))
        .for('update');
      await tx
        .select({ id: veterinario.id })
        .from(veterinario)
        .where(
          inArray(
            veterinario.id,
            tx
              .select({ id: veterinarioClinica.veterinarioId })
              .from(veterinarioClinica)
              .where(eq(veterinarioClinica.clinicaId, id)),
          ),
        )
        .orderBy(asc(veterinario.id))
        .for('update');
      const previa = await leerFicha(tx, 'clinica', id);
      if (!previa) throw new DomainError('NO_ENCONTRADO');
      await this.bloquearClaves(tx, this.clavesClinica(previa.nombre));
      const filas = await tx
        .select()
        .from(clinica)
        .where(inArray(clinica.id, [id, destinoId]))
        .orderBy(asc(clinica.createdAt), asc(clinica.id))
        .for('update');
      const dudosa = filas.find((x) => x.id === id);
      const destino = filas.find((x) => x.id === destinoId);
      if (!dudosa || !destino) throw new DomainError('NO_ENCONTRADO');
      if (!puedenUnirse(dudosa, destino))
        throw new DomainError('CONFLICTO', 'Estas dos clínicas no se pueden unir. Actualiza la lista.');

      const relaciones = await tx
        .select()
        .from(veterinarioClinica)
        .where(inArray(veterinarioClinica.clinicaId, [id, destinoId]))
        .orderBy(asc(veterinarioClinica.veterinarioId));
      const suyas = relaciones.filter((r) => r.clinicaId === id);
      for (const r of suyas) {
        const ya =
          r.hasta === null &&
          relaciones.find(
            (x) => x.clinicaId === destinoId && x.hasta === null && x.veterinarioId === r.veterinarioId,
          );
        if (ya) {
          await tx.delete(veterinarioClinica).where(eq(veterinarioClinica.id, r.id));
          await tx
            .update(veterinarioClinica)
            .set({ desde: min(ya.desde, r.desde) })
            .where(eq(veterinarioClinica.id, ya.id));
        } else
          await tx
            .update(veterinarioClinica)
            .set({ clinicaId: destinoId })
            .where(eq(veterinarioClinica.id, r.id));
      }

      const abiertas = difs.filter((d) => d.entidad === 'clinica' && d.estado === 'abierta');
      if (abiertas.length)
        await tx.delete(contactoDiferencia).where(
          inArray(
            contactoDiferencia.id,
            abiertas.map((d) => d.id),
          ),
        );
      await tx
        .update(contactoDiferencia)
        .set({ clinicaId: destinoId })
        .where(eq(contactoDiferencia.clinicaId, id));
      await tx
        .update(contactoDiferencia)
        .set({ entidadId: destinoId })
        .where(and(eq(contactoDiferencia.entidad, 'clinica'), eq(contactoDiferencia.entidadId, id)));
      // Antes de copiar sus datos: el CIF es único.
      await tx.delete(clinica).where(eq(clinica.id, id));

      // Lo que decía la dudosa se compara con la conocida como si llegara en una receta.
      const nuevo: Partial<Pick<Clinica, CampoContacto>> = {};
      const aportados = [
        ...CAMPOS_ENTIDAD.clinica.map((campo) => ({ campo, valor: dudosa[campo], recetaId: null })),
        ...abiertas.map((d) => ({
          campo: d.campo as CampoContacto,
          valor: d.valorNuevo,
          recetaId: d.recetaId,
        })),
      ];
      for (const { campo, valor, recetaId } of aportados) {
        const actual = nuevo[campo] ?? destino[campo];
        const res = compararCampo('clinica', campo, actual, valor);
        if (res === 'completar_app') nuevo[campo] = valor!;
        else if (res === 'distinto')
          await abrirDiferencia(tx, {
            entidad: 'clinica',
            entidadId: destinoId,
            campo,
            valorConocido: actual,
            valorNuevo: valor!,
            valorClave: claveCampo('clinica', campo, valor)!,
            origen: 'receta',
            recetaId,
          });
      }
      if (Object.keys(nuevo).length) await tx.update(clinica).set(nuevo).where(eq(clinica.id, destinoId));
      await this.confirmarClinica(tx, destinoId);

      const vets = new Set(suyas.filter((r) => r.hasta === null).map((r) => r.veterinarioId));
      for (const v of vets) await this.preparar(tx, 'veterinario', v);
      await this.preparar(tx, 'clinica', destinoId);
      await this.auditar(tx, c, [
        {
          accion: 'contacto_resolver_es_la_misma',
          entidad,
          id,
          despues: { estadoAnterior: dudosa.siwebEstado, clinicaId: destinoId, campos: Object.keys(nuevo) },
        },
      ]);
    });
    this.lanzar();
    return { ok: true };
  }

  private async relacionar(
    tx: DbOrTx,
    entidad: EntidadContacto,
    f: FichaContacto,
    elegido: ContactDetail,
  ): Promise<Partial<Clinica>> {
    const t = tablaContacto(entidad);
    const [otra] = await tx
      .select({ id: t.id })
      .from(t)
      .where(and(eq(t.siwebContactId, elegido.id), ne(t.id, f.id)));
    if (otra) throw new DomainError('CONTACTO_YA_RELACIONADO');
    if (f.siwebContactId === elegido.id) return {};
    // Alta sin respuesta que sí se guardó: es la nuestra si lleva el correo que se envió, y hay que terminarla.
    const enviado = correoTecnico(entidad, entidad === 'veterinario' ? (f.numColegiado ?? '') : f.id);
    const nuestra =
      f.siwebEstado === 'por_comprobar' &&
      f.siwebContactId === null &&
      elegido.email_general?.trim().toLowerCase() === enviado;
    return {
      ...SIN_CONTACTO,
      siwebContactId: elegido.id,
      siwebCreadoPorApp: nuestra,
      siwebMotivo:
        !nuestra && elegido.tipo_relacion?.trim().toLowerCase() === 'cliente' ? 'YA_ES_CLIENTE' : null,
    };
  }

  // ── Formulario de la receta ─────────────────────────────────────────────────

  async conocido(numColegiado: string, colegio?: string | null): Promise<VeterinarioConocido | null> {
    const num = claveNumColegiado(numColegiado);
    if (!num) return null;
    const filas = await this.d.db
      .select()
      .from(veterinario)
      .where(sql`upper(regexp_replace(${veterinario.numColegiado}, '\\s', '', 'g')) = ${num}`);
    const col = claveColegio(colegio);
    const posibles = col ? filas.filter((f) => claveColegio(f.colegio) === col) : filas;
    // El mismo número en dos colegios: no se sabe de quién es.
    if (posibles.length !== 1) return null;
    const f = posibles[0]!;
    const vigentes = await this.vigentes(this.d.db, f.id);
    return {
      id: f.id,
      nombre: f.nombre,
      numColegiado: f.numColegiado,
      colegio: f.colegio,
      telefono: f.telefono,
      email: esCorreoTecnico(f.email) ? null : f.email,
      clinicas: vigentes.map((v) => ({ id: v.c.id, nombre: v.c.nombre, direccion: v.c.direccion })),
    };
  }

  async buscar(texto: string, tipo: EntidadContacto): Promise<BuscarContactosRespuesta> {
    // shortcut: recorre todas las fichas (cientos); con miles, columna normalizada e índice.
    const clave = claveClinica(texto);
    const t = tablaContacto(tipo);
    const propias = (
      clave ? ((await this.d.db.select().from(t).orderBy(asc(t.nombre))) as FichaContacto[]) : []
    )
      .filter((f) => claveClinica(f.nombre)?.includes(clave!))
      .slice(0, 10);
    const resultados: ContactoEncontrado[] = propias.map((f) => ({
      origen: 'app',
      contactId: f.siwebContactId,
      nombre: f.nombre,
      telefono: f.telefono,
      email: esCorreoTecnico(f.email) ? null : f.email,
      cif: f.cif ?? null,
      direccion: tipo === 'clinica' ? (f.direccion ?? null) : null,
      ciudad: f.ciudad ?? null,
      numColegiado: f.numColegiado ?? null,
      colegio: f.colegio ?? null,
      tipoRelacion: null,
    }));
    let siwebDisponible = false;
    const client = this.d.siweb?.client;
    if (client)
      try {
        const vistos = new Set(resultados.map((x) => x.contactId));
        const { contactos } = await client.buscarContactos(texto, 10);
        resultados.push(...contactos.filter((x) => !vistos.has(x.id)).map(encontrado));
        siwebDisponible = true;
      } catch {
        // Sin Siweb360 valen los de la app.
      }
    return { resultados: resultados.slice(0, 10), siwebDisponible };
  }

  async datos(contactId: number): Promise<ContactoEncontrado> {
    const { client } = this.exigirSiweb();
    return encontrado(await this.leer(() => client.contacto(contactId)));
  }

  // ── Conciliación ────────────────────────────────────────────────────────────

  /** Reserva la ejecución y la hace en segundo plano. */
  async conciliar(c: ContextoPeticion): Promise<{ id: string }> {
    const { contactos } = this.exigirSiweb();
    const id = await contactos.iniciarConciliacion('manual', c.usuario.id);
    void contactos
      .conciliar(id)
      .then(() => contactos.despachar())
      .catch(() => {});
    return { id };
  }

  async conciliaciones(): Promise<ConciliacionContactos[]> {
    const filas = await this.d.db
      .select()
      .from(contactoConciliacion)
      .orderBy(desc(contactoConciliacion.inicio))
      .limit(20);
    return filas.map((f) => ({
      id: f.id,
      origen: f.origen,
      inicio: f.inicio.toISOString(),
      fin: f.fin?.toISOString() ?? null,
      estado: f.estado,
      resumen: f.resumen,
    }));
  }
}

/** Sin contacto propio en Siweb360: borrarla no deja allí un proveedor suelto. */
const esDudosa = (c: Clinica) => c.siwebEstado === 'dudoso' && c.siwebContactId === null;

/** Mismo nombre y ningún CIF que diga que son dos. */
const puedenUnirse = (dudosa: Clinica, otra: Clinica) =>
  esDudosa(dudosa) &&
  dudosa.id !== otra.id &&
  dudosa.nombreClave === otra.nombreClave &&
  compararCampo('clinica', 'cif', dudosa.cif, otra.cif) !== 'distinto';

const SIN_CONTACTO = {
  siwebContactId: null,
  siwebCreadoPorApp: false,
  siwebNotasAt: null,
  siwebNotasPendientes: false,
} satisfies Partial<Clinica>;

function encontrado(c: ContactDetail): ContactoEncontrado {
  const bloque = leerNotas(c.notas).bloque;
  return {
    origen: 'siweb',
    contactId: c.id,
    nombre: c.nombre_empresa ?? '',
    telefono: limpio(c.telefono_principal),
    email: esCorreoTecnico(c.email_general) ? null : limpio(c.email_general),
    cif: limpio(c.cif),
    direccion: limpio(c.direccion),
    ciudad: limpio(c.ciudad),
    numColegiado: bloque?.numColegiado ?? null,
    colegio: bloque?.colegio ?? null,
    tipoRelacion: limpio(c.tipo_relacion),
  };
}
