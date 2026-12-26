import { z } from 'zod';

export const MotivoFraccion = z.enum(['tratamiento', 'propietario']);
export type MotivoFraccion = z.infer<typeof MotivoFraccion>;

/** Detalle de una salida en fracción (`dispensacion.fraccion`, specs/031). Una fila por lote y formato. */
export const FraccionDispensada = z.object({
  /** Producto de fracción de Siweb360; null si se tomó de una caja. */
  variantId: z.number().int().positive().nullable(),
  sku: z.string().nullable(),
  formato: z.string().min(1),
  /** En unidades del formato: 1 blíster. */
  cantidad: z.number().int().positive(),
  /** Unidades de dosificación por formato; null si no se conocen. */
  contenido: z.number().int().positive().nullable(),
  motivo: MotivoFraccion,
  /** El acuerdo es verbal; quién lo confirmó es el empleado de la salida. */
  acuerdoPropietario: z.literal(true),
  confirmaNoSupera: z.boolean(),
  /** Texto del Nomenclátor en ese momento. */
  fraccionAutorizada: z.string().nullable(),
});
export type FraccionDispensada = z.infer<typeof FraccionDispensada>;
