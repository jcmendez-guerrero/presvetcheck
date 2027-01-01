import { z } from 'zod';
import {
  Canal,
  CodigoIncidencia,
  IsoDate,
  MetodoCaptura,
  MotivoFraccion,
  PlantillaSalidas,
  TipoDocumento,
} from '@mmx/shared';

/** DTOs de la API (validación de entrada con zod; OpenAPI generado a partir de ellos). */

export const IdParam = z.object({ id: z.uuid() });

export const SolicitudForzadoDto = z.object({
  codigos: z.array(CodigoIncidencia).min(1),
  motivo: z.string().max(1000),
  aceptaRiesgos: z.boolean(),
});

export const EvaluarBody = z
  .object({
    /** Vista previa de forzados por línea (se validan igual que al dispensar). */
    forzados: z.record(z.string().regex(/^\d+$/), SolicitudForzadoDto).optional(),
    /** Alta manual (specs/011): fecha de entrega prevista para calcular la validez en esa fecha. */
    fechaReferencia: IsoDate.nullable().optional(),
    /** Modo formación (specs/017): la entrega ya ocurrió; no cuenta el stock de hoy y la validez es la de esa fecha. */
    retrospectivo: z.boolean().optional(),
    /** Líneas en las que el propietario no quiere la fracción (specs/031). */
    sinFraccion: z.array(z.number().int().positive()).max(50).optional(),
  })
  .default({});

export const EnvaseDto = z.object({
  lote: z.string().trim().min(1).max(40),
  caducidad: IsoDate.nullable(),
  unidades: z.number().int().positive().max(1000).default(1),
  gtin: z
    .string()
    .regex(/^\d{8,14}$/)
    .nullable()
    .default(null),
  cnEscaneado: z
    .string()
    .regex(/^\d{6}$/)
    .nullable()
    .default(null),
  serie: z.string().max(40).nullable().default(null),
  metodoCaptura: MetodoCaptura,
  /** Solo con `fraccion`: producto de fracción entregado; null = tomada de una caja, en unidades de dosificación. */
  varianteFraccion: z.number().int().positive().nullable().default(null),
});

const texto = z.string().trim().max(300).nullable().default(null);
export const PropietarioDto = z.object({
  nombre: texto,
  movil: texto,
  direccion: texto,
  dni: texto,
  tipoDocumento: TipoDocumento.nullable().default(null),
});

export const DispensacionConRecetaDto = z.object({
  conReceta: z.literal(true),
  recetaId: z.uuid(),
  lineaOrden: z.number().int().positive(),
  cn: z.string().regex(/^\d{6}$/),
  envases: z.array(EnvaseDto).min(1).max(50),
  motivoLoteDistinto: z.string().max(500).nullable().default(null),
  forzado: SolicitudForzadoDto.nullable().default(null),
  sustitucionId: z.uuid().nullable().default(null),
  confirmaCambioFormato: z.boolean().default(false),
  notaEntregadaTutor: z.boolean().default(false),
  confirmaDosisNoAjustable: z.boolean().default(false),
  /** Entrega en fracción (specs/031): cada envase es una parte, un lote de un formato. */
  fraccion: z
    .object({
      motivo: MotivoFraccion,
      acuerdoPropietario: z.literal(true),
      /** La persona ha comprobado que no supera lo recetado, cuando las unidades no se pueden comparar. */
      confirmaNoSupera: z.boolean().default(false),
    })
    .nullable()
    .default(null),
  /** El cliente no quiere el resto: la línea queda entregada aunque no se cubra lo recetado (specs/033). */
  cerrarResto: z.boolean().default(false),
  /** Psicótropos: documento de quien retira el medicamento (identidad comprobada por el empleado). */
  dniRetira: z.string().trim().max(30).nullable().default(null),
  /** Sin indicar: DNI o NIE. */
  tipoDocumentoRetira: TipoDocumento.nullable().default(null),
  propietario: PropietarioDto.nullable().default(null),
  pendientes: z
    .object({
      lineas: z.array(z.number().int().positive()),
      contactoTutor: z.string().max(200).nullable().default(null),
    })
    .nullable()
    .default(null),
  modo: z.enum(['en_vivo', 'retrospectivo']).default('en_vivo'),
  fechaOriginal: IsoDate.nullable().optional(),
});

