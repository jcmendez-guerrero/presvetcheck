import { z } from 'zod';
import { IsoDate } from './receta';
import { TextoPublico } from './respuestas/comun';
import { FechaReal } from './trazabilidad';

/**
 * Panel de análisis (specs/026). Esquemas cerrados: ningún campo del titular, del animal ni de la explotación, ni el
 * número de receta, ni quién la firmó o en qué centro. Lo que no está aquí no puede salir de la API.
 */

export const TIPOS_SALIDA_ANALISIS = ['receta', 'presencial', 'online'] as const;
export type TipoSalidaAnalisis = (typeof TIPOS_SALIDA_ANALISIS)[number];
export const TEXTO_TIPO_SALIDA: Record<TipoSalidaAnalisis, string> = {
  receta: 'Con receta',
  presencial: 'Sin receta (presencial)',
  online: 'Sin receta (online)',
};

// ── Consulta ─────────────────────────────────────────────────────────────────
/** Huella de una identidad: en los enlaces y las trazas no viajan nombres ni números de colegiado. */
const ClaveHuella = z.string().regex(/^[0-9a-f]{16}$/, 'Filtro no válido');
/** Código nacional o, si el medicamento no lo tiene, huella de su nombre. */
const ClaveMedicamento = z.string().regex(/^(\d{6,7}|[0-9a-f]{16})$/, 'Filtro no válido');

// Todo el periodo se suma en memoria: con cinco años, dos consultas a la vez podían agotar la del servidor.
const MAX_ANIOS_ANALISIS = 2;
const periodo = { desde: FechaReal, hasta: FechaReal };
const filtros = {
  medicamento: ClaveMedicamento.optional(),
  especie: ClaveHuella.optional(),
  tipo: z.enum(TIPOS_SALIDA_ANALISIS).optional(),
  localidadCliente: ClaveHuella.optional(),
  localidadCentro: ClaveHuella.optional(),
};
/** Van solos: combinarlos con otro filtro permitiría deducir de quién es una cifra restando (FR-032). */
export const FILTROS_LOCALIDAD = ['localidadCliente', 'localidadCentro'] as const;
const localidadSola = (q: Partial<Record<keyof typeof filtros, unknown>>) =>
  FILTROS_LOCALIDAD.every((l) => !q[l]) ||
  (Object.keys(filtros) as (keyof typeof filtros)[]).filter((f) => q[f]).length === 1;
const LOCALIDAD_SOLA = { message: 'El filtro de localidad no se puede combinar con otros' };
type ConPeriodo = { desde: string; hasta: string };
const conPeriodoValido = <T extends z.ZodType<ConPeriodo>>(esquema: T) =>
  esquema
    .refine((q) => q.desde <= q.hasta, {
      path: ['hasta'],
      message: 'La fecha final no puede ser anterior a la inicial',
    })
    .refine((q) => q.hasta < `${Number(q.desde.slice(0, 4)) + MAX_ANIOS_ANALISIS}${q.desde.slice(4)}`, {
      path: ['desde'],
      message: `El periodo no puede superar ${MAX_ANIOS_ANALISIS} años`,
    });

/** Estrictas: un filtro que la consulta no admite se rechaza, no se ignora en silencio. */
export const ActividadQuery = conPeriodoValido(z.strictObject({ ...periodo, ...filtros })).refine(
  localidadSola,
  LOCALIDAD_SOLA,
);
export const MovimientosAnalisisQuery = conPeriodoValido(
  z.strictObject({ ...periodo, medicamento: filtros.medicamento }),
);
export const LocalidadesQuery = conPeriodoValido(z.strictObject(periodo));
export type FiltrosAnalisis = Omit<z.infer<typeof ActividadQuery>, 'desde' | 'hasta'>;
export interface PeriodoAnalisis {
  desde: string;
  hasta: string;
}

