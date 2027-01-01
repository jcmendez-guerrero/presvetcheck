import { z } from 'zod';
import { CodigoIncidencia } from './codes';
import { Severidad } from './enums';

/**
 * Esquemas de los ficheros de reglas `config/rules/*.yaml` (SPEC §4.1, §4.4, §4.10).
 * Las reglas legales viven como datos; el dominio solo las interpreta.
 */

const SeveridadCampo = z.enum(['AVISO', 'BLOQUEANTE_FORMA', 'BLOQUEANTE_DURO', 'NO_APLICA', 'OPCIONAL']);
export type SeveridadCampo = z.infer<typeof SeveridadCampo>;

const ReglaCampo = z.object({
  codigo: CodigoIncidencia,
  compania: SeveridadCampo,
  produccion: SeveridadCampo,
  /** Severidad en compañía cuando la especie tiene identificación individual obligatoria. */
  compania_id_individual: SeveridadCampo.optional(),
  /** Solo se exige si la línea contiene un antimicrobiano. */
  solo_si_antimicrobiano: z.boolean().optional(),
  nota: z.string().optional(),
});
export type ReglaCampo = z.infer<typeof ReglaCampo>;

export const CAMPOS_RECETA = [
  'numero_receta',
  'tipo_dispensacion',
  'titular_nombre',
  'titular_telefono',
  'rega',
  'especie',
  'animal_identificacion',
  'num_animales',
  'fecha_emision',
  'veterinario_nombre',
  'veterinario_telefono',
  'veterinario_email',
  'num_colegiado',
  'firma',
  'medicamento_nombre',
  'principio_activo',
  'clase_prescripcion',
  'indicacion',
  'declaracion_antimicrobiano',
  'forma_concentracion',
  'cantidad',
  'posologia',
  'tiempo_espera',
  'plazo_validez',
  'advertencias',
] as const;
export type CampoReceta = (typeof CAMPOS_RECETA)[number];

export const RecetaCamposRulesSchema = z.object({
  version: z.string(),
  campos: z.record(z.enum(CAMPOS_RECETA), ReglaCampo).refine((c) => CAMPOS_RECETA.every((k) => k in c), {
    message: 'Faltan campos en receta-campos: deben estar todos los de SPEC §4.1.2',
  }),
  /** Especies (id de la maestra de CIMAVet) con identificación individual obligatoria. */
  especies_id_individual: z.array(z.number().int()),
  /** Prefijos ATC que identifican un antimicrobiano (además de antibiotico=true). */
  antimicrobianos_atc_prefijos: z.array(z.string()),
  /** Prefijos ATC excluidos de la validez de crónico/preventivo (gases medicinales, etc.). */
  excluidos_cronico_atc_prefijos: z.array(z.string()).default([]),
  /**
   * Campos cuya presencia en la receta se puede confirmar sin transcribirlos antes de dispensar (animales de
   * compañía): se transcriben después para el registro. Los demás se comprueban siempre antes de dispensar.
   */
  diferibles_registro: z.array(z.enum(CAMPOS_RECETA)).default([]),
  /** Severidad por defecto de las incidencias no ligadas a un campo. */
  incidencias: z.partialRecord(CodigoIncidencia, Severidad),
  /** Grupo "producto no válido": forzable salvo PRODUCT_VALIDITY_HARD_BLOCK=true. */
  producto_no_valido: z.array(CodigoIncidencia),
});
export type RecetaCamposRules = z.infer<typeof RecetaCamposRulesSchema>;

const Plazo = z
  .object({ dias: z.number().int().positive().optional(), meses: z.number().int().positive().optional() })
  .refine((p) => (p.dias === undefined) !== (p.meses === undefined), { message: 'Indica dias o meses' });
export type Plazo = z.infer<typeof Plazo>;

export const ValidezRulesSchema = z.object({
  version: z.string(),
  general: Plazo,
  antimicrobiano: Plazo,
  cronico_no_productora: Plazo,
  /** Producción: crónico/periódico recogido en el plan sanitario de la explotación o pautado por el veterinario de la ADS. */
  cronico_plan_sanitario: Plazo,
  preventivo_no_productora: Plazo,
  estupefaciente: Plazo,
  psicotropo: Plazo,
});
export type ValidezRules = z.infer<typeof ValidezRulesSchema>;

export const SustitucionExclusionesSchema = z.object({
  version: z.string(),
  exclusiones: z.array(
    z
      .object({
        nregistro: z.string().nullable().default(null),
        pa_id: z.number().int().nullable().default(null),
        motivo: z.string(),
        fuente: z.string(),
      })
      .refine((e) => e.nregistro !== null || e.pa_id !== null, { message: 'nregistro o pa_id' }),
  ),
});
export type SustitucionExclusiones = z.infer<typeof SustitucionExclusionesSchema>;

