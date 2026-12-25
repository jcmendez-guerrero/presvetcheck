import { z } from 'zod';

/** Retiradas de medicamentos con albarán (specs/018). Contrato en specs/018-medicine-withdrawal-note/contracts/api.md. */

export const MOTIVOS_RETIRADA = [
  'CADUCADO',
  'ALERTA_SANITARIA',
  'DEVOLUCION_PROVEEDOR',
  'ROTURA',
  'ROBO_PERDIDA',
  'OTRO',
] as const;
export type MotivoRetirada = (typeof MOTIVOS_RETIRADA)[number];

/** Máximo de retiradas que devuelve la lista, las más recientes; la pantalla avisa al llegar a él. */
export const MAX_RETIRADAS_LISTA = 500;

export const TEXTO_MOTIVO_RETIRADA: Record<MotivoRetirada, string> = {
  CADUCADO: 'Caducado',
  ALERTA_SANITARIA: 'Alerta sanitaria',
  DEVOLUCION_PROVEEDOR: 'Devolución a proveedor',
  ROTURA: 'Rotura',
  ROBO_PERDIDA: 'Robo o pérdida',
  OTRO: 'Otro',
};

export const AVISOS_STOCK_RETIRADA = ['STOCK_INSUFICIENTE', 'STOCK_NO_CONSULTADO'] as const;
export type AvisoStockRetirada = (typeof AVISOS_STOCK_RETIRADA)[number];

const fechaIso = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa el formato AAAA-MM-DD')
  .meta({ personal: false });
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

/** Proveedor de origen: un distribuidor conocido, un texto (entrada importada) o `null` = «Desconocido». */
export const ProveedorRetirada = z
  .union([
    z.object({ distribuidorId: z.string().uuid() }),
    z.object({ texto: z.string().trim().min(1).max(200) }),
  ])
  .nullable();
export type ProveedorRetirada = z.infer<typeof ProveedorRetirada>;

/** Código nacional de 6 cifras; la séptima, si viene, es el dígito de control y se descarta. */
export const CnRetirada = z
  .string()
  .trim()
  .regex(/^\d{6,7}$/, 'El código nacional tiene 6 o 7 cifras')
  .transform((v) => v.slice(0, 6));

export const LineaRetiradaBody = z.object({
  cn: CnRetirada,
  lote: z.string().trim().min(1).max(60),
  // Admite día 00 o solo mes/año; el dominio lo pasa a último día del mes.
  caducidad: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}(-\d{2})?$/, 'Usa el formato AAAA-MM-DD'),
  unidades: z.number().int().positive(),
  motivo: z.enum(MOTIVOS_RETIRADA),
  referenciaAlerta: textoOpcional(200),
  nota: textoOpcional(500),
  proveedor: ProveedorRetirada,
  actualizarStock: z.boolean(),
  /** Un cliente lo devolvió y esa devolución ya consta: no cuenta otra vez en el informe anual (specs/030). */
  devueltoPorCliente: z.boolean().default(false),
});
export type LineaRetiradaBody = z.infer<typeof LineaRetiradaBody>;

export const CrearRetiradaBody = z.object({
  nota: textoOpcional(500),
  lineas: z.array(LineaRetiradaBody).min(1).max(100),
});
export type CrearRetiradaBody = z.infer<typeof CrearRetiradaBody>;

export const AnularRetiradaBody = z.object({
  motivo: z.string().trim().min(5, 'Escribe un motivo de al menos 5 caracteres').max(500),
});
export type AnularRetiradaBody = z.infer<typeof AnularRetiradaBody>;

export const RecordatorioStock = z.object({
  cn: z.string().meta({ personal: false }),
  lote: z.string().meta({ personal: false }),
  unidades: z.number().int(),
});
export type RecordatorioStock = z.infer<typeof RecordatorioStock>;

export const ProveedorConocido = z.object({
  id: z.string().uuid().meta({ personal: false }).nullable(),
  nombre: z.string().meta({ personal: false }),
});
export type ProveedorConocido = z.infer<typeof ProveedorConocido>;

export const ProveedoresRetirada = z.array(
  z.object({ id: z.string().meta({ personal: false }), nombre: z.string().meta({ personal: false }) }),
);