/** De qué consulta sale cada descarga: admite exactamente sus filtros. */
export const BLOQUES_ANALISIS = {
  'resumen-actividad': 'actividad',
  'evolucion-actividad': 'actividad',
  recetados: 'actividad',
  dispensados: 'actividad',
  especies: 'actividad',
  'resumen-movimientos': 'movimientos',
  'evolucion-movimientos': 'movimientos',
  movimientos: 'movimientos',
  proveedores: 'movimientos',
  motivos: 'movimientos',
  'localidades-clientes': 'localidades',
  'localidades-centros': 'localidades',
} as const;
export type BloqueAnalisis = keyof typeof BLOQUES_ANALISIS;
/** Filtros que no admite cada consulta. */
export const FILTROS_SIN_EFECTO = {
  actividad: [],
  movimientos: ['especie', 'tipo', 'localidadCliente', 'localidadCentro'],
  localidades: ['medicamento', 'especie', 'tipo', 'localidadCliente', 'localidadCentro'],
} as const satisfies Record<string, readonly (keyof FiltrosAnalisis)[]>;

export const DescargaAnalisisQuery = conPeriodoValido(
  z.strictObject({
    bloque: z.enum(Object.keys(BLOQUES_ANALISIS) as [BloqueAnalisis, ...BloqueAnalisis[]]),
    ...periodo,
    ...filtros,
  }),
)
  .refine(localidadSola, LOCALIDAD_SOLA)
  .superRefine((q, c) => {
    for (const f of FILTROS_SIN_EFECTO[BLOQUES_ANALISIS[q.bloque]])
      if (q[f] !== undefined)
        c.addIssue({ code: 'custom', path: [f], message: 'Este filtro no se aplica a la descarga elegida' });
  });

// ── Respuestas ───────────────────────────────────────────────────────────────
const entero = z.number().int().nonnegative();
const pct = z.number().min(0).max(100);
const base = { valor: entero, porcentaje: pct };

export const FilaClasificacion = z.strictObject({ clave: TextoPublico, nombre: TextoPublico, ...base });
export type FilaClasificacion = z.infer<typeof FilaClasificacion>;
export const FilaMedicamento = FilaClasificacion.extend({
  /** Nulo: sin código nacional (registros importados). */
  cn: TextoPublico.nullable(),
  /** Porcentaje que suman esta fila y las anteriores. */
  acumulado: pct,
});
export type FilaMedicamento = z.infer<typeof FilaMedicamento>;

const clasificacion = <T extends z.ZodType>(fila: T) =>
  z.strictObject({
    filas: z.array(fila),
    sinIdentificar: z.strictObject(base).nullable(),
    /** Con filtro de localidad: filas que no se detallan para no identificar a nadie. */
    agrupadas: z.strictObject(base).nullable(),
    /** Porcentaje de recetas con el dato; nulo si no procede o no hay recetas. */
    cobertura: pct.nullable(),
  });
export const Clasificacion = clasificacion(FilaClasificacion);
export type Clasificacion<F = FilaClasificacion> = Omit<z.infer<typeof Clasificacion>, 'filas'> & {
  filas: F[];
};

/** `anterior` nulo: no hay datos en el periodo anterior. */
const comparada = z.strictObject({ actual: entero, anterior: entero.nullable() });
const parte = z.strictObject({
  si: entero,
  /** Recetas clasificadas, sobre las que se calcula el porcentaje. */
  total: entero,
  sinClasificar: entero,
});
const opcion = z.strictObject({ clave: TextoPublico, nombre: TextoPublico });
const mesesUsados = z.strictObject({ desde: IsoDate, hasta: IsoDate });
const granularidad = z.enum(['dia', 'semana', 'mes']);
export type Granularidad = z.infer<typeof granularidad>;

