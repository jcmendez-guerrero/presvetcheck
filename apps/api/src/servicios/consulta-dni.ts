import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm';
import { appendAudit, auditEvent, usuario, type DbOrTx } from '@mmx/db';
import { contieneDni } from '@mmx/domain';
import {
  ILEGIBLE,
  RegistrosService,
  aCsv,
  aXlsx,
  rangoMadrid,
  tablaTodasSalidas,
  type Salida,
} from '@mmx/reports';
import {
  ACCIONES_DNI,
  DomainError,
  RULE_FILES,
  type ApunteConsultaDni,
  type FiltrosDni,
  type JustificacionDni,
  type PeticionConsultaDni,
  type PeticionExportacionDni,
  type RespuestaConsultaDni,
} from '@mmx/shared';
import type { FastifyBaseLogger } from 'fastify';
import { ahoraDe, type AppDeps } from '../deps';
import { SIN_NOMBRE } from '../plugins/auth';
import type { ContextoPeticion } from './recetas';

type Entidad = 'salida' | 'registro_salidas';

/** Guarda el nombre de quien actúa: los apuntes solo llevan su código. */
export async function recordarNombre(tx: DbOrTx, { id, nombre }: { id: string; nombre: string }) {
  if (nombre === SIN_NOMBRE) return;
  await tx
    .insert(usuario)
    .values({ entraOid: id, nombre })
    .onConflictDoUpdate({ target: usuario.entraOid, set: { nombre } });
}

/**
 * Único camino para ver un DNI completo una vez dispensado (specs/023): administración con doble factor, motivo
 * legal y apunte en la auditoría. El apunte se confirma siempre ANTES de entregar el dato.
 */
export class ConsultaDniService {
  private readonly reg: RegistrosService;
  constructor(private readonly d: AppDeps) {
    this.reg = new RegistrosService({ ...d, rules: d.rules.bundle });
  }

  motivos() {
    const { fichero } = RULE_FILES.motivosDni;
    const hash = this.d.rules.files.find((f) => f.fichero === fichero)!.hash.slice(0, 8);
    return {
      version: `${fichero.replace(/\.yaml$/, '')}@${hash}`,
      motivos: this.d.rules.bundle.motivosDni.motivos.map((m) => ({
        codigo: m.codigo,
        texto: m.texto,
        exigeExplicacion: m.exige_explicacion,
      })),
    };
  }

  /** Rol y doble factor. El intento denegado se apunta; si el apunte falla, se deniega igual. */
  async exigirPermiso(
    c: ContextoPeticion,
    entidad: Entidad,
    entidadId: string | null,
    log: FastifyBaseLogger,
  ): Promise<void> {
    const causa = !c.usuario.roles.includes('admin') ? 'rol' : !c.usuario.mfa ? 'mfa' : null;
    if (!causa) return;
    try {
      await this.apuntar(c, ACCIONES_DNI.denegado, entidad, entidadId, { causa });
    } catch {
      log.error('no se pudo apuntar una consulta de DNI denegada');
    }
    throw new DomainError(
      'PROHIBIDO',
      causa === 'rol'
        ? 'El DNI completo solo lo consulta administración'
        : 'Ver el DNI completo exige haber entrado con doble factor (MFA)',
    );
  }

  async consultar(p: PeticionConsultaDni, c: ContextoPeticion): Promise<RespuestaConsultaDni> {
    const justificacion = this.validarJustificacion(p);
    const dni = await this.reg.dniDeSalida(p.salidaId);
    if (!dni)
      throw new DomainError(
        'NO_ENCONTRADO',
        'Esta salida no está en el registro. Si tenía más de 5 años, sus datos ya no se conservan.',
      );
    const numDni = [dni.propietario, dni.retira].filter(Boolean).length;
    if (numDni === 0) throw new DomainError('DNI_NO_CONSTA');
    await this.apuntar(c, ACCIONES_DNI.consulta, 'salida', p.salidaId, { ...justificacion, numDni });
    return dni;
  }

  async vistaPrevia(f: FiltrosDni) {
    const salidas = await this.salidas(f);
    return { salidas: salidas.length, dnis: contarDnis(salidas) };
  }

  /** El fichero se prepara en memoria y no se guarda copia. */
  async exportar(p: PeticionExportacionDni, c: ContextoPeticion): Promise<Buffer | string> {
    const justificacion = this.validarJustificacion(p);
    const salidas = await this.salidas(p);
    const numDni = contarDnis(salidas);
    if (numDni === 0) throw new DomainError('DNI_NO_CONSTA');
    const tabla = tablaTodasSalidas(salidas, { incluirPropietario: true, dniRetira: true });
    const fichero = p.formato === 'csv' ? aCsv(tabla) : await aXlsx([tabla]);
    await this.apuntar(c, ACCIONES_DNI.exportacion, 'registro_salidas', null, {
      ...justificacion,
      desde: p.desde,
      hasta: p.hasta,
      cn: p.cn,
      lote: p.lote,
      formato: p.formato,
      numSalidas: salidas.length,
      numDni,
    });
    return fichero;
  }