export const DispensacionSinRecetaDto = z.object({
  conReceta: z.literal(false),
  canal: Canal,
  cn: z.string().regex(/^\d{6}$/),
  envases: z.array(EnvaseDto).min(1).max(50),
  motivoLoteDistinto: z.string().max(500).nullable().default(null),
  forzado: SolicitudForzadoDto.nullable().default(null),
  /** Nulo: las especies de destino autorizadas del medicamento. */
  especieId: z.number().int().nullable().default(null),
  propietario: PropietarioDto.nullable().default(null),
  referenciaPedido: z.string().max(100).nullable().default(null),
  modo: z.enum(['en_vivo', 'retrospectivo']).default('en_vivo'),
  fechaOriginal: IsoDate.nullable().optional(),
});

export const DispensacionDto = z.discriminatedUnion('conReceta', [
  DispensacionConRecetaDto,
  DispensacionSinRecetaDto,
]);

export const AnularDto = z.object({ motivo: z.string().min(10).max(1000) });

export const SustitucionCrearDto = z.object({
  recetaId: z.uuid(),
  lineaOrden: z.number().int().positive(),
  cn: z.string().regex(/^\d{6}$/),
});
export const SustitucionAccionParams = z.object({
  id: z.uuid(),
  accion: z.enum([
    'consentimiento',
    'aviso-veterinario',
    'autorizacion-garante',
    'anotacion',
    'firma-garante',
    'rechazar',
  ]),
});
export const SustitucionAccionDto = z
  .object({
    consiente: z.boolean().optional(),
    medio: z.string().max(100).optional(),
    resultado: z.string().max(500).optional(),
    urgencia: z.boolean().optional(),
    justificacion: z.string().max(1000).optional(),
    confirmaIndicacionProbable: z.boolean().optional(),
    /** Nombre del farmacéutico garante (autorización previa o firma obtenidas fuera de la app). */
    garante: z.string().max(200).optional(),
    motivo: z.string().max(1000).optional(),
  })
  .default({});

/** El distribuidor se escribe en texto libre (si no existe se da de alta); `distribuidorId` se mantiene por compatibilidad. */
export const RecepcionDto = z
  .object({
    distribuidorId: z.uuid().optional(),
    distribuidor: z.string().trim().min(2).max(120).optional(),
    albaran: z.string().max(60).nullable().default(null),
    fechaCompra: IsoDate.nullable().default(null),
    /** Fecha en que llega la mercancía; por defecto, hoy. */
    fechaRecepcion: IsoDate.nullable().default(null),
    /** Albarán leído antes (POST /api/recepciones/albaranes). */
    documentoId: z.uuid().nullable().optional(),
    /** Confirma que es otro albarán aunque el número coincida con uno ya registrado del mismo distribuidor. */
    confirmarDuplicado: z.boolean().optional(),
  })
  .refine((b) => b.distribuidorId || b.distribuidor, {
    message: 'Indica el distribuidor',
    path: ['distribuidor'],
  });