export const Actividad = z.strictObject({
  generadoAt: TextoPublico,
  /** Con filtro de localidad, los meses completos usados; si no, nulo. */
  meses: mesesUsados.nullable(),
  cifras: z.strictObject({
    recetas: comparada,
    envasesDispensados: comparada,
    /** Entregas de unidades sueltas: no suman envases. Nulo con filtro de localidad, como `sinEnvases`. */
    fracciones: entero.nullable(),
    /** Salidas importadas con la cantidad en texto: no suman envases y se avisa. */
    sinEnvases: z.strictObject({ actual: entero, anterior: entero }).nullable(),
  }),
  granularidad,
  /** Vacía si con el filtro de localidad algún mes no reúne el mínimo. */
  evolucion: z.array(z.strictObject({ tramo: IsoDate, recetas: entero, envases: entero })),
  masRecetados: clasificacion(FilaMedicamento),
  masDispensados: clasificacion(FilaMedicamento),
  especies: Clasificacion,
  /** Nulas si con el filtro de localidad alguna parte no reúne el mínimo. */
  sustituciones: parte.nullable(),
  antibioticos: parte.nullable(),
  /** Valores de los filtros: los del periodo, sin aplicar filtros. */
  opciones: z.strictObject({
    medicamentos: z.array(opcion),
    especies: z.array(opcion),
  }),
});
export type Actividad = z.infer<typeof Actividad>;

export const MovimientosAnalisis = z.strictObject({
  generadoAt: TextoPublico,
  cifras: z.strictObject({ envasesRecibidos: comparada, envasesRetirados: comparada }),
  granularidad,
  evolucion: z.array(z.strictObject({ tramo: IsoDate, recibidos: entero, retirados: entero })),
  porMedicamento: z.array(
    z.strictObject({
      clave: TextoPublico,
      cn: TextoPublico.nullable(),
      nombre: TextoPublico,
      recibidos: entero,
      dispensados: entero,
      retirados: entero,
    }),
  ),
  /** Salidas del periodo que no suman en `dispensados`. */
  sinEnvases: entero,
  proveedores: Clasificacion,
  motivos: Clasificacion,
});
export type MovimientosAnalisis = z.infer<typeof MovimientosAnalisis>;

export const RepartoLocalidades = z.strictObject({
  filas: z.array(z.strictObject({ nombre: TextoPublico, ...base })),
  otras: z.strictObject(base).nullable(),
  /** Hay localidades por debajo del mínimo que no se pueden agrupar sin revelarlas. */
  ocultas: z.boolean(),
  cobertura: pct.nullable(),
});
export type RepartoLocalidades = z.infer<typeof RepartoLocalidades>;
export const Localidades = z.strictObject({
  generadoAt: TextoPublico,
  /** Meses naturales completos usados; nulo si el periodo no contiene ninguno. */
  meses: mesesUsados.nullable(),
  /** Entregas por localidad del cliente. */
  clientes: RepartoLocalidades,
  /** Recetas por localidad del centro veterinario. */
  centros: RepartoLocalidades,
  /** Las que reúnen el mínimo para usarse como filtro. */
  opciones: z.strictObject({ clientes: z.array(opcion), centros: z.array(opcion) }),
});
export type Localidades = z.infer<typeof Localidades>;

/** Cliente que se opone a las estadísticas, o que retira su oposición (FR-033). */
export const ClienteOposicion = z.strictObject({
  nombre: z.string().trim().regex(/\p{L}/u, 'Escribe el nombre').max(200),
  telefono: z
    .string()
    .max(30)
    .refine((t) => t.replace(/\D/g, '').length >= 9, 'Escribe un teléfono de 9 cifras'),
  dni: z.string().trim().max(20).nullable().default(null),
});
export type ClienteOposicion = z.infer<typeof ClienteOposicion>;
export const OposicionRegistrada = z.strictObject({
  /** Entregas de esa persona que dejan de contar. */
  entregas: entero,
});
export type OposicionRegistrada = z.infer<typeof OposicionRegistrada>;
