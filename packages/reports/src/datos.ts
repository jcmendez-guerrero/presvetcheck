import { and, asc, eq, gt, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import {
  cimavetMedicamento,
  entradaImportada,
  importacion,
  salidaImportada,
  conciliacion,
  cimavetPresentacion,
  discrepancia,
  dispensacion,
  movimientoJustificacion,
  siwebMovimiento,
  distribuidor,
  maskDni,
  plataformaRecetaElectronica,
  propietario,
  receta,
  recepcion,
  recepcionLinea,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  sustitucion,
  veterinario,
} from '@mmx/db';
import type { ColumnCipher, Db } from '@mmx/db';
import { ocultarConocidos, taparDnis } from '@mmx/domain';
import { fechaEntrada, type Baja, type Entrada, type MovimientoPsicotropo } from './entradas';
import {
  DomainError,
  TEXTO_MOTIVO,
  TEXTO_MOTIVO_RETIRADA,
  rangoMadrid,
  type MotivoJustificacion,
  type MotivoRetirada,
} from '@mmx/shared';

/**
 * Fecha con la que cuenta una entrada en los registros: la de recepción (cuando llega el producto), no la de
 * compra del albarán o la factura. Si no se registró la recepción, se usa la de compra.
 */
export const fechaEntradaRecepcion = sql<string>`coalesce(${recepcion.fechaRecepcion}, ${recepcion.fechaCompra})`;
const fechaEntradaImportada = sql<string>`coalesce(${entradaImportada.fechaRecepcion}, ${entradaImportada.fecha})`;
import type { Salida } from './salidas';

/**
 * Fecha con la que una salida cuenta en el registro: la original si la entrega fue en el pasado (12:00 UTC cae
 * siempre en ese mismo día en Madrid); si no, la de la venta.
 */
const fechaRegistro = sql`coalesce((${dispensacion.fechaOriginal} + time '12:00') at time zone 'UTC', ${dispensacion.fechaVenta})`;
/** Libro de psicótropos: la salida cuenta en su fecha de registro; una anulación, el día en que se anula. */
const fechaMovimiento = sql`case when ${dispensacion.anulaDispensacionId} is null then ${fechaRegistro} else ${dispensacion.fechaVenta} end`;

// Se mantiene la exportación desde @mmx/reports (la usan el worker y la API).
export { rangoMadrid };

/** DNI del titular tal como está guardado en la receta (cifrado), sin descifrarlo. */
function dniTitularEnc(conf: unknown): string | null {
  const c = conf as { _cifrado?: boolean; titular?: Record<string, string | null> } | null;
  return c?._cifrado ? (c.titular?.dni ?? null) : null;
}

/** Lo que se enseña en lugar de un dato cifrado dañado: uno solo no puede impedir ver el resto del registro. */
export const ILEGIBLE = 'no se puede leer';

/** Texto que escribe el personal (motivos, notas): en registros y reportes va sin los DNI que lleve (specs/023). */
export const textoSinDni = (t: string | null) => t && taparDnis(t);

function lector(c: ColumnCipher, dniCompleto: boolean) {
  const leer = (enc: string | null | undefined) => {
    try {
      return c.decrypt(enc);
    } catch {
      return ILEGIBLE;
    }
  };
  const leerDni = (enc: string | null | undefined) => {
    const dni = leer(enc);
    return dniCompleto || dni === ILEGIBLE ? dni : maskDni(dni);
  };
  /** Datos del propietario; `retiraEnc` es el otro documento de la salida. Sin DNI completo, tampoco en los textos. */
  const propietario = (
    enc: Record<'nombre' | 'movil' | 'dni' | 'direccion', string | null | undefined>,
    retiraEnc?: string | null,
  ): Salida['propietario'] => {
    const conocidos = dniCompleto ? [] : [leer(enc.dni), leer(retiraEnc)].filter((d) => d !== ILEGIBLE);
    const texto = (e: string | null | undefined) => {
      const t = leer(e);
      return dniCompleto || !t ? t : ocultarConocidos(t, conocidos);
    };
    const out = {
      nombre: texto(enc.nombre),
      movil: texto(enc.movil),
      dni: leerDni(enc.dni),
      direccion: texto(enc.direccion),
    };
    return Object.values(out).some(Boolean) ? out : null;
  };
  return { leerDni, propietario };
}

/**
 * Titular de la receta (cifrado en la confirmación) para las salidas con receta: se lee al exportar, así que
 * incluye lo transcrito después de dispensar (dispensación ágil).
 */
function titularDeReceta(
  conf: unknown,
  { propietario }: ReturnType<typeof lector>,
  retiraEnc: string | null,
): Salida['propietario'] {
  const t = (conf as { _cifrado?: boolean; titular?: Record<string, string | null> } | null)?.titular;
  if (!t || !(conf as { _cifrado?: boolean })._cifrado) return null;
  return propietario({ nombre: t.nombre, movil: t.telefono, dni: t.dni, direccion: t.direccion }, retiraEnc);
}

/** Consultas de los registros de entradas y salidas (API y reportes semanales). */
export class RegistrosService {
  constructor(private readonly d: { db: Db; cipher: ColumnCipher }) {}

  /** Salidas del periodo, con anulaciones marcadas. Datos del propietario solo si se piden. */
  async salidas(
    desde: string,
    hasta: string,
    opts: { incluirPropietario: boolean; dniCompleto: boolean },
  ): Promise<Salida[]> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const filas = await this.d.db
      .select({
        d: dispensacion,
        r: receta,
        v: veterinario,
        p: propietario,
        pl: plataformaRecetaElectronica,
        s: sustitucion,
        cc: conciliacion,
      })
      .from(dispensacion)
      .leftJoin(receta, eq(receta.id, dispensacion.recetaId))
      .leftJoin(veterinario, eq(veterinario.id, receta.veterinarioId))
      .leftJoin(propietario, eq(propietario.id, dispensacion.propietarioId))
      .leftJoin(plataformaRecetaElectronica, eq(plataformaRecetaElectronica.id, receta.plataformaId))
      .leftJoin(sustitucion, eq(sustitucion.id, dispensacion.sustitucionId))
      .leftJoin(conciliacion, eq(conciliacion.dispensacionId, dispensacion.id))
      .where(
        and(
          // ISO y no Date: la expresión no tiene tipo y postgres-js no serializa un Date sin él (specs/012).
          gte(fechaRegistro, ini.toISOString()),
          lt(fechaRegistro, fin.toISOString()),
          sql`${dispensacion.anulaDispensacionId} is null`,
        ),
      )
      .orderBy(asc(fechaRegistro));
    const anuladas = new Set(
      (
        await this.d.db
          .select({ id: dispensacion.anulaDispensacionId })
          .from(dispensacion)
          .where(sql`${dispensacion.anulaDispensacionId} is not null`)
      ).map((x) => x.id),
    );
    const conDiscrepancia = new Set(
      (
        await this.d.db
          .select({ datos: discrepancia.datos })
          .from(discrepancia)
          .where(eq(discrepancia.estado, 'abierta'))
      )
        .map((x) => (x.datos as { dispensacionId?: string | null }).dispensacionId)
        .filter(Boolean),
    );
    const lee = lector(this.d.cipher, opts.dniCompleto);
    const propias: Salida[] = filas.map(({ d, r, v, p, pl, s, cc }) => {
      const firma = (s?.autorizacion as { firma?: { garante?: string } } | null)?.firma?.garante ?? null;
      return {
        id: d.id,
        canal: d.canal as Salida['canal'],
        conReceta: d.conReceta,
        nombreFarmaco: d.nombreFarmaco,
        principioActivo: d.principioActivoTxt,
        forma: d.formaTxt,
        especie: d.especieTxt,
        // Entregas pasadas (alta manual, modo retrospectivo): cuentan en su fecha original.
        fechaVenta: d.fechaOriginal ?? d.fechaVenta,
        caducidad: d.caducidad,
        lote: d.lote,
        cn: d.cn,
        unidades: d.unidades,
        unidadesTexto: d.unidadesTexto,
        fechaReceta: r?.fechaEmision ?? null,
        numeroReceta: r?.numero ?? null,
        veterinario: v?.nombre ?? null,
        numColegiado: v?.numColegiado ?? r?.numColegiado ?? null,
        clinica: v?.clinica ?? null,
        direccionVeterinario: v?.direccion ?? null,
        propietario: !opts.incluirPropietario
          ? null
          : p
            ? lee.propietario(
                { nombre: p.nombreEnc, movil: p.movilEnc, dni: p.dniEnc, direccion: p.direccionEnc },
                d.dniRetiraEnc,
              )
            : titularDeReceta(r?.confirmacion, lee, d.dniRetiraEnc),
        dniRetira: opts.incluirPropietario ? lee.leerDni(d.dniRetiraEnc) : null,
        tieneDni: !!(d.dniRetiraEnc || (p ? p.dniEnc : dniTitularEnc(r?.confirmacion))),
        tipoReceta: r?.tipo ?? null,
        plataforma: pl?.nombre ?? null,
        esSustitucion: d.esSustitucion,
        forzado: d.forzado,
        altaManual: r?.origen === 'manual',
        altaManualDetalle:
          r?.origen === 'manual'
            ? {
                fecha: r.createdAt,
                motivo: textoSinDni(r.motivoAlta),
                custodia: textoSinDni(r.custodiaPapel),
              }
            : null,
        defectosForzados: d.defectosForzados ?? [],
        medicamentoPrescrito: d.nombrePrescrito ?? d.cnPrescrito,
        autorizadoPor: firma,
        empleado: d.empleado,
        metodoCaptura: d.metodoCaptura,
        anulada: anuladas.has(d.id),
        registro: !r
          ? 'no aplica'
          : (r.confirmacion as { registroDiferido?: boolean } | null)?.registroDiferido &&
              !r.registroCompletadoAt
            ? 'pendiente'
            : 'completo',
        conciliacion: cc ? 'conciliada' : conDiscrepancia.has(d.id) ? 'discrepancia' : 'pendiente',
      };
    });
    return [...propias, ...(await this.salidasImportadas(desde, hasta, opts))].sort(
      (a, b) => new Date(a.fechaVenta).getTime() - new Date(b.fechaVenta).getTime(),
    );
  }

  /**
   * DNI completos de una salida del registro, propia o importada (specs/023). `null` si no existe. Quien llama
   * comprueba antes el permiso y la justificación, y guarda el apunte antes de entregarlos.
   */
  async dniDeSalida(id: string): Promise<{ propietario: string | null; retira: string | null } | null> {
    const [propia] = await this.d.db
      .select({
        retira: dispensacion.dniRetiraEnc,
        propietarioId: propietario.id,
        dni: propietario.dniEnc,
        conf: receta.confirmacion,
      })
      .from(dispensacion)
      .leftJoin(receta, eq(receta.id, dispensacion.recetaId))
      .leftJoin(propietario, eq(propietario.id, dispensacion.propietarioId))
      .where(and(eq(dispensacion.id, id), sql`${dispensacion.anulaDispensacionId} is null`));
    const [importada] = propia
      ? []
      : await this.d.db
          .select({ dni: salidaImportada.propietarioDniEnc })
          .from(salidaImportada)
          .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
          .where(and(eq(salidaImportada.id, id), sql`${importacion.anuladaAt} is null`));
    if (!propia && !importada) return null;
    const enc = propia ? (propia.propietarioId ? propia.dni : dniTitularEnc(propia.conf)) : importada!.dni;
    try {
      return {
        propietario: this.d.cipher.decrypt(enc),
        retira: this.d.cipher.decrypt(propia?.retira),
      };
    } catch {
      throw new DomainError('DNI_ILEGIBLE');
    }
  }

  /** Salidas anteriores a la app importadas de Excel (sin las importaciones anuladas). */
  private async salidasImportadas(
    desde: string,
    hasta: string,
    opts: { incluirPropietario: boolean; dniCompleto: boolean },
  ): Promise<Salida[]> {
    const filas = await this.d.db
      .select({ s: salidaImportada, i: importacion })
      .from(salidaImportada)
      .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
      .where(
        and(
          gte(salidaImportada.fecha, desde),
          sql`${salidaImportada.fecha} <= ${hasta}`,
          sql`${importacion.anuladaAt} is null`,
        ),
      )
      .orderBy(asc(salidaImportada.fecha), asc(salidaImportada.fila));
    const lee = lector(this.d.cipher, opts.dniCompleto);
    return filas.map(({ s, i }) => {
      return {
        id: s.id,
        canal: s.plantilla === 'C' ? 'online' : 'presencial',
        conReceta: s.plantilla === 'A',
        nombreFarmaco: s.nombreFarmaco,
        principioActivo: s.principioActivo,
        forma: s.forma,
        especie: s.especie,
        fechaVenta: s.fecha,
        caducidad: s.caducidad,
        lote: s.lote ?? '',
        cn: s.cn ?? '',
        unidades: s.unidades ?? 0,
        unidadesTexto: s.unidadesTexto,
        fechaReceta: s.fechaReceta,
        numeroReceta: s.numeroReceta,
        veterinario: s.veterinario,
        numColegiado: s.numColegiado,
        clinica: s.clinica,
        direccionVeterinario: s.direccionVeterinario,
        propietario: opts.incluirPropietario
          ? lee.propietario({
              nombre: s.propietarioNombreEnc,
              movil: s.propietarioMovilEnc,
              dni: s.propietarioDniEnc,
              direccion: s.propietarioDireccionEnc,
            })
          : null,
        dniRetira: null,
        tieneDni: !!s.propietarioDniEnc,
        altaManual: false,
        tipoReceta: null,
        plataforma: null,
        esSustitucion: false,
        forzado: false,
        defectosForzados: [],
        medicamentoPrescrito: null,
        autorizadoPor: null,
        empleado: i.creadaPor,
        metodoCaptura: 'importado',
        anulada: false,
        registro: 'completo',
        conciliacion: 'no aplica',
      } satisfies Salida;
    });
  }

  async entradas(desde: string, hasta: string): Promise<Entrada[]> {
    const filas = await this.d.db
      .select({ l: recepcionLinea, r: recepcion, dist: distribuidor })
      .from(recepcionLinea)
      .innerJoin(recepcion, eq(recepcion.id, recepcionLinea.recepcionId))
      .innerJoin(distribuidor, eq(distribuidor.id, recepcion.distribuidorId))
      // Solo medicamentos: el registro de entradas es obligatorio para ellos; los demás productos no van (SPEC §4.9).
      .where(
        and(
          sql`${fechaEntradaRecepcion} >= ${desde}`,
          sql`${fechaEntradaRecepcion} <= ${hasta}`,
          inArray(recepcion.estado, ['FINALIZADA', 'SINCRONIZADA', 'ERROR_SINCRONIZACION']),
          eq(recepcionLinea.tipo, 'medicamento'),
        ),
      )
      .orderBy(asc(fechaEntradaRecepcion), asc(recepcionLinea.numero));
    const propias: Entrada[] = filas.map(({ l, r, dist }) => ({
      recepcionId: r.id,
      distribuidor: dist.nombre,
      albaran: r.albaran,
      fechaCompra: r.fechaCompra,
      nombreFarmaco: l.nombreFarmaco,
      principioActivo: l.principioActivoTxt,
      forma: l.formaTxt,
      cn: l.cn,
      lote: l.lote,
      caducidad: l.caducidad,
      unidades: l.unidades,
      precioNetoCompra: l.precioNetoCompra,
      ivaPct: l.ivaPct,
      rePct: l.rePct,
      precioCoste: l.precioCoste,
      seriales: l.seriales ?? [],
      origenDatos: l.origenDatos,
      empleado: l.empleado,
      fechaRecepcion: r.fechaRecepcion,
      actualizarPrecio: l.actualizarPrecio,
    }));
    // Entradas anteriores a la app importadas de Excel (sin las importaciones anuladas).
    const importadas = await this.d.db
      .select({ e: entradaImportada, i: importacion })
      .from(entradaImportada)
      .innerJoin(importacion, eq(importacion.id, entradaImportada.importacionId))
      .where(
        and(
          sql`${fechaEntradaImportada} >= ${desde}`,
          sql`${fechaEntradaImportada} <= ${hasta}`,
          sql`${importacion.anuladaAt} is null`,
        ),
      )
      .orderBy(asc(fechaEntradaImportada), asc(entradaImportada.fila));
    const otras: Entrada[] = importadas.map(({ e, i }) => ({
      recepcionId: i.id,
      distribuidor: e.distribuidor,
      albaran: e.albaran,
      fechaCompra: e.fecha,
      fechaRecepcion: e.fechaRecepcion,
      nombreFarmaco: e.nombreFarmaco,
      principioActivo: e.principioActivo,
      forma: e.forma,
      cn: e.cn,
      lote: e.lote,
      caducidad: e.caducidad,
      unidades: e.unidades,
      precioNetoCompra: e.precioNetoCompra,
      ivaPct: e.ivaPct,
      rePct: e.rePct,
      precioCoste: e.precioCoste,
      seriales: [],
      origenDatos: 'importado',
      empleado: i.creadaPor,
    }));
    return [...propias, ...otras].sort((a, b) => fechaEntrada(a).localeCompare(fechaEntrada(b)));
  }

  /**
   * Bajas: salidas de medicamentos en Siweb360 justificadas con un motivo (specs/011, FR-009d), por fecha del
   * movimiento. Una justificación sustituida aparece como baja y como anulación; la vigente, como baja.
   */
  async bajas(desde: string, hasta: string): Promise<Baja[]> {
    return [
      ...((await this.justificadosConMotivo(desde, hasta, 'salida')) as Baja[]),
      ...(await this.retiradasComoBajas(desde, hasta)),
    ];
  }

  /**
   * Retiradas con albarán (specs/018): cada línea es una BAJA en la fecha de la retirada; si la retirada se anula,
   * una ANULACIÓN BAJA en la fecha de la anulación. El movimiento de Siweb360 que la vincula (AUTO_RETIRADA) no
   * añade otra baja: solo cuentan las justificaciones con MOTIVO.
   */
  private async retiradasComoBajas(desde: string, hasta: string): Promise<Baja[]> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const filas = await this.d.db
      .select({ l: retiradaLinea, r: retirada, a: retiradaAnulacion, dist: distribuidor.nombre })
      .from(retiradaLinea)
      .innerJoin(retirada, eq(retirada.id, retiradaLinea.retiradaId))
      .leftJoin(retiradaAnulacion, eq(retiradaAnulacion.retiradaId, retirada.id))
      .leftJoin(distribuidor, eq(distribuidor.id, retiradaLinea.distribuidorId))
      .where(
        or(
          and(gte(retirada.fecha, desde), lte(retirada.fecha, hasta)),
          and(gte(retiradaAnulacion.at, ini), lt(retiradaAnulacion.at, fin)),
        ),
      );
    return filas.flatMap(({ l, r, a, dist }) => {
      const baja: Baja = {
        fecha: r.fecha,
        tipo: 'BAJA',
        cn: l.cn,
        nombre: l.nombre,
        nregistro: l.nregistro,
        lote: l.lote,
        caducidad: l.caducidad,
        unidades: l.unidades,
        motivo: TEXTO_MOTIVO_RETIRADA[l.motivo as MotivoRetirada] ?? l.motivo,
        proveedor: dist ?? l.proveedorTexto,
        nota: textoSinDni(
          [l.referenciaAlerta && `Alerta ${l.referenciaAlerta}`, l.nota].filter(Boolean).join(' · ') || null,
        ),
        referencia: r.numero,
        orden: l.numero,
        origen: r.importacionId ? 'importado' : 'app',
      };
      const enRango = r.fecha >= desde && r.fecha <= hasta;
      const anulada =
        a && a.at >= ini && a.at < fin ? [{ ...baja, tipo: 'ANULACIÓN BAJA' as const, fecha: a.at }] : [];
      return [...(enRango ? [baja] : []), ...anulada];
    });
  }

  /**
   * Movimientos de Siweb360 justificados con motivo, de salida (BAJA) o de entrada (ALTA). Las altas solo van al
   * registro de psicótropos (specs/011, FR-009e, DUDA-30).
   */
  private async justificadosConMotivo(
    desde: string,
    hasta: string,
    sentido: 'salida' | 'entrada',
  ): Promise<(Omit<Baja, 'tipo'> & { tipo: Baja['tipo'] | 'ALTA' | 'ANULACIÓN ALTA' })[]> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const [tipo, anulacion] =
      sentido === 'salida' ? (['BAJA', 'ANULACIÓN BAJA'] as const) : (['ALTA', 'ANULACIÓN ALTA'] as const);
    const filas = await this.d.db
      .select({ j: movimientoJustificacion, m: siwebMovimiento, p: cimavetPresentacion })
      .from(movimientoJustificacion)
      .innerJoin(siwebMovimiento, eq(siwebMovimiento.id, movimientoJustificacion.movimientoId))
      .leftJoin(cimavetPresentacion, eq(cimavetPresentacion.cn, siwebMovimiento.cn))
      .where(
        and(
          eq(movimientoJustificacion.tipo, 'MOTIVO'),
          sentido === 'salida' ? lt(siwebMovimiento.quantity, 0) : gt(siwebMovimiento.quantity, 0),
          gte(siwebMovimiento.createdAtSiweb, ini),
          lt(siwebMovimiento.createdAtSiweb, fin),
        ),
      );
    // Todas las justificaciones de esos movimientos (también vínculos), para saber cuáles se sustituyeron y en qué
    // orden.
    const movs = [...new Set(filas.map((f) => f.m.id))];
    const cadena = movs.length
      ? await this.d.db
          .select({ id: movimientoJustificacion.id, sustituyeA: movimientoJustificacion.sustituyeA })
          .from(movimientoJustificacion)
          .where(inArray(movimientoJustificacion.movimientoId, movs))
      : [];
    const anterior = new Map(cadena.map((c) => [c.id, c.sustituyeA]));
    const sustituidas = new Set(cadena.map((c) => c.sustituyeA).filter(Boolean));
    const orden = (id: string): number => {
      let n = 0;
      for (let a = anterior.get(id); a; a = anterior.get(a)) n++;
      return n;
    };
    return filas.flatMap(({ j, m, p }) => {
      const baja = {
        fecha: m.createdAtSiweb,
        tipo,
        cn: m.cn ?? '',
        nombre: p?.nombre ?? '',
        nregistro: p?.nregistro ?? null,
        lote: m.batchNumber ?? '',
        unidades: Math.abs(m.quantity),
        motivo: TEXTO_MOTIVO[j.motivo as MotivoJustificacion] ?? j.motivo ?? '',
        nota: textoSinDni(j.nota),
        referencia: j.id,
        orden: orden(j.id),
      };
      return sustituidas.has(j.id) ? [baja, { ...baja, tipo: anulacion }] : [baja];
    });
  }

  /** Movimientos de psicótropos (entradas, salidas, anulaciones) para el registro del garante. TODO(decision D-06b) */
  async psicotropos(desde: string, hasta: string): Promise<MovimientoPsicotropo[]> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const psico = (
      await this.d.db
        .select({ n: cimavetMedicamento.nregistro })
        .from(cimavetMedicamento)
        .where(eq(cimavetMedicamento.psicotropo, true))
    ).map((x) => x.n);
    if (!psico.length) return [];
    const salidas = await this.d.db
      .select()
      .from(dispensacion)
      .where(
        and(
          inArray(dispensacion.nregistro, psico),
          gte(fechaMovimiento, ini.toISOString()),
          lt(fechaMovimiento, fin.toISOString()),
        ),
      );
    const entradas = await this.d.db
      .select({ l: recepcionLinea, r: recepcion })
      .from(recepcionLinea)
      .innerJoin(recepcion, eq(recepcion.id, recepcionLinea.recepcionId))
      .where(
        and(
          inArray(recepcionLinea.nregistro, psico),
          sql`${fechaEntradaRecepcion} >= ${desde}`,
          sql`${fechaEntradaRecepcion} <= ${hasta}`,
          sql`${recepcion.estado} <> 'ABIERTA'`,
        ),
      );
    const bajas = [
      ...(await this.justificadosConMotivo(desde, hasta, 'salida')),
      ...(await this.justificadosConMotivo(desde, hasta, 'entrada')),
      ...(await this.retiradasComoBajas(desde, hasta)),
    ].filter((b) => b.nregistro && psico.includes(b.nregistro));
    return [
      ...bajas.map((b) => ({
        fecha: b.fecha,
        tipo: b.tipo,
        cn: b.cn,
        nombre: b.nombre,
        lote: b.lote,
        unidades: b.unidades,
        referencia: b.referencia,
        origen: b.origen,
      })),
      ...entradas.map(({ l, r }) => ({
        fecha: r.fechaRecepcion ?? r.fechaCompra,
        tipo: 'ENTRADA' as const,
        cn: l.cn ?? '',
        nombre: l.nombreFarmaco,
        lote: l.lote ?? '',
        unidades: l.unidades,
        referencia: `MMX-REC-${r.id}-L${l.numero}`,
      })),
      ...salidas.map((s) => ({
        fecha: s.anulaDispensacionId ? s.fechaVenta : (s.fechaOriginal ?? s.fechaVenta),
        tipo: (s.anulaDispensacionId ? 'ANULACIÓN SALIDA' : 'SALIDA') as MovimientoPsicotropo['tipo'],
        cn: s.cn,
        nombre: s.nombreFarmaco,
        lote: s.lote,
        unidades: s.unidades,
        unidadesTexto: s.unidadesTexto,
        referencia: s.anulaDispensacionId ?? s.id,
      })),
    ];
  }
}