/** Importe con coma o punto decimal ("12,50" o "12.50"), hasta 4 decimales; se guarda con punto. */
const Importe = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().replace(',', '.') : v),
  z.string().regex(/^\d+(\.\d{1,4})?$/, 'escribe un importe como 12,50 (hasta 4 decimales)'),
);
export const LineaEntradaDto = z.object({
  tipo: z.enum(['medicamento', 'producto']).default('medicamento'),
  cn: z
    .string()
    .regex(/^\d{6,7}$/)
    .nullable()
    .default(null),
  nombre: z.string().max(300).nullable().default(null),
  lote: z.string().max(40).nullable().default(null),
  caducidad: IsoDate.nullable().default(null),
  unidades: z.number().int().positive().max(10000).default(1),
  serie: z.string().max(40).nullable().default(null),
  gtin: z
    .string()
    .regex(/^\d{8,14}$/)
    .nullable()
    .default(null),
  cnEscaneado: z
    .string()
    .regex(/^\d{6,7}$/)
    .nullable()
    .default(null),
  precioNetoCompra: Importe.nullable().default(null),
  /** IVA en %; nulo: lo elige la app. `ivaOrigen: documento` solo si viene de la lectura del albarán (specs/019). */
  ivaPct: z.number().min(0).max(100).nullable().default(null),
  ivaOrigen: z.enum(['documento', 'manual']).optional(),
  /** Precio del documento antes del descuento y descuento en %; el neto se calcula con ellos. */
  precioBruto: Importe.nullable().default(null),
  descuentoPct: z.number().min(0).max(100).nullable().default(null),
  actualizarStock: z.boolean().default(true),
  actualizarPrecio: z.boolean().default(true),
});

/** Cabecera de una recepción abierta (lo no indicado no cambia). */
export const EditarRecepcionDto = z.object({
  distribuidor: z.string().trim().min(2).max(120).optional(),
  albaran: z.string().max(60).nullable().optional(),
  fechaCompra: IsoDate.optional(),
  fechaRecepcion: IsoDate.nullable().optional(),
  regimen: z.enum(['recargo_equivalencia', 'nacional']).optional(),
  confirmarDuplicado: z.boolean().optional(),
});

export const ESTADOS_RECEPCION = [
  'ABIERTA',
  'FINALIZADA',
  'SINCRONIZADA',
  'ERROR_SINCRONIZACION',
  'DESCARTADA',
] as const;

/** Día de calendario real (`IsoDate` solo comprueba el formato: 2026-13-01 no vale aquí). */
const DiaQuery = IsoDate.refine((d) => {
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(d);
}, 'Fecha no válida');

const RANGOS_RECEPCION = [
  ['recibidaDesde', 'recibidaHasta'],
  ['compraDesde', 'compraHasta'],
  ['registradaDesde', 'registradaHasta'],
] as const;

/** Lista filtrable de recepciones (specs/014). */
export const ListarRecepcionesQuery = z
  .object({
    numero: z.string().trim().min(1).max(60).optional(),
    distribuidorId: z.uuid().optional(),
    estado: z
      .string()
      .transform((s) => s.split(','))
      .pipe(z.array(z.enum(ESTADOS_RECEPCION)).min(1))
      .optional(),
    recibidaDesde: DiaQuery.optional(),
    recibidaHasta: DiaQuery.optional(),
    compraDesde: DiaQuery.optional(),
    compraHasta: DiaQuery.optional(),
    registradaDesde: DiaQuery.optional(),
    registradaHasta: DiaQuery.optional(),
    orden: z
      .enum(['albaran', 'proveedor', 'recibida', 'compra', 'registrada', 'estado'])
      .default('registrada'),
    dir: z.enum(['asc', 'desc']).default('desc'),
    pagina: z.coerce.number().int().min(1).default(1),
    porPagina: z.coerce.number().int().min(1).max(100).default(25),
  })
  .superRefine((q, ctx) => {
    for (const [desde, hasta] of RANGOS_RECEPCION) {
      const d = q[desde];
      const h = q[hasta];
      if (d && h && d > h) {
        ctx.addIssue({
          code: 'custom',
          path: [hasta],
          message: 'La fecha «hasta» no puede ser anterior a «desde»',
        });
      }
    }
  });
export type ListarRecepcionesQuery = z.infer<typeof ListarRecepcionesQuery>;

