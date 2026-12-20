import { z } from 'zod';
import { IsoDate } from './receta';

/** Ficha de un medicamento en Registros (specs/020). Sin datos del propietario ni notas libres. */
export const TIPOS_MOVIMIENTO_FICHA = [
  'entrada',
  'salida_con_receta',
  'salida_presencial',
  'salida_online',
  'baja',
  'anulacion_baja',
  'alta',
  'anulacion_alta',
] as const;

export const MovimientoFicha = z.object({
  fecha: IsoDate,
  tipo: z.enum(TIPOS_MOVIMIENTO_FICHA),
  /** Envases completos. */
  unidades: z.number().int(),
  unidadesTexto: z.string().nullable(),
  /** Nº de albarán, nº de receta o motivo de la baja. */
  referencia: z.string().nullable(),
  importado: z.boolean(),
  /** Salida anulada: se enseña, pero no suma. */
  anulado: z.boolean(),
});
export type MovimientoFicha = z.infer<typeof MovimientoFicha>;

export const TotalesFicha = z.object({
  entradas: z.number().int(),
  salidas: z.number().int(),
  bajas: z.number().int(),
  altas: z.number().int(),
  /** Hay salidas en fracciones, que no suman envases completos. */
  conFracciones: z.boolean(),
});
export type TotalesFicha = z.infer<typeof TotalesFicha>;

export const LoteFicha = z.object({
  /** Vacío: movimientos sin lote. */
  lote: z.string(),
  caducidades: z.array(IsoDate),
  totales: TotalesFicha,
  movimientos: z.array(MovimientoFicha),
});
export type LoteFicha = z.infer<typeof LoteFicha>;

export const FichaMedicamento = z.object({
  cn: z.string(),
  desde: IsoDate,
  hasta: IsoDate,
  nombre: z.string(),
  /** Datos de CIMAVet; `null` si ya no figura en el catálogo. */
  catalogo: z
    .object({
      nregistro: z.string(),
      principiosActivos: z.string().nullable(),
      forma: z.string().nullable(),
      labtitular: z.string().nullable(),
      receta: z.boolean(),
      psicotropo: z.boolean(),
      estupefaciente: z.boolean(),
      actualizadoAt: z.string(),
    })
    .nullable(),
  lotes: z.array(LoteFicha),
  totales: TotalesFicha,
});
export type FichaMedicamento = z.infer<typeof FichaMedicamento>;
