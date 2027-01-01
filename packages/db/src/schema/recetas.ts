import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { FraccionDispensada } from '@mmx/shared';
import type {
  CampoContacto,
  Decision,
  DecisionDiferencia,
  EntidadContacto,
  EstadoContacto,
  EstadoLinea,
  EstadoReceta,
  EstadoSustitucion,
  ModoSustitucion,
  MotivoContacto,
  ResumenConciliacionContactos,
  TipoReceta,
} from '@mmx/shared';
import { createdBy, createdOnly, pk, timestamps } from './common';
import { plataformaRecetaElectronica, reglaVersion } from './config';

/** Recetas y dispensación (SPEC §6). */

/** Relación de una ficha con su contacto de Siweb360 (specs/027). */
const contactoSiweb = () => ({
  siwebContactId: integer(),
  siwebCreadoPorApp: boolean().notNull().default(false),
  siwebEstado: text().$type<EstadoContacto>().notNull().default('sin_registrar'),
  siwebMotivo: text().$type<MotivoContacto>(),
  siwebNotasAt: timestamp({ withTimezone: true }),
  siwebNotasPendientes: boolean().notNull().default(false),
  siwebRevision: integer().notNull().default(0),
});

export const veterinario = pgTable(
  'veterinario',
  {
    id: pk(),
    nombre: text().notNull(),
    numColegiado: text(),
    colegio: text(),
    telefono: text(),
    email: text(),
    /** Ya no se escriben (specs/027): solo sirven para saber la clínica de una ficha anterior. */
    clinica: text(),
    direccion: text(),
    /** Colegio y número normalizados; nula si falta alguno o si aún no ha llegado una receta suya. */
    clave: text(),
    ultimaReceta: date(),
    ...contactoSiweb(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex().on(t.numColegiado, t.colegio),
    uniqueIndex().on(t.clave),
    uniqueIndex().on(t.siwebContactId),
  ],
);

/** Clínica veterinaria (specs/027). Dos clínicas pueden llamarse igual: el nombre no es único. */
export const clinica = pgTable(
  'clinica',
  {
    id: pk(),
    nombre: text().notNull(),
    nombreClave: text().notNull(),
    cif: text(),
    direccion: text(),
    ciudad: text(),
    provincia: text(),
    codigoPostal: text(),
    telefono: text(),
    email: text(),
    ...contactoSiweb(),
    ...timestamps,
  },
  (t) => [index().on(t.nombreClave), uniqueIndex().on(t.cif), uniqueIndex().on(t.siwebContactId)],
);

/** Clínicas de cada veterinario, con fechas: `hasta` nula = vigente. */
export const veterinarioClinica = pgTable(
  'veterinario_clinica',
  {
    id: pk(),
    veterinarioId: uuid()
      .notNull()
      .references(() => veterinario.id, { onDelete: 'cascade' }),
    clinicaId: uuid()
      .notNull()
      .references(() => clinica.id),
    desde: date().notNull(),
    hasta: date(),
    origen: text().$type<'receta' | 'manual' | 'ficha_anterior' | 'siweb'>().notNull(),
    recetaId: uuid().references((): AnyPgColumn => receta.id, { onDelete: 'set null' }),
    creadaPor: text().notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('veterinario_clinica_vigente')
      .on(t.veterinarioId, t.clinicaId)
      .where(sql`${t.hasta} is null`),
    index().on(t.clinicaId),
  ],
);

/** Dato de una receta o de Siweb360 que contradice uno conocido; lo resuelve una persona (specs/027). */
export const contactoDiferencia = pgTable(
  'contacto_diferencia',
  {
    id: pk(),
    entidad: text().$type<EntidadContacto>().notNull(),
    entidadId: uuid().notNull(),
    campo: text().$type<CampoContacto | 'clinica'>().notNull(),
    valorConocido: text(),
    valorNuevo: text().notNull(),
    /** Valor nuevo normalizado, para no repetir la misma diferencia. */
    valorClave: text().notNull(),
    clinicaId: uuid().references(() => clinica.id, { onDelete: 'cascade' }),
    origen: text().$type<'receta' | 'siweb'>().notNull(),
    recetaId: uuid().references((): AnyPgColumn => receta.id, { onDelete: 'set null' }),
    estado: text().$type<'abierta' | 'resuelta' | 'descartada'>().notNull().default('abierta'),
    decision: text().$type<DecisionDiferencia>(),
    resueltaPor: text(),
    resueltaAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('contacto_diferencia_abierta')
      .on(t.entidad, t.entidadId, t.campo, t.valorClave)
      .where(sql`${t.estado} = 'abierta'`),
    index().on(t.estado),
  ],
);

/** Ejecuciones de la conciliación de contactos con Siweb360; solo una en curso. */
export const contactoConciliacion = pgTable(
  'contacto_conciliacion',
  {
    id: pk(),
    origen: text().$type<'semanal' | 'manual'>().notNull(),
    iniciadaPor: text().notNull(),
    inicio: timestamp({ withTimezone: true }).notNull(),
    fin: timestamp({ withTimezone: true }),
    estado: text().$type<'en_curso' | 'completa' | 'incompleta'>().notNull(),
    resumen: jsonb().$type<ResumenConciliacionContactos>(),
  },
  (t) => [
    uniqueIndex('contacto_conciliacion_en_curso')
      .on(t.estado)
      .where(sql`${t.estado} = 'en_curso'`),
    index().on(t.inicio),
  ],
);

/**
 * Datos personales del propietario cifrados a nivel de aplicación (AES-256-GCM, clave en
 * Key Vault). `dni_hash` (HMAC) permite buscar sin descifrar.
 */
export const propietario = pgTable(
  'propietario',
  {
    id: pk(),
    nombreEnc: text(),
    movilEnc: text(),
    dniEnc: text(),
    direccionEnc: text(),
    dniHash: text(),
    createdBy: createdBy(),
    ...timestamps,
  },
  (t) => [index().on(t.dniHash)],
);

/**
 * Clientes que se oponen a las estadísticas del panel (specs/026, FR-033). Cada venta crea su `propietario`, así que
 * una marca allí se perdería en la siguiente compra. Solo huellas (HMAC): una fila por DNI o por nombre y teléfono.
 */
export const oposicionEstadisticas = pgTable('oposicion_estadisticas', {
  huella: text().primaryKey(),
  personaId: uuid().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Datos de titular de quien se opone: id de su `propietario`, `receta` o `salida_importada`. */
export const oposicionDato = pgTable('oposicion_dato', {
  datoId: uuid().primaryKey(),
  personaId: uuid().notNull(),
});

export const receta = pgTable(
  'receta',
  {
    id: pk(),
    tipo: text().$type<TipoReceta>().notNull(),
    plataformaId: text().references(() => plataformaRecetaElectronica.id),
    idPlataforma: text(),
    numero: text(),
    fechaEmision: date(),
    tipoDispensacion: text(),
    clasePrescripcion: text(),
    tipoTratamiento: text(),
    veterinarioId: uuid().references(() => veterinario.id),
    numColegiado: text(),
    especieId: integer(),
    especieProduccion: boolean().notNull().default(false),
    animalIdentificacion: text(),
    numAnimales: integer(),
    rega: text(),
    indicacion: text(),
    declAntimicrobianos: jsonb(),
    plazoValidezDeclarado: jsonb(),
    validezEfectiva: date(),
    /** Fecha de la primera dispensación: referencia de validez en entregas diferidas (D-10b). */
    primeraDispensacionAt: timestamp({ withTimezone: true }),
    /** Dispensación ágil: cuándo se transcribieron los datos para el registro (null = pendiente si se difirió). */
    registroCompletadoAt: timestamp({ withTimezone: true }),
    propietarioId: uuid().references(() => propietario.id),
    firmaConfirmada: boolean().notNull().default(false),
    talonarioColegial: boolean().notNull().default(false),
    estado: text().$type<EstadoReceta>().notNull().default('BORRADOR'),
    sha256: text(),
    phash: text(),
    extraccion: jsonb(),
    /** Borrador y versión confirmada por la persona (valor extraído vs corregido, quién y cuándo). */
    confirmacion: jsonb(),
    correcciones: jsonb(),
    evaluacion: jsonb(),
    reglaVersionId: uuid().references(() => reglaVersion.id),
    reglaVersion: text(),
    /** escaneo (por defecto) | manual: alta sin imagen por la veterinaria responsable (specs/011). */
    origen: text().$type<'escaneo' | 'manual'>().notNull().default('escaneo'),
    /** Alta manual: por qué no se capturó la imagen (sin datos personales). */
    motivoAlta: text(),
    /** Alta manual en papel: dónde se guarda el original (sin datos personales). */
    custodiaPapel: text(),
    creadaPor: text().notNull(),
    ...timestamps,
  },
  (t) => [
    index().on(t.numero, t.numColegiado),
    index().on(t.origen),
    index().on(t.sha256),
    index().on(t.phash),
    index().on(t.estado),
  ],
);

export const recetaImagen = pgTable(
  'receta_imagen',
  {
    id: pk(),
    recetaId: uuid()
      .notNull()
      .references(() => receta.id),
    pagina: integer().notNull(),
    blobPath: text().notNull(),
    mime: text().notNull(),
    sha256: text().notNull(),
    ...createdOnly,
  },
  (t) => [uniqueIndex().on(t.recetaId, t.pagina)],
);

export const recetaLinea = pgTable(
  'receta_linea',
  {
    id: pk(),
    recetaId: uuid()
      .notNull()
      .references(() => receta.id),
    orden: integer().notNull(),
    textoMedicamento: text(),
    textoPrincipioActivo: text(),
    formaTexto: text(),
    concentracionTexto: text(),
    cantidadEnvases: integer(),
    formatoTexto: text(),
    unidadesMax: integer(),
    /** Unidades de dosificación prescritas (comprimidos, pipetas…) cuando la presentación es fraccionable. */
    unidadesFormaPrescritas: integer(),
    posologia: jsonb(),
    duracionDias: integer(),
    tiempoEsperaTexto: text(),
    nregistro: text(),
    cnPrescrito: text(),
    decision: text().$type<Decision>(),
    motivos: jsonb(),
    evidencias: jsonb(),
    estado: text().$type<EstadoLinea>().notNull().default('PENDIENTE'),
    /** Primera vez que la decisión fue PEDIR o se añadió a la lista de pedido (specs/024). */
    esperaDesde: timestamp({ withTimezone: true }),
    /** «Ya no se espera»: sale de la lista de recetas a la espera de pedido. */
    esperaDescartadaAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex().on(t.recetaId, t.orden)],
);

/**
 * Registro de salidas — APPEND-ONLY (trigger + permisos). Una anulación es una fila nueva
 * con `anula_dispensacion_id` apuntando a la original (contramovimiento); la vista
 * `v_dispensacion` deriva `anulada_por`.
 */
export const dispensacion = pgTable(
  'dispensacion',
  {
    id: pk(),
    recetaLineaId: uuid().references(() => recetaLinea.id),
    recetaId: uuid().references(() => receta.id),
    canal: text().notNull(), // presencial | online
    conReceta: boolean().notNull(),
    cn: text().notNull(),
    nregistro: text(),
    nombreFarmaco: text().notNull(),
    principioActivoTxt: text(),
    formaTxt: text(),
    especieTxt: text(),
    /** Especies de CIMAVet de la salida; nulo si no se identificó o si es anterior a specs/037. */
    especieIds: integer().array(),
    lote: text().notNull(),
    caducidad: date(),
    unidades: integer().notNull(),
    /** Dispensación fraccionada: unidades de dosificación entregadas (null = envases completos). */
    unidadesForma: integer(),
    /** Detalle de la fracción (specs/031); null en envases completos y en fracciones anteriores. */
    fraccion: jsonb().$type<FraccionDispensada>(),
    /** Texto de UNIDADES DISPENSADAS del registro de salidas ("1 caja 20 comprimidos"). */
    unidadesTexto: text(),
    /** Psicótropos: DNI/NIE de la persona que retira (identidad comprobada), cifrado (guía §4, psicótropos). */
    dniRetiraEnc: text(),
    gtin: text(),
    serial: text(),
    metodoCaptura: text().notNull(), // scanner | camara | manual | ventas_dia
    loteFefoRecomendado: text(),
    motivoLoteDistinto: text(),
    esSustitucion: boolean().notNull().default(false),
    cnPrescrito: text(),
    nombrePrescrito: text(),
    sustitucionId: uuid(),
    cambioFormato: boolean().notNull().default(false),
    cambioConcentracion: boolean().notNull().default(false),
    forzado: boolean().notNull().default(false),
    defectosForzados: text().array(),
    motivoForzado: text(),
    avisos: jsonb(),
    propietarioId: uuid().references(() => propietario.id),
    referenciaPedido: text(),
    procedimientoVersion: text(),
    reglaVersion: text(),
    empleado: text().notNull(),
    fechaVenta: timestamp({ withTimezone: true }).notNull(),
    /** Contramovimiento: si no es null, esta fila ANULA la dispensación indicada. */
    anulaDispensacionId: uuid(),
    motivoAnulacion: text(),
    /** Modo de dispensación: en_vivo (por defecto) | retrospectivo (specs/004-multi-rx-ticket-training-mode, D-14). */
    modo: text().notNull().default('en_vivo'),
    /** Fecha original de la dispensación si fue en el pasado (solo modo retrospectivo). */
    fechaOriginal: date(),
    ...createdOnly,
  },
  (t) => [
    index().on(t.fechaVenta),
    index().on(t.recetaLineaId),
    index().on(t.cn, t.lote),
    uniqueIndex().on(t.anulaDispensacionId),
  ],
);

/** Salida vigente: no es una anulación ni ha sido anulada. Úsese siempre que se cuenten salidas. */
export const dispensacionVigente = sql`(${dispensacion.anulaDispensacionId} is null and not exists (select 1 from dispensacion a where a.anula_dispensacion_id = ${dispensacion.id}))`;

/** Día (Madrid) en que se entregó, también si se registró después: el del registro. */
export const diaRegistro = sql<string>`coalesce(${dispensacion.fechaOriginal}, (${dispensacion.fechaVenta} at time zone 'Europe/Madrid')::date)::text`;

/** El 7.º dígito es de control: el medicamento lo identifican los seis primeros. */
export const cn6 = (columna: AnyPgColumn) => sql<string>`left(trim(${columna}), 6)`;

export const sustitucion = pgTable(
  'sustitucion',
  {
    id: pk(),
    recetaLineaId: uuid()
      .notNull()
      .references(() => recetaLinea.id),
    cnPrescrito: text(),
    cnPropuesto: text().notNull(),
    nregistroPropuesto: text(),
    equivalencia: jsonb().notNull(),
    consentimientoTutor: jsonb(),
    avisoVeterinario: jsonb(),
    urgencia: jsonb(),
    autorizacion: jsonb(),
    anotacion: jsonb(),
    rechazo: jsonb(),
    historial: jsonb().notNull().default([]),
    estado: text().$type<EstadoSustitucion>().notNull(),
    modo: text().$type<ModoSustitucion>().notNull(),
    procedimientoVersion: text(),
    ...timestamps,
  },
  (t) => [index().on(t.estado)],
);

export const pedidoPendiente = pgTable(
  'pedido_pendiente',
  {
    id: pk(),
    cn: text().notNull(),
    nregistro: text(),
    unidades: integer().notNull(),
    motivo: text().notNull(),
    recetaLineaId: uuid().references(() => recetaLinea.id),
    /** Contacto del tutor cifrado (opcional en presencial). */
    contactoTutorEnc: text(),
    estado: text()
      .$type<'pendiente' | 'recibido' | 'entregado' | 'cancelado'>()
      .notNull()
      .default('pendiente'),
    creadoPor: text().notNull(),
    /** La incrementa cada cambio (specs/028, R11). */
    version: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index().on(t.estado), index().on(t.cn)],
);