export const ListaRecepcionesDto = z.object({
  filas: z.array(
    z.object({
      id: z.uuid(),
      albaran: z.string().nullable(),
      proveedor: z.string(),
      fechaRecepcion: z.string().nullable(),
      fechaCompra: z.string(),
      registradaAt: z.string(),
      estado: z.enum(ESTADOS_RECEPCION),
    }),
  ),
  total: z.number().int(),
  pagina: z.number().int(),
  porPagina: z.number().int(),
  proveedores: z.array(z.object({ id: z.uuid(), nombre: z.string() })),
});
export type ListaRecepcionesDto = z.infer<typeof ListaRecepcionesDto>;

/** Corrección de la cabecera de una recepción finalizada: con motivo; el régimen y las líneas no cambian. */
export const CorregirRecepcionDto = z.object({
  distribuidor: z.string().trim().min(2).max(120).optional(),
  albaran: z.string().max(60).nullable().optional(),
  fechaCompra: IsoDate.optional(),
  fechaRecepcion: IsoDate.nullable().optional(),
  motivo: z.string().max(500),
  confirmarDuplicado: z.boolean().optional(),
});

/** Modificación de una línea de una recepción abierta (lo no indicado no cambia). */
export const EditarLineaEntradaDto = z.object({
  cn: z
    .string()
    .regex(/^\d{6,7}$/, 'el código nacional tiene 6 o 7 cifras')
    .nullable()
    .optional(),
  nombre: z.string().max(300).nullable().optional(),
  /** Código de barras de un «otro producto»: si cambia, se vuelve a buscar en Siweb360. */
  gtin: z
    .string()
    .regex(/^\d{8,14}$/, 'el código de barras tiene entre 8 y 14 cifras')
    .nullable()
    .optional(),
  lote: z.string().max(40).nullable().optional(),
  caducidad: IsoDate.nullable().optional(),
  unidades: z.number().int().positive().max(10000).optional(),
  precioNetoCompra: Importe.nullable().optional(),
  /** IVA en %; nulo: lo elige la app. `ivaOrigen: documento` solo si viene de la lectura del albarán (specs/019). */
  ivaPct: z.number().min(0).max(100).nullable().optional(),
  ivaOrigen: z.enum(['documento', 'manual']).optional(),
  precioBruto: Importe.nullable().optional(),
  descuentoPct: z.number().min(0).max(100).nullable().optional(),
  actualizarStock: z.boolean().optional(),
  actualizarPrecio: z.boolean().optional(),
  siwebVariantId: z.number().int().positive().nullable().optional(),
});

/** SKU de Siweb360 elegido para una línea de «otro producto» (specs/019). */
export const LineaSkuDto = z.object({ sku: z.string().trim().min(1).max(64) });

export const RegistrosQuery = z.object({
  desde: IsoDate,
  hasta: IsoDate,
  plantilla: PlantillaSalidas.default('A'),
  formato: z.enum(['xlsx', 'csv', 'json']).default('json'),
  incluirPropietario: z.enum(['0', '1']).default('0'),
  internas: z.enum(['final', 'hoja', 'ninguna']).default('final'),
  /** `manual`: solo salidas de recetas de alta manual (specs/011). */
  origen: z.enum(['manual']).optional(),
});

export const BuscarQuery = z.object({
  q: z.string().min(1).max(100),
  especie: z.coerce.number().int().optional(),
  forma: z.coerce.number().int().optional(),
});

export const FefoQuery = z.object({
  unidades: z.coerce.number().int().positive().default(1),
  duracionDias: z.coerce.number().int().positive().optional(),
});
export const ScanDto = z.object({ raw: z.string().min(1).max(500) });
export const ResolverDiscrepanciaDto = z.object({ nota: z.string().trim().min(10).max(1000) });
export const PedidoDto = z.object({
  cn: z.string().regex(/^\d{6}$/),
  nregistro: z.string().nullable().default(null),
  unidades: z.number().int().positive().default(1),
  motivo: z.string().max(300).default('Añadido desde la decisión PEDIR'),
  recetaLineaId: z.uuid().nullable().default(null),
  contactoTutor: z.string().max(200).nullable().default(null),
});