export const EquivalenciaRulesSchema = z.object({
  version: z.string(),
  indicacion: z.object({
    umbral_coincide: z.number().min(0).max(1),
    umbral_probable: z.number().min(0).max(1),
    palabras_vacias: z.array(z.string()),
    sinonimos: z.array(z.array(z.string()).min(2)),
  }),
  /** Subcategoría de especie → especie base (id de la maestra de CIMAVet). */
  especie_padre: z.record(z.string(), z.number().int()).default({}),
});
export type EquivalenciaRules = z.infer<typeof EquivalenciaRulesSchema>;

export const PreciosRulesSchema = z.object({
  version: z.string(),
  iva_por_defecto_medicamento: z.number(),
  iva_por_defecto_producto: z.number(),
  /** IVA (%) → recargo de equivalencia (%). Claves como texto: "10", "21", "4". */
  recargo_equivalencia: z.record(z.string(), z.number()),
  decimales_almacen: z.number().int().default(4),
  decimales_pantalla: z.number().int().default(2),
  /** Decisión D-15 (resuelta: `precio_coste`): valor enviado como coste de compra del proveedor en Siweb360 (specs/016). */
  coste_proveedor_base: z.enum(['precio_coste', 'precio_neto']).default('precio_coste'),
});
export type PreciosRules = z.infer<typeof PreciosRulesSchema>;

/** Motivos legales para ver un DNI completo (specs/023). */
export const MotivosDniRulesSchema = z.object({
  version: z.string(),
  motivos: z
    .array(
      z.object({
        codigo: z.string().regex(/^[A-Z_]+$/),
        texto: z.string().min(1),
        exige_explicacion: z.boolean().default(false),
      }),
    )
    .min(1)
    .refine((m) => new Set(m.map((x) => x.codigo)).size === m.length, { message: 'Códigos repetidos' }),
});
export type MotivosDniRules = z.infer<typeof MotivosDniRulesSchema>;

const EspecieId = z.number().int().positive();

/** Especies de destino de CIMAVet: qué se ofrece y qué textos se reconocen (specs/037). */
export const EspeciesRulesSchema = z
  .object({
    version: z.string(),
    /** Texto normalizado → especie. */
    sinonimos: z.record(z.string(), EspecieId),
    /** Ni se ofrecen ni se reconocen. */
    excluidas: z.array(EspecieId),
    /** Se ofrecen, pero no se asignan solas a partir de un texto. */
    genericas: z.array(EspecieId),
    /** Especie → ¿productora de alimentos? Si no está, hay que preguntarlo. */
    produccion: z.record(z.string().regex(/^\d+$/), z.boolean()),
    habituales: z.array(EspecieId),
  })
  .refine(
    (r) => {
      const usadas = [
        ...Object.values(r.sinonimos),
        ...r.genericas,
        ...Object.keys(r.produccion).map(Number),
      ];
      return ![...usadas, ...r.habituales].some((id) => r.excluidas.includes(id));
    },
    { message: 'Una especie excluida no puede estar en otra lista' },
  );
export type EspeciesRules = z.infer<typeof EspeciesRulesSchema>;

/** Conjunto de reglas activas, con la versión que se guarda en cada evaluación. */
export interface RulesBundle {
  /** Identificador compuesto (`fichero@hash` de cada fichero) que se guarda con cada decisión. */
  version: string;
  recetaCampos: RecetaCamposRules;
  validez: ValidezRules;
  exclusiones: SustitucionExclusiones;
  equivalencia: EquivalenciaRules;
  precios: PreciosRules;
  motivosDni: MotivosDniRules;
  especies: EspeciesRules;
}

export const RULE_FILES = {
  recetaCampos: { fichero: 'receta-campos.v1.yaml', schema: RecetaCamposRulesSchema },
  validez: { fichero: 'validez.v1.yaml', schema: ValidezRulesSchema },
  exclusiones: { fichero: 'sustitucion-exclusiones.v1.yaml', schema: SustitucionExclusionesSchema },
  equivalencia: { fichero: 'equivalencia.v1.yaml', schema: EquivalenciaRulesSchema },
  precios: { fichero: 'precios.v2.yaml', schema: PreciosRulesSchema },
  motivosDni: { fichero: 'motivos-dni.v1.yaml', schema: MotivosDniRulesSchema },
  especies: { fichero: 'especies.v1.yaml', schema: EspeciesRulesSchema },
} as const;
