import { and, asc, eq, gt, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import {
  cimavetMedicamento,
  entradaImportada,
  filas as filasDe,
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
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  fechaEntrada,
  type Baja,
  type Entrada,
  type JustificacionStock,
  type MovimientoPsicotropo,
} from './entradas';
import {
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

/** Recepciones cuyas líneas son entradas en los registros: ni las abiertas ni las descartadas (conservan sus líneas). */
const ESTADOS_CON_ENTRADA = ['FINALIZADA', 'SINCRONIZADA', 'ERROR_SINCRONIZACION'];

// Se mantiene la exportación desde @mmx/reports (la usan el worker y la API).
export { rangoMadrid };

/** Consultas de los registros de entradas y salidas (API y reportes semanales). */
/**
 * Titular de la receta (cifrado en la confirmación) para las salidas con receta: se lee al exportar, así que
 * incluye lo transcrito después de dispensar (dispensación ágil).
 */
function titularDeReceta(conf: unknown, c: ColumnCipher, dniCompleto: boolean): Salida['propietario'] {
  const t = (conf as { _cifrado?: boolean; titular?: Record<string, string | null> } | null)?.titular;
  if (!t || !(conf as { _cifrado?: boolean })._cifrado) return null;
  const d = (k: string) => c.decrypt(t[k] ?? null);
  const dni = d('dni');
  const out = {
    nombre: d('nombre'),
    movil: d('telefono'),
    dni: dniCompleto ? dni : maskDni(dni),
    direccion: d('direccion'),
  };
  return Object.values(out).some(Boolean) ? out : null;
}

/**
 * Datos del veterinario que constan en la receta (specs/027): su ficha cambia con el tiempo, la receta no. Lo
 * rellenado desde la ficha (`deFicha`) no consta en el documento y sale vacío.
 */
function veterinarioDeReceta(
  conf: unknown,
  ficha: typeof veterinario.$inferSelect | null,
): Pick<Salida, 'veterinario' | 'numColegiado' | 'clinica' | 'direccionVeterinario'> {
  const v = conf
    ? ((conf as { veterinario?: Record<string, unknown> }).veterinario ?? {})
    : ((ficha ?? {}) as Record<string, unknown>);
  const deFicha = Array.isArray(v.deFicha) ? v.deFicha : [];
  const dato = (k: string) => (deFicha.includes(k) ? null : ((v[k] as string | null | undefined) ?? null));
  return {
    veterinario: dato('nombre'),
    numColegiado: dato('numColegiado'),
    clinica: dato('clinica'),
    direccionVeterinario: dato('direccion'),
  };
}

/** Limita una consulta a unos medicamentos (specs/022). Sin `cns`, todos. */
export interface FiltroRegistros {
  /** Códigos nacionales de seis cifras. */
  cns?: string[] | undefined;
}

/** Pareja medicamento + lote que coincide con una búsqueda (specs/022). */
export interface LoteEncontrado {
  /** Código de seis cifras y `claveLote`; nulos si el movimiento no los tiene. */
  cn: string | null;
  lote: string | null;
  nombre: string;
  /** De los movimientos que coinciden, no de todo el recorrido. */
  caducidades: string[];
  primero: string;
  ultimo: string;
}

/** Comparación sin tildes ni mayúsculas. `unaccent` no está en todas las bases de datos (research R7). */
const CON_TILDE = 'áéíóúüñÁÉÍÓÚÜÑ';
const SIN_TILDE = 'aeiouunaeiouun';
const MAX_LOTES = 50;

/**
 * Todos los movimientos conservados, con los criterios de los registros y lo que se puede buscar de cada uno. Sin
 * datos del propietario: no se puede buscar por ellos (FR-006).
 */
const MOVIMIENTOS_CONSERVADOS = sql`
  select l.cn, l.lote, l.nombre_farmaco as nombre, l.caducidad, coalesce(r.fecha_recepcion, r.fecha_compra) as fecha,
    di.nombre as proveedor, r.albaran as referencia, l.seriales
  from recepcion_linea l join recepcion r on r.id = l.recepcion_id join distribuidor di on di.id = r.distribuidor_id
  where r.estado in ${ESTADOS_CON_ENTRADA} and l.tipo = 'medicamento'
  union all
  select e.cn, e.lote, e.nombre_farmaco, e.caducidad, coalesce(e.fecha_recepcion, e.fecha),
    e.distribuidor, e.albaran, null
  from entrada_importada e join importacion i on i.id = e.importacion_id where i.anulada_at is null
  union all
  select d.cn, d.lote, d.nombre_farmaco, d.caducidad,
    coalesce(d.fecha_original, (d.fecha_venta at time zone 'Europe/Madrid')::date), null, r.numero, array[d.serial]
  from dispensacion d left join receta r on r.id = d.receta_id where d.anula_dispensacion_id is null
  union all
  select s.cn, s.lote, s.nombre_farmaco, s.caducidad, s.fecha, null, s.numero_receta, null
  from salida_importada s join importacion i on i.id = s.importacion_id where i.anulada_at is null
  union all
  select l.cn, l.lote, l.nombre, l.caducidad, r.fecha, coalesce(di.nombre, l.proveedor_texto), r.numero, null
  from retirada_linea l join retirada r on r.id = l.retirada_id left join distribuidor di on di.id = l.distribuidor_id
  union all
  select m.cn, m.batch_number, coalesce(p.nombre, ''), null,
    (m.created_at_siweb at time zone 'Europe/Madrid')::date, null, null, null
  from siweb_movimiento m left join cimavet_presentacion p on p.cn = m.cn
  where m.cn is not null and m.quantity <> 0 and exists (
    select 1 from movimiento_justificacion j where j.movimiento_id = m.id and j.tipo = 'MOTIVO')`;

/** El 7.º dígito es de control: el medicamento lo identifican los seis primeros. */
const cn6 = (columna: AnyPgColumn) => sql<string>`left(trim(${columna}), 6)`;
const soloCns = (columna: AnyPgColumn, { cns }: FiltroRegistros) =>
  cns && (cns.length ? inArray(cn6(columna), cns) : sql`false`);

export class RegistrosService {
  constructor(private readonly d: { db: Db; cipher: ColumnCipher }) {}

  /**
   * Lotes con algún movimiento que coincide con el texto, el más reciente primero (specs/022). Las fechas limitan el
   * movimiento que coincide. `hayMas` si pasan de 50.
   */
  async buscarLotes(o: {
    q: string;
    desde?: string | undefined;
    hasta?: string | undefined;
  }): Promise<{ lotes: LoteEncontrado[]; hayMas: boolean }> {
    const q = o.q.trim();
    const contiene = `%${q.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    const sinTildes = [...contiene].map((c) => SIN_TILDE[CON_TILDE.indexOf(c)] ?? c).join('');
    const r = await this.d.db.execute(sql`
      with m as (${MOVIMIENTOS_CONSERVADOS}),
      hallados as (
        select nullif(left(trim(cn), 6), '') as cn, nullif(lower(trim(lote)), '') as lote, nombre, caducidad, fecha
        from m
        where (
          ${/^\d{6,7}$/.test(q) ? sql`left(trim(cn), 6) = ${q.slice(0, 6)}::text or` : sql``}
          ${q}::text = any(seriales)
          or lower(lote) like ${contiene}::text
          or lower(referencia) like ${contiene}::text
          or translate(lower(nombre), ${CON_TILDE}::text, ${SIN_TILDE}::text) like ${sinTildes}::text
          or translate(lower(proveedor), ${CON_TILDE}::text, ${SIN_TILDE}::text) like ${sinTildes}::text
        )
        ${o.desde ? sql`and fecha >= ${o.desde}::date` : sql``}
        ${o.hasta ? sql`and fecha <= ${o.hasta}::date` : sql``}
      )
      select cn, lote, max(nombre) as nombre, min(fecha)::text as primero, max(fecha)::text as ultimo,
        coalesce(string_agg(distinct caducidad::text, ','), '') as caducidades
      from hallados
      -- Sin código nacional, el nombre es lo único que distingue un medicamento de otro.
      group by cn, lote, case when cn is null then lower(nombre) end
      order by max(fecha) desc, cn, lote
      limit ${MAX_LOTES + 1}`);
    const filas = filasDe<Omit<LoteEncontrado, 'caducidades'> & { caducidades: string }>(r);
    return {
      lotes: filas
        .slice(0, MAX_LOTES)
        .map((f) => ({ ...f, caducidades: f.caducidades ? f.caducidades.split(',').sort() : [] })),
      hayMas: filas.length > MAX_LOTES,
    };
  }

  /** Fecha del movimiento más antiguo que se conserva, o `null` si no hay ninguno. */
  async registrosDesde(): Promise<string | null> {
    const r = await this.d.db.execute(
      sql`with m as (${MOVIMIENTOS_CONSERVADOS}) select min(fecha)::text as desde from m`,
    );
    return filasDe<{ desde: string | null }>(r)[0]?.desde ?? null;
  }

  /** Salidas del periodo, con anulaciones marcadas. Datos del propietario solo si se piden. */
  async salidas(
    desde: string,
    hasta: string,
    opts: { incluirPropietario: boolean; dniCompleto: boolean } & FiltroRegistros,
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
          soloCns(dispensacion.cn, opts),
        ),
      )
      .orderBy(asc(fechaRegistro));
    const anuladas = new Map(
      (
        await this.d.db
          .select({ id: dispensacion.anulaDispensacionId, fecha: dispensacion.fechaVenta })
          .from(dispensacion)
          .where(and(sql`${dispensacion.anulaDispensacionId} is not null`, soloCns(dispensacion.cn, opts)))
      ).map((x) => [x.id, x.fecha]),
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
    const c = this.d.cipher;
    const propias: Salida[] = filas.map(({ d, r, v, p, pl, s, cc }) => {
      const dni = p ? c.decrypt(p.dniEnc) : null;
      const datosVet = veterinarioDeReceta(r?.confirmacion, v);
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
        ...datosVet,
        numColegiado: datosVet.numColegiado ?? r?.numColegiado ?? null,
        propietario: !opts.incluirPropietario
          ? null
          : p
            ? {
                nombre: c.decrypt(p.nombreEnc),
                movil: c.decrypt(p.movilEnc),
                dni: opts.dniCompleto ? dni : maskDni(dni),
                direccion: c.decrypt(p.direccionEnc),
              }
            : titularDeReceta(r?.confirmacion, c, opts.dniCompleto),
        tipoReceta: r?.tipo ?? null,
        plataforma: pl?.nombre ?? null,
        esSustitucion: d.esSustitucion,
        forzado: d.forzado,
        altaManual: r?.origen === 'manual',
        altaManualDetalle:
          r?.origen === 'manual'
            ? { fecha: r.createdAt, motivo: r.motivoAlta, custodia: r.custodiaPapel }
            : null,
        defectosForzados: d.defectosForzados ?? [],
        medicamentoPrescrito: d.nombrePrescrito ?? d.cnPrescrito,
        autorizadoPor: firma,
        empleado: d.empleado,
        metodoCaptura: d.metodoCaptura,
        anulada: anuladas.has(d.id),
        recetaId: d.recetaId,
        serie: d.serial,
        fechaAnulacion: anuladas.get(d.id) ?? null,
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

  /** Salidas anteriores a la app importadas de Excel (sin las importaciones anuladas). */
  private async salidasImportadas(
    desde: string,
    hasta: string,
    opts: { incluirPropietario: boolean; dniCompleto: boolean } & FiltroRegistros,
  ): Promise<Salida[]> {
    const filas = await this.d.db
      .select({ s: salidaImportada, i: importacion })
      .from(salidaImportada)
      .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
      .where(
        and(
          gte(salidaImportada.fecha, desde),
          sql`${salidaImportada.fecha} <= ${hasta}`,
          soloCns(salidaImportada.cn, opts),
          sql`${importacion.anuladaAt} is null`,
        ),
      )
      .orderBy(asc(salidaImportada.fecha), asc(salidaImportada.fila));
    const c = this.d.cipher;
    return filas.map(({ s, i }) => {
      const dni = c.decrypt(s.propietarioDniEnc);
      const prop = {
        nombre: c.decrypt(s.propietarioNombreEnc),
        movil: c.decrypt(s.propietarioMovilEnc),
        dni: opts.dniCompleto ? dni : maskDni(dni),
        direccion: c.decrypt(s.propietarioDireccionEnc),
      };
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
        propietario: opts.incluirPropietario && Object.values(prop).some(Boolean) ? prop : null,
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

  async entradas(desde: string, hasta: string, filtro: FiltroRegistros = {}): Promise<Entrada[]> {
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
          inArray(recepcion.estado, ESTADOS_CON_ENTRADA),
          eq(recepcionLinea.tipo, 'medicamento'),
          soloCns(recepcionLinea.cn, filtro),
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
          soloCns(entradaImportada.cn, filtro),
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
  async bajas(desde: string, hasta: string, filtro: FiltroRegistros = {}): Promise<Baja[]> {
    return [
      ...((await this.justificadosConMotivo(desde, hasta, 'salida', filtro)) as Baja[]),
      ...(await this.retiradasComoBajas(desde, hasta, filtro)),
    ];
  }

  /** Entradas de stock justificadas con un motivo, de cualquier medicamento (trazabilidad, specs/022). */
  async altas(desde: string, hasta: string, filtro: FiltroRegistros = {}): Promise<JustificacionStock[]> {
    return this.justificadosConMotivo(desde, hasta, 'entrada', filtro);
  }

  /**
   * Retiradas con albarán (specs/018): cada línea es una BAJA en la fecha de la retirada; si la retirada se anula,
   * una ANULACIÓN BAJA en la fecha de la anulación. El movimiento de Siweb360 que la vincula (AUTO_RETIRADA) no
   * añade otra baja: solo cuentan las justificaciones con MOTIVO.
   */
  private async retiradasComoBajas(
    desde: string,
    hasta: string,
    filtro: FiltroRegistros = {},
  ): Promise<Baja[]> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const filas = await this.d.db
      .select({ l: retiradaLinea, r: retirada, a: retiradaAnulacion, dist: distribuidor.nombre })
      .from(retiradaLinea)
      .innerJoin(retirada, eq(retirada.id, retiradaLinea.retiradaId))
      .leftJoin(retiradaAnulacion, eq(retiradaAnulacion.retiradaId, retirada.id))
      .leftJoin(distribuidor, eq(distribuidor.id, retiradaLinea.distribuidorId))
      .where(
        and(
          or(
            and(gte(retirada.fecha, desde), lte(retirada.fecha, hasta)),
            and(gte(retiradaAnulacion.at, ini), lt(retiradaAnulacion.at, fin)),
          ),
          soloCns(retiradaLinea.cn, filtro),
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
        nota:
          [l.referenciaAlerta && `Alerta ${l.referenciaAlerta}`, l.nota].filter(Boolean).join(' · ') || null,
        referencia: r.numero,
        orden: l.numero,
        origen: r.importacionId ? 'importado' : 'app',
        retiradaId: r.id,
        empleado: r.creadaPor,
      };
      const enRango = r.fecha >= desde && r.fecha <= hasta;
      const anulada =
        a && a.at >= ini && a.at < fin
          ? [{ ...baja, tipo: 'ANULACIÓN BAJA' as const, fecha: a.at, empleado: a.actor }]
          : [];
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
    filtro: FiltroRegistros = {},
  ): Promise<JustificacionStock[]> {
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
          soloCns(siwebMovimiento.cn, filtro),
        ),
      );
    // Todas las justificaciones de esos movimientos (también vínculos), para saber cuáles se sustituyeron y en qué
    // orden.
    const movs = [...new Set(filas.map((f) => f.m.id))];
    const cadena = movs.length
      ? await this.d.db
          .select({
            id: movimientoJustificacion.id,
            sustituyeA: movimientoJustificacion.sustituyeA,
            actor: movimientoJustificacion.actor,
          })
          .from(movimientoJustificacion)
          .where(inArray(movimientoJustificacion.movimientoId, movs))
      : [];
    const anterior = new Map(cadena.map((c) => [c.id, c.sustituyeA]));
    // Justificación sustituida → quién la sustituyó.
    const sustituidas = new Map(cadena.map((c) => [c.sustituyeA, c.actor]));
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
        nota: j.nota,
        referencia: j.id,
        orden: orden(j.id),
        empleado: j.actor,
      };
      return sustituidas.has(j.id)
        ? [baja, { ...baja, tipo: anulacion, empleado: sustituidas.get(j.id)! }]
        : [baja];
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
          inArray(recepcion.estado, ESTADOS_CON_ENTRADA),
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