  /** Rastro de consultas, exportaciones e intentos denegados, del más reciente al más antiguo. */
  async listar(desde: string, hasta: string): Promise<ApunteConsultaDni[]> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const filas = await this.d.db
      .select({ e: auditEvent, nombre: usuario.nombre })
      .from(auditEvent)
      .leftJoin(usuario, eq(usuario.entraOid, auditEvent.actor))
      .where(
        and(
          inArray(auditEvent.accion, Object.values(ACCIONES_DNI)),
          gte(auditEvent.at, ini),
          lt(auditEvent.at, fin),
        ),
      )
      .orderBy(desc(auditEvent.seq));
    // shortcut: el texto sale de la lista vigente; si una versión nueva quita un código, leerlo de regla_version.
    const textos = new Map(this.motivos().motivos.map((m) => [m.codigo, m.texto]));
    return filas.map(({ e, nombre }) => {
      const x = (e.despues ?? {}) as Record<string, string | number | null | undefined>;
      const t = (k: string) => (x[k] as string | null | undefined) ?? null;
      const n = (k: string) => (x[k] as number | null | undefined) ?? null;
      const motivo = t('motivo');
      return {
        at: e.at.toISOString(),
        actor: e.actor,
        nombre: nombre ?? e.actor,
        resultado: e.accion === ACCIONES_DNI.denegado ? 'denegada' : 'concedida',
        tipo: e.entidad === 'salida' ? 'consulta' : 'exportacion',
        motivo,
        motivoTexto: motivo && (textos.get(motivo) ?? null),
        motivoVersion: t('motivoVersion'),
        referencia: t('referencia'),
        destinatario: t('destinatario'),
        explicacion: t('explicacion'),
        alcance: {
          salidaId: e.entidad === 'salida' ? e.entidadId : null,
          desde: t('desde'),
          hasta: t('hasta'),
          cn: t('cn'),
          lote: t('lote'),
          numSalidas: n('numSalidas'),
        },
        numDni: n('numDni'),
      };
    });
  }

  /** El rastro no puede llevar un DNI, así que tampoco sus textos libres. */
  private validarJustificacion(j: JustificacionDni) {
    const { version, motivos } = this.motivos();
    const motivo = motivos.find((m) => m.codigo === j.motivo);
    if (!motivo) throw campoNoValido('motivo', 'Elige un motivo de la lista');
    if (motivo.exigeExplicacion && (j.explicacion?.length ?? 0) < 10)
      throw campoNoValido('explicacion', 'Este motivo necesita una explicación de al menos 10 caracteres');
    for (const campo of ['referencia', 'destinatario', 'explicacion'] as const)
      if (contieneDni(j[campo] ?? ''))
        throw campoNoValido(campo, 'No escribas un DNI o NIE: este texto queda guardado en el registro');
    return {
      motivo: motivo.codigo,
      motivoVersion: version,
      referencia: j.referencia,
      destinatario: j.destinatario,
      explicacion: j.explicacion || null,
    };
  }

  /** Salidas que cumplen los filtros. Si un DNI de ellas no se puede leer, no se entrega una lista incompleta. */
  private async salidas(f: FiltrosDni): Promise<Salida[]> {
    const lote = f.lote?.toUpperCase();
    // Sin el 7.º dígito (de control): el mismo medicamento puede constar con 6 o con 7.
    const cn = f.cn?.slice(0, 6);
    const todas = await this.reg.salidas(f.desde, f.hasta, { incluirPropietario: true, dniCompleto: true });
    const pedidas = todas.filter(
      (s) => (!cn || s.cn.slice(0, 6) === cn) && (!lote || s.lote.trim().toUpperCase() === lote),
    );
    if (pedidas.some((s) => s.propietario?.dni === ILEGIBLE || s.dniRetira === ILEGIBLE))
      throw new DomainError('DNI_ILEGIBLE');
    return pedidas;
  }

  private apuntar(
    c: ContextoPeticion,
    accion: string,
    entidad: Entidad,
    entidadId: string | null,
    despues: Record<string, unknown>,
  ) {
    return this.d.db.transaction(async (tx) => {
      // El nombre va aparte: el apunte no se puede corregir ni borrar (FR-015a).
      await recordarNombre(tx, c.usuario);
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion,
        entidad,
        entidadId,
        despues,
        at: ahoraDe(this.d),
        ip: c.ip,
        userAgent: c.userAgent,
      });
    });
  }
}

const contarDnis = (salidas: Salida[]) =>
  salidas.reduce((n, s) => n + (s.propietario?.dni ? 1 : 0) + (s.dniRetira ? 1 : 0), 0);

const campoNoValido = (campo: string, mensaje: string) => new DomainError('VALIDACION', mensaje, { campo });
