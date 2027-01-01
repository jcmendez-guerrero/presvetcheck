import { and, asc, eq, gt, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import {
  cargarCatalogoEspecies,
  cimavetMedicamento,
  entradaImportada,
  envasesImportados,
  filas as filasDe,
  importacion,
  salidaImportada,
  cn6,
  conciliacion,
  diaRegistro,
  cimavetPresentacion,
  discrepancia,
  dispensacion,
  dispensacionVigente,
  movimientoJustificacion,
  siwebMovimiento,
  distribuidor,
  maskDni,
  plataformaRecetaElectronica,
  oposicionDato,
  propietario,
  receta,
  recepcion,
  recepcionLinea,
  LINEA_ANULADA,
  lineaVigente,
  retirada,
  retiradaAnulacion,
  retiradaLinea,
  sustitucion,
  veterinario,
} from '@mmx/db';
import type { ColumnCipher, Db } from '@mmx/db';
import { ocultarConocidos, taparDnis, type CatalogoEspecies, type MovimientoInforme } from '@mmx/domain';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  fechaEntrada,
  type Baja,
  type Entrada,
  type JustificacionStock,
  type MovimientoPsicotropo,
} from './entradas';
import type { EnvasesDispensados, SalidaAnalisis } from './analisis';
import type { EntregaTitular } from './localidades';
import {
  DomainError,
  TEXTO_MOTIVO,
  TEXTO_MOTIVO_RETIRADA,
  claveLote,
  diaMadrid,
  rangoMadrid,
  type MotivoJustificacion,
  type MotivoRetirada,
  type RulesBundle,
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
const ESTADOS_CON_ENTRADA = ['FINALIZADA', 'SINCRONIZADA', 'ERROR_SINCRONIZACION'] as const;

// Se mantiene la exportación desde @mmx/reports (la usan el worker y la API).
export { rangoMadrid };

/** Datos del titular tal como están guardados en la receta (cifrados), sin descifrarlos. */
export function titularCifrado(conf: unknown) {
  const c = conf as { _cifrado?: boolean; titular?: Record<string, string | null> } | null;
  return c?._cifrado ? (c.titular ?? null) : null;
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
  const t = titularCifrado(conf);
  if (!t) return null;
  return propietario({ nombre: t.nombre, movil: t.telefono, dni: t.dni, direccion: t.direccion }, retiraEnc);
}

/**
 * Datos del veterinario que constan en la receta (specs/027): su ficha cambia con el tiempo, la receta no. Lo
 * rellenado desde la ficha (`deFicha`) no consta en el documento y sale vacío.
 */
function veterinarioDeReceta(
  conf: unknown,
  ficha: typeof veterinario.$inferSelect | null | undefined,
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
  where r.estado in ${ESTADOS_CON_ENTRADA} and l.tipo = 'medicamento' and l.estado <> ${LINEA_ANULADA}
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

/** Alguno de esos datos es de quien se opone a las estadísticas (specs/026, FR-033). Solo para el panel, nunca en registros. */
export const opuesta = (datos: AnyPgColumn[], personaId?: string) => sql<boolean>`exists (
  select 1 from ${oposicionDato} where ${oposicionDato.datoId} in (${sql.join(datos, sql`, `)})
    ${personaId ? sql`and ${oposicionDato.personaId} = ${personaId}` : sql``})`;
const propiaNoOpuesta = sql`not ${opuesta([dispensacion.propietarioId, dispensacion.recetaId])}`;
const importadaNoOpuesta = sql`not ${opuesta([salidaImportada.id])}`;

const soloCns = (columna: AnyPgColumn, { cns }: FiltroRegistros) =>
  cns && (cns.length ? inArray(cn6(columna), cns) : sql`false`);

const recetaIdPropia = sql<
  string | null
>`coalesce(${dispensacion.recetaId}, case when ${dispensacion.conReceta} then ${dispensacion.id} end)`;
/** Un número de receta solo es único para quien la firma; sin número, cada fila es una receta. */
const recetaIdImportada = (
  s: Pick<
    typeof salidaImportada.$inferSelect,
    'id' | 'plantilla' | 'numeroReceta' | 'numColegiado' | 'veterinario'
  >,
) => {
  if (s.plantilla !== 'A') return null;
  const numero = s.numeroReceta?.trim();
  return numero
    ? `importada|${numero}|${(s.numColegiado ?? s.veterinario ?? '').trim()}`.toLowerCase()
    : s.id;
};

/** Consultas de los registros de entradas y salidas (API y reportes semanales). */
export class RegistrosService {
  constructor(
    private readonly d: {
      db: Db;
      cipher: ColumnCipher;
      rules: Pick<RulesBundle, 'especies' | 'equivalencia'>;
    },
  ) {}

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
    const lee = lector(this.d.cipher, opts.dniCompleto);
    const especies = await cargarCatalogoEspecies(this.d.db, this.d.rules);
    const propias: Salida[] = filas.map(({ d, r, v, p, pl, s, cc }) => {
      const datosVet = veterinarioDeReceta(r?.confirmacion, v);
      const firma = (s?.autorizacion as { firma?: { garante?: string } } | null)?.firma?.garante ?? null;
      return {
        id: d.id,
        canal: d.canal as Salida['canal'],
        conReceta: d.conReceta,
        nombreFarmaco: d.nombreFarmaco,
        principioActivo: d.principioActivoTxt,
        forma: d.formaTxt,
        especie: especies.deSalida(d.especieIds, d.especieTxt).nombre,
        especieOriginal: d.especieTxt,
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
            ? lee.propietario(
                { nombre: p.nombreEnc, movil: p.movilEnc, dni: p.dniEnc, direccion: p.direccionEnc },
                d.dniRetiraEnc,
              )
            : titularDeReceta(r?.confirmacion, lee, d.dniRetiraEnc),
        rega: opts.incluirPropietario ? (r?.rega ?? null) : null,
        dniRetira: opts.incluirPropietario ? lee.leerDni(d.dniRetiraEnc) : null,
        tieneDni: !!(d.dniRetiraEnc || (p ? p.dniEnc : titularCifrado(r?.confirmacion)?.dni)),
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
    return [...propias, ...(await this.salidasImportadas(desde, hasta, opts, especies))].sort(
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
    const enc = propia
      ? propia.propietarioId
        ? propia.dni
        : titularCifrado(propia.conf)?.dni
      : importada!.dni;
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
    opts: { incluirPropietario: boolean; dniCompleto: boolean } & FiltroRegistros,
    especies: CatalogoEspecies,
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
    const lee = lector(this.d.cipher, opts.dniCompleto);
    return filas.map(({ s, i }) => {
      return {
        id: s.id,
        canal: s.plantilla === 'C' ? 'online' : 'presencial',
        conReceta: s.plantilla === 'A',
        nombreFarmaco: s.nombreFarmaco,
        principioActivo: s.principioActivo,
        forma: s.forma,
        especie: especies.deSalida(null, s.especie).nombre,
        especieOriginal: s.especie,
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
          lineaVigente,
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
        codigoMotivo: l.motivo as MotivoRetirada,
        devueltoPorCliente: l.devueltoPorCliente,
        proveedor: dist ?? l.proveedorTexto,
        nota: textoSinDni(
          [l.referenciaAlerta && `Alerta ${l.referenciaAlerta}`, l.nota].filter(Boolean).join(' · ') || null,
        ),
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
      .select({
        j: movimientoJustificacion,
        m: siwebMovimiento,
        p: cimavetPresentacion,
        dispensada: sql<
          string | null
        >`coalesce(${movimientoJustificacion.dispensadaEl}::text, ${diaRegistro})`,
        vigente: sql<boolean>`${dispensacionVigente}`,
      })
      .from(movimientoJustificacion)
      .innerJoin(siwebMovimiento, eq(siwebMovimiento.id, movimientoJustificacion.movimientoId))
      .leftJoin(cimavetPresentacion, eq(cimavetPresentacion.cn, siwebMovimiento.cn))
      .leftJoin(dispensacion, eq(dispensacion.id, movimientoJustificacion.dispensacionId))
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
    return filas.flatMap(({ j, m, p, dispensada, vigente }) => {
      const baja = {
        fecha: m.createdAtSiweb,
        tipo,
        cn: m.cn ?? '',
        nombre: p?.nombre ?? '',
        nregistro: p?.nregistro ?? null,
        lote: m.batchNumber ?? '',
        unidades: Math.abs(m.quantity),
        motivo: TEXTO_MOTIVO[j.motivo as MotivoJustificacion] ?? j.motivo ?? '',
        codigoMotivo: j.motivo as MotivoJustificacion,
        dispensacion: dispensada ? { fecha: dispensada, anulada: !vigente } : null,
        nota: textoSinDni(j.nota),
        referencia: j.id,
        orden: orden(j.id),
        empleado: j.actor,
      };
      return sustituidas.has(j.id)
        ? [baja, { ...baja, tipo: anulacion, empleado: sustituidas.get(j.id)! }]
        : [baja];
    });
  }

  /** Retiradas y bajas justificadas que siguen vigentes, aunque se anularan fuera del periodo (specs/026, R3). */
  async bajasVigentes(desde: string, hasta: string): Promise<Baja[]> {
    const [todas, anulaciones] = await Promise.all([
      this.bajas(desde, hasta),
      this.d.db.select({ id: retiradaAnulacion.retiradaId }).from(retiradaAnulacion),
    ]);
    const retiradas = new Set(anulaciones.map((a) => a.id));
    const sustituidas = new Set(todas.filter((b) => b.tipo !== 'BAJA').map((b) => b.referencia));
    return todas.filter(
      (b) =>
        b.tipo === 'BAJA' && !sustituidas.has(b.referencia) && !(b.retiradaId && retiradas.has(b.retiradaId)),
    );
  }

  /**
   * Salidas vigentes del periodo para el panel de análisis (specs/026), con los criterios de `salidas()`. Columnas
   * elegidas una a una: ninguna del titular ni la confirmación de la receta.
   */
  async salidasAnalisis(
    desde: string,
    hasta: string,
    filtro: FiltroRegistros & { incluirOpuestas?: boolean } = {},
  ): Promise<SalidaAnalisis[]> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const [especies, propias, importadas, catalogo] = await Promise.all([
      cargarCatalogoEspecies(this.d.db, this.d.rules),
      this.d.db
        .select({
          id: dispensacion.id,
          fecha: diaRegistro,
          recetaId: recetaIdPropia,
          conReceta: dispensacion.conReceta,
          canal: dispensacion.canal,
          cn: dispensacion.cn,
          nombre: dispensacion.nombreFarmaco,
          cnPrescrito: dispensacion.cnPrescrito,
          nombrePrescrito: dispensacion.nombrePrescrito,
          lote: dispensacion.lote,
          lineaId: dispensacion.recetaLineaId,
          serie: dispensacion.serial,
          unidades: dispensacion.unidades,
          unidadesForma: dispensacion.unidadesForma,
          sustitucion: dispensacion.esSustitucion,
          especie: dispensacion.especieTxt,
          especieIds: dispensacion.especieIds,
        })
        .from(dispensacion)
        .where(
          and(
            gte(fechaRegistro, ini.toISOString()),
            lt(fechaRegistro, fin.toISOString()),
            dispensacionVigente,
            soloCns(dispensacion.cn, filtro),
            filtro.incluirOpuestas ? undefined : propiaNoOpuesta,
          ),
        ),
      this.d.db
        .select({
          id: salidaImportada.id,
          fecha: salidaImportada.fecha,
          plantilla: salidaImportada.plantilla,
          cn: salidaImportada.cn,
          nombre: salidaImportada.nombreFarmaco,
          lote: salidaImportada.lote,
          envases: envasesImportados,
          unidadesTexto: salidaImportada.unidadesTexto,
          especie: salidaImportada.especie,
          numeroReceta: salidaImportada.numeroReceta,
          veterinario: salidaImportada.veterinario,
          numColegiado: salidaImportada.numColegiado,
        })
        .from(salidaImportada)
        .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
        .where(
          and(
            gte(salidaImportada.fecha, desde),
            lte(salidaImportada.fecha, hasta),
            sql`${importacion.anuladaAt} is null`,
            soloCns(salidaImportada.cn, filtro),
            filtro.incluirOpuestas ? undefined : importadaNoOpuesta,
          ),
        ),
      this.d.db
        .select({
          cn: cimavetPresentacion.cn,
          nombre: cimavetPresentacion.nombre,
          antibiotico: cimavetMedicamento.antibiotico,
        })
        .from(cimavetPresentacion)
        .leftJoin(cimavetMedicamento, eq(cimavetMedicamento.nregistro, cimavetPresentacion.nregistro)),
    ]);
    const presentacion = new Map(catalogo.map((p) => [p.cn, p]));
    return [
      ...propias.map((d): SalidaAnalisis => {
        const cnPrescrito = d.cnPrescrito?.trim();
        const ficha = presentacion.get((cnPrescrito || d.cn).slice(0, 6));
        const dispensado = { cn: d.cn, nombre: d.nombre };
        const fraccion = Boolean(d.unidadesForma);
        return {
          id: d.id,
          fecha: d.fecha,
          recetaId: d.recetaId,
          tipo: d.conReceta ? 'receta' : d.canal === 'online' ? 'online' : 'presencial',
          dispensado,
          prescrito: cnPrescrito
            ? { cn: cnPrescrito, nombre: d.nombrePrescrito ?? ficha?.nombre ?? cnPrescrito }
            : dispensado,
          antibiotico: ficha?.antibiotico ?? null,
          lote: d.lote,
          lineaId: d.lineaId,
          serie: d.serie,
          envases: fraccion ? 0 : d.unidades,
          cantidadTexto: null,
          fraccion,
          sustitucion: d.sustitucion,
          especie: especies.deSalida(d.especieIds, d.especie).unica,
        };
      }),
      ...importadas.map((s): SalidaAnalisis => {
        const medicamento = { cn: s.cn, nombre: s.nombre };
        const conReceta = s.plantilla === 'A';
        return {
          id: s.id,
          fecha: s.fecha,
          recetaId: recetaIdImportada(s),
          tipo: conReceta ? 'receta' : s.plantilla === 'C' ? 'online' : 'presencial',
          dispensado: medicamento,
          prescrito: medicamento,
          antibiotico: presentacion.get(s.cn?.trim().slice(0, 6) ?? '')?.antibiotico ?? null,
          lote: s.lote,
          serie: null,
          envases: s.envases,
          cantidadTexto: s.envases === null ? s.unidadesTexto : null,
          fraccion: false,
          sustitucion: null,
          especie: especies.deSalida(null, s.especie).unica,
        };
      }),
    ];
  }

  /**
   * Movimientos del periodo para el informe anual (specs/030), leídos de los mismos registros que se exportan. Añade
   * las entregas anteriores de las cajas fraccionadas en el periodo, para no contar otra vez una caja ya empezada.
   */
  async movimientosInformeAnual(
    desde: string,
    hasta: string,
    filtro: FiltroRegistros = {},
  ): Promise<MovimientoInforme[]> {
    const [entradas, filasSalidas, bajas, altas] = await Promise.all([
      this.entradas(desde, hasta, filtro),
      // Es un registro oficial: cuenta también las entregas de quien se opone a las estadísticas (specs/026, FR-033).
      this.salidasAnalisis(desde, hasta, { ...filtro, incluirOpuestas: true }),
      this.bajas(desde, hasta, filtro),
      this.altas(desde, hasta, filtro),
    ]);
    // Una entrega en fracción con varios formatos del mismo lote son varias filas, pero una sola entrega (specs/031).
    const entregas = new Set<string>();
    const salidas = filasSalidas.filter((s) => {
      if (!s.fraccion || s.serie || !s.lineaId) return true;
      const clave = `${s.lineaId}|${claveLote(s.lote ?? '')}`;
      return !entregas.has(clave) && !!entregas.add(clave);
    });
    const series = [...new Set(salidas.flatMap((s) => (s.fraccion && s.serie ? [s.serie] : [])))];
    const anteriores = series.length
      ? await this.d.db
          .select({
            fecha: diaRegistro,
            cn: dispensacion.cn,
            lote: dispensacion.lote,
            serie: dispensacion.serial,
          })
          .from(dispensacion)
          .where(
            and(
              inArray(dispensacion.serial, series),
              sql`${dispensacion.unidadesForma} is not null`,
              lt(fechaRegistro, rangoMadrid(desde, hasta)[0].toISOString()),
              dispensacionVigente,
              soloCns(dispensacion.cn, filtro),
            ),
          )
      : [];
    const cn6 = (cn: string | null) => cn?.trim().slice(0, 6) || null;
    const TIPO = {
      BAJA: 'baja',
      'ANULACIÓN BAJA': 'anulacion_baja',
      ALTA: 'alta',
      'ANULACIÓN ALTA': 'anulacion_alta',
    } as const;
    return [
      ...entradas.map((e) => ({
        fecha: fechaEntrada(e),
        cn: cn6(e.cn),
        lote: e.lote,
        caducidad: e.caducidad,
        tipo: 'entrada' as const,
        unidades: e.unidades,
      })),
      ...salidas.map((s) => ({
        fecha: s.fecha,
        cn: cn6(s.dispensado.cn),
        lote: s.lote,
        tipo: 'salida' as const,
        unidades: s.envases ?? 0,
        unidadesTexto: s.cantidadTexto,
        fraccion: s.fraccion ? { serie: s.serie } : null,
      })),
      ...anteriores.map((a) => ({
        fecha: a.fecha,
        cn: cn6(a.cn),
        lote: a.lote,
        tipo: 'salida' as const,
        unidades: 0,
        fraccion: { serie: a.serie },
      })),
      ...[...bajas, ...altas].map((b) => ({
        fecha: typeof b.fecha === 'string' ? b.fecha : diaMadrid(b.fecha),
        cn: cn6(b.cn),
        lote: b.lote,
        tipo: TIPO[b.tipo],
        unidades: b.unidades,
        motivo: b.codigoMotivo ?? null,
        devueltoPorCliente: b.devueltoPorCliente ?? false,
        dispensacion: b.dispensacion ?? null,
      })),
    ];
  }

  /**
   * Envases dispensados por medicamento en el periodo (specs/026). Se suma en la base de datos: el panel ya lee las
   * salidas una a una para la actividad y no hace falta repetirlo.
   */
  async envasesDispensados(desde: string, hasta: string): Promise<EnvasesDispensados[]> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const sinCantidad = sql<number>`(count(*) filter (where ${envasesImportados} is null))::int`;
    const [propias, importadas] = await Promise.all([
      this.d.db
        .select({
          cn: dispensacion.cn,
          nombre: dispensacion.nombreFarmaco,
          // Una fracción no suma envases.
          envases: sql<number>`coalesce(sum(${dispensacion.unidades}) filter (where ${dispensacion.unidadesForma} is null), 0)::int`,
          sinEnvases: sql<number>`0::int`,
        })
        .from(dispensacion)
        .where(
          and(
            gte(fechaRegistro, ini.toISOString()),
            lt(fechaRegistro, fin.toISOString()),
            dispensacionVigente,
            propiaNoOpuesta,
          ),
        )
        .groupBy(dispensacion.cn, dispensacion.nombreFarmaco),
      this.d.db
        .select({
          cn: salidaImportada.cn,
          nombre: salidaImportada.nombreFarmaco,
          envases: sql<number>`coalesce(sum(${envasesImportados}), 0)::int`,
          sinEnvases: sinCantidad,
        })
        .from(salidaImportada)
        .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
        .where(
          and(
            gte(salidaImportada.fecha, desde),
            lte(salidaImportada.fecha, hasta),
            sql`${importacion.anuladaAt} is null`,
            importadaNoOpuesta,
          ),
        )
        .groupBy(salidaImportada.cn, salidaImportada.nombreFarmaco),
    ]);
    return [...propias, ...importadas].map(({ cn, nombre, envases, sinEnvases }) => ({
      medicamento: { cn, nombre },
      envases,
      sinEnvases,
    }));
  }

  /**
   * Titular y dirección de cada salida vigente, descifrados en memoria. Solo para `localidades.ts` (specs/026,
   * US4): no debe devolverse, guardarse ni escribirse en trazas.
   */
  async titularesAnalisis(desde: string, hasta: string): Promise<EntregaTitular[]> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const delPeriodo = and(
      gte(fechaRegistro, ini.toISOString()),
      lt(fechaRegistro, fin.toISOString()),
      dispensacionVigente,
      propiaNoOpuesta,
    );
    const [propias, titulares, importadas, veterinarios] = await Promise.all([
      this.d.db
        .select({
          id: dispensacion.id,
          fecha: diaRegistro,
          recetaId: recetaIdPropia,
          veterinarioId: receta.veterinarioId,
          numColegiado: receta.numColegiado,
          propietarioId: dispensacion.propietarioId,
          // Solo su parte de la confirmación: lo demás pesa y aquí no hace falta.
          prescriptor: sql<unknown>`case when ${receta.confirmacion} is not null
            then jsonb_build_object('veterinario', ${receta.confirmacion} -> 'veterinario') end`,
          confirmacion: sql<unknown>`case when ${dispensacion.propietarioId} is null then ${receta.confirmacion} end`,
        })
        .from(dispensacion)
        .leftJoin(receta, eq(receta.id, dispensacion.recetaId))
        .where(delPeriodo),
      // Aparte: cada titular se lee y se descifra una vez, no en cada entrega.
      this.d.db
        .select({
          id: propietario.id,
          nombre: propietario.nombreEnc,
          movil: propietario.movilEnc,
          dni: propietario.dniEnc,
          direccion: propietario.direccionEnc,
        })
        .from(propietario)
        .where(
          inArray(
            propietario.id,
            this.d.db.select({ id: dispensacion.propietarioId }).from(dispensacion).where(delPeriodo),
          ),
        ),
      this.d.db
        .select({
          id: salidaImportada.id,
          fecha: salidaImportada.fecha,
          nombre: salidaImportada.propietarioNombreEnc,
          movil: salidaImportada.propietarioMovilEnc,
          dni: salidaImportada.propietarioDniEnc,
          direccion: salidaImportada.propietarioDireccionEnc,
          plantilla: salidaImportada.plantilla,
          numeroReceta: salidaImportada.numeroReceta,
          veterinario: salidaImportada.veterinario,
          numColegiado: salidaImportada.numColegiado,
          centro: salidaImportada.clinica,
          direccionCentro: salidaImportada.direccionVeterinario,
        })
        .from(salidaImportada)
        .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
        .where(
          and(
            gte(salidaImportada.fecha, desde),
            lte(salidaImportada.fecha, hasta),
            sql`${importacion.anuladaAt} is null`,
            importadaNoOpuesta,
          ),
        ),
      // Se repiten en casi todas las salidas: se leen una vez y se enlazan aquí, no con un join por fila (SC-005).
      this.d.db.select().from(veterinario),
    ]);
    const c = this.d.cipher;
    type Titular = Pick<EntregaTitular, 'dni' | 'nombre' | 'telefono' | 'direccion'>;
    const abrir = (f: Record<'nombre' | 'movil' | 'dni' | 'direccion', string | null>): Titular => ({
      dni: c.decrypt(f.dni),
      nombre: c.decrypt(f.nombre),
      telefono: c.decrypt(f.movil),
      direccion: c.decrypt(f.direccion),
    });
    const vet = new Map(veterinarios.map((v) => [v.id, v]));
    const conFicha = new Map(titulares.map((t) => [t.id, abrir(t)]));
    const deReceta = (confirmacion: unknown): Titular => {
      const t = titularCifrado(confirmacion);
      return abrir({
        dni: t?.dni ?? null,
        nombre: t?.nombre ?? null,
        movil: t?.telefono ?? null,
        direccion: t?.direccion ?? null,
      });
    };
    return [
      ...propias.map((d) => {
        const v = veterinarioDeReceta(d.prescriptor, d.veterinarioId ? vet.get(d.veterinarioId) : null);
        return {
          id: d.id,
          fecha: d.fecha,
          recetaId: d.recetaId,
          prescriptor: {
            numColegiado: v.numColegiado ?? d.numColegiado,
            centro: v.clinica,
            direccion: v.direccionVeterinario,
          },
          ...((d.propietarioId && conFicha.get(d.propietarioId)) || deReceta(d.confirmacion)),
        };
      }),
      ...importadas.map((f) => ({
        id: f.id,
        fecha: f.fecha,
        recetaId: recetaIdImportada(f),
        prescriptor: { numColegiado: f.numColegiado, centro: f.centro, direccion: f.direccionCentro },
        ...abrir(f),
      })),
    ];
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
          lineaVigente,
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