export const LotesRetiradaResponse = z.object({
  cn: z.string().meta({ personal: false }),
  nombre: z.string().meta({ personal: false }),
  psicotropo: z.boolean(),
  lotes: z.array(
    z.object({
      lote: z.string().meta({ personal: false }),
      caducidad: fechaIso,
      proveedores: z.array(ProveedorConocido),
    }),
  ),
  /** `null` cuando Siweb360 no respondió o el producto no está relacionado. */
  stock: z.array(z.object({ lote: z.string().meta({ personal: false }), unidades: z.number() })).nullable(),
});
export type LotesRetiradaResponse = z.infer<typeof LotesRetiradaResponse>;

export const ESCRITURAS_STOCK_RETIRADA = ['encolada', 'desactivada', 'no_marcada'] as const;
export type EscrituraStockRetirada = (typeof ESCRITURAS_STOCK_RETIRADA)[number];

export const CrearRetiradaResponse = z.object({
  id: z.string().uuid().meta({ personal: false }),
  numero: z.string().meta({ personal: false }),
  escrituraStock: z.enum(ESCRITURAS_STOCK_RETIRADA),
  recordatorios: z.array(RecordatorioStock),
});
export type CrearRetiradaResponse = z.infer<typeof CrearRetiradaResponse>;

export const AnularRetiradaResponse = z.object({ recordatorios: z.array(RecordatorioStock) });
export type AnularRetiradaResponse = z.infer<typeof AnularRetiradaResponse>;

/**
 * Estado de una línea: vinculada a un movimiento de Siweb360, enviada por la app, pendiente de dar de baja en
 * Siweb360, todavía dentro del plazo de vinculación, importada (ni vínculo ni pendiente), o de una retirada anulada
 * sin salida (no hay que darla de baja).
 */
export const ESTADOS_LINEA_RETIRADA = [
  'vinculada',
  'enviada',
  'pendiente',
  'en_plazo',
  'importada',
  'anulada',
] as const;
export type EstadoLineaRetirada = (typeof ESTADOS_LINEA_RETIRADA)[number];

export const RetiradaResponse = z.object({
  id: z.string().uuid().meta({ personal: false }),
  numero: z.string().meta({ personal: false }),
  fecha: fechaIso,
  nota: z.string().meta({ personal: 'libre' }).nullable(),
  creadaPor: z.string().meta({ personal: 'profesional' }),
  confirmadaAt: z.string().meta({ personal: false }),
  importada: z.boolean(),
  estado: z.enum(['vigente', 'anulada']),
  anulacion: z
    .object({
      motivo: z.string().meta({ personal: 'libre' }),
      actor: z.string().meta({ personal: 'profesional' }),
      at: z.string().meta({ personal: false }),
    })
    .nullable(),
  lineas: z.array(
    z.object({
      numero: z.number().int(),
      cn: z.string().meta({ personal: false }),
      nombre: z.string().meta({ personal: false }),
      lote: z.string().meta({ personal: false }),
      caducidad: fechaIso,
      unidades: z.number().int(),
      motivo: z.enum(MOTIVOS_RETIRADA),
      referenciaAlerta: z.string().meta({ personal: 'libre' }).nullable(),
      nota: z.string().meta({ personal: 'libre' }).nullable(),
      proveedor: z.string().meta({ personal: false }).nullable(),
      origenDatos: z.enum(['entradas', 'manual']),
      actualizarStock: z.boolean(),
      avisoStock: z.enum(AVISOS_STOCK_RETIRADA).nullable(),
      stockLeido: z.number().int().nullable(),
      estado: z.enum(ESTADOS_LINEA_RETIRADA),
    }),
  ),
});
export type RetiradaResponse = z.infer<typeof RetiradaResponse>;

export const ListaRetiradasQuery = z.object({
  desde: fechaIso.optional(),
  hasta: fechaIso.optional(),
  motivo: z.enum(MOTIVOS_RETIRADA).optional(),
  proveedor: z.string().trim().min(1).optional(),
  cn: z
    .string()
    .trim()
    .min(1)
    .transform((v) => v.slice(0, 6))
    .optional(),
  lote: z.string().trim().min(1).optional(),
});
export type ListaRetiradasQuery = z.infer<typeof ListaRetiradasQuery>;

export const RetiradaResumen = z.object({
  id: z.string().uuid().meta({ personal: false }),
  numero: z.string().meta({ personal: false }),
  fecha: fechaIso,
  estado: z.enum(['vigente', 'anulada']),
  pendienteSiweb: z.boolean(),
  importada: z.boolean(),
  lineas: z.number().int(),
  motivos: z.array(z.enum(MOTIVOS_RETIRADA)),
  proveedores: z.array(z.string().meta({ personal: false })),
});
export type RetiradaResumen = z.infer<typeof RetiradaResumen>;
