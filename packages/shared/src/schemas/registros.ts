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
  unidadesTexto: z.string().meta({ personal: false }).nullable(),
  /** Nº de albarán, nº de receta o motivo de la baja. */
  referencia: z.string().meta({ personal: 'libre' }).nullable(),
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
  lote: z.string().meta({ personal: false }),
  caducidades: z.array(IsoDate),
  totales: TotalesFicha,
  movimientos: z.array(MovimientoFicha),
});
export type LoteFicha = z.infer<typeof LoteFicha>;

export const FichaMedicamento = z.object({
  cn: z.string().meta({ personal: false }),
  desde: IsoDate,
  hasta: IsoDate,
  nombre: z.string().meta({ personal: false }),
  /** Datos de CIMAVet; `null` si ya no figura en el catálogo. */
  catalogo: z
    .object({
      nregistro: z.string().meta({ personal: false }),
      principiosActivos: z.string().meta({ personal: false }).nullable(),
      forma: z.string().meta({ personal: false }).nullable(),
      labtitular: z.string().meta({ personal: false }).nullable(),
      receta: z.boolean(),
      psicotropo: z.boolean(),
      estupefaciente: z.boolean(),
      actualizadoAt: z.string().meta({ personal: false }),
    })
    .nullable(),
  lotes: z.array(LoteFicha),
  totales: TotalesFicha,
});
export type FichaMedicamento = z.infer<typeof FichaMedicamento>;
