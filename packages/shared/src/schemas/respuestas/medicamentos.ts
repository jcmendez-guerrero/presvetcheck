import { z } from 'zod';
import { CodigoEquivalencia } from '../../codes';
import { EquivalenciaIndicacion } from '../../enums';
import { FechaHora } from '../../privacidad';
import { FechaPublica, IncidenciaDto, TextoPublico } from './comun';

/** Respuestas de `rutas/medicamentos.ts` (specs/028): catálogo de CIMAVet, existencias y códigos leídos. */

const EstadoAutorizacion = z.enum(['autorizado', 'suspendido', 'revocado']);

export const PresentacionDto = z.object({
  cn: TextoPublico,
  nregistro: TextoPublico,
  nombre: TextoPublico,
  comerc: z.boolean(),
  estado: EstadoAutorizacion,
  contenido: TextoPublico.nullable(),
  unidadContenido: TextoPublico.nullable(),
  /** null = no consta en CIMAVet. */
  fraccionable: z.boolean().nullish(),
  fracciones: TextoPublico.nullable().optional(),
  fetchedAt: FechaHora,
});

export const BuscarMedicamentosRespuesta = z.array(
  z.object({
    cn: TextoPublico,
    nregistro: TextoPublico,
    nombre: TextoPublico,
    medicamento: TextoPublico,
    labtitular: TextoPublico.nullable(),
    comerc: z.boolean().nullable(),
    estado: TextoPublico,
    puntuacion: z.number(),
    autorizadoEspecie: z.boolean().nullable(),
  }),
);

export const ResumenPresentacionRespuesta = z.object({
  cn: TextoPublico,
  nregistro: TextoPublico,
  presentacion: TextoPublico,
  medicamento: TextoPublico,
  labtitular: TextoPublico.nullable(),
  comerc: z.boolean(),
  estado: EstadoAutorizacion,
  forma: TextoPublico.nullable(),
  principiosActivos: TextoPublico.nullable(),
  concentracion: TextoPublico.nullable(),
  antibiotico: z.boolean(),
  psum: z.boolean().nullable(),
  autorizadoEspecie: z.boolean().nullable(),
});

export const MedicamentoRespuesta = z.object({
  nregistro: TextoPublico,
  nombre: TextoPublico,
  labtitular: TextoPublico.nullable(),
  receta: z.boolean(),
  antibiotico: z.boolean(),
  estupefaciente: z.boolean(),
  psicotropo: z.boolean(),
  inmunologico: z.boolean(),
  biologico: z.boolean(),
  usoHumano: z.boolean(),
  formaId: z.number().nullable(),
  viaIds: z.array(z.number()),
  especieIds: z.array(z.number()),
  atc: z.array(TextoPublico),
  indicaciones: z.array(z.object({ especieId: z.number().nullable(), texto: TextoPublico })),
  tiemposEspera: z.array(
    z.object({
      especieId: z.number().nullable(),
      tejido: TextoPublico.nullable(),
      dias: z.number().nullable(),
      noAplica: z.boolean(),
    }),
  ),
  estado: EstadoAutorizacion,
  comerc: z.boolean(),
  psum: z.boolean().nullable(),
  notas: z.boolean(),
  composicion: z.object({
    pas: z.array(
      z.object({
        paId: z.number(),
        nombre: TextoPublico,
        cantidad: TextoPublico.nullable(),
        unidad: TextoPublico.nullable(),
      }),
    ),
    porCantidad: TextoPublico.nullable(),
    porUnidad: TextoPublico.nullable(),
  }),
  fetchedAt: FechaHora,
  source: TextoPublico,
  presentaciones: z.array(PresentacionDto),
  cacheDesde: FechaHora.nullable(),
  especies: z.array(TextoPublico),
});

export const EquivalenciaDto = z.object({
  equivalente: z.boolean(),
  revisarManual: z.boolean(),
  indicacion: EquivalenciaIndicacion,
  motivos: z.array(CodigoEquivalencia),
  requiereAprobacionPrevia: z.boolean(),
});

export const EquivalentesRespuesta = z.array(
  z.object({
    cn: TextoPublico,
    nombre: TextoPublico,
    labtitular: TextoPublico.nullable(),
    equivalencia: EquivalenciaDto,
    stock: z.number().nullable(),
  }),
);

export const EstadoStock = z.enum(['OK', 'NO_DISPONIBLE', 'SIN_MAPEO']);

export const LoteStockDto = z.object({
  lote: TextoPublico,
  caducidad: FechaPublica.nullable(),
  disponible: z.number(),
  creadoAt: TextoPublico.nullable(),
  variantId: z.number(),
  ubicacion: TextoPublico.nullable().optional(),
});

/** Propuesta de lotes: primero el que caduca antes (SPEC §4.5). */
export const PropuestaLotesDto = z.object({
  recomendado: LoteStockDto.nullable(),
  reparto: z.array(
    z.object({
      lote: TextoPublico,
      unidades: z.number(),
      caducidad: FechaPublica.nullable(),
      variantId: z.number(),
    }),
  ),
  alternativaQueCubre: LoteStockDto.nullable(),
  avisos: z.array(
    z.object({
      code: z.enum(['LOTE_CADUCA_ANTES_FIN_TRATAMIENTO', 'LOTE_SIN_CADUCIDAD', 'STOCK_INSUFICIENTE']),
      params: z.record(TextoPublico, z.union([TextoPublico, z.number()])),
    }),
  ),
  excluidos: z.array(z.object({ lote: TextoPublico, motivo: z.enum(['CADUCADO', 'SIN_DISPONIBLE']) })),
  disponibleTotal: z.number(),
  ordenados: z.array(LoteStockDto),
});

/** Producto de fracción del medicamento, con sus existencias (specs/031). */
export const FormatoFraccionDto = z.object({
  variantId: z.number(),
  sku: TextoPublico.nullable(),
  formato: TextoPublico,
  contenido: z.number().nullable(),
  disponible: z.number(),
});

export const FefoRespuesta = z.object({
  estado: EstadoStock,
  avisosStock: z.array(IncidenciaDto).optional(),
  propuesta: PropuestaLotesDto.nullable(),
  fracciones: z
    .object({
      estado: z.enum(['OK', 'NO_DISPONIBLE']),
      formatos: z.array(FormatoFraccionDto.extend({ primerLote: LoteStockDto.nullable() })),
    })
    .nullable(),
});

const escaneo = {
  cn: TextoPublico.nullable(),
  cnOrigen: z.enum(['heuristica_gtin', 'nhrn_712', 'aprendido']).nullable(),
  cnEnCimavet: z.boolean(),
  presentacion: PresentacionDto.nullable(),
  // Repite lo leído tal cual, y un QR cualquiera puede llevar datos de alguien.
  bytes: z.string().meta({ personal: 'libre' }),
};

export const ScanRespuesta = z.discriminatedUnion('ok', [
  z.object({
    ...escaneo,
    ok: z.literal(true),
    simbologia: z.enum(['datamatrix', 'gs1-128', 'qr', 'ean13', 'desconocida']),
    gtin: TextoPublico.nullable(),
    lote: TextoPublico.nullable(),
    caducidad: FechaPublica.nullable(),
    caducidadRaw: TextoPublico.nullable(),
    serie: TextoPublico.nullable(),
    ais: z.record(TextoPublico, TextoPublico),
    avisos: z.array(TextoPublico),
  }),
  z.object({
    ...escaneo,
    ok: z.literal(false),
    error: z.enum([
      'VACIO',
      'FORMATO_DESCONOCIDO',
      'AI_DESCONOCIDO',
      'LONGITUD',
      'GTIN_CONTROL',
      'FECHA_INVALIDA',
      'GS_AUSENTE',
      'QR_SIN_PRODUCTO',
    ]),
    detalle: TextoPublico,
  }),
]);

export const VentaComprobarRespuesta = z.object({
  presentacion: PresentacionDto,
  medicamento: z.object({
    nombre: TextoPublico,
    receta: z.boolean(),
    psicotropo: z.boolean(),
    especies: z.array(TextoPublico),
  }),
  incidencias: z.array(IncidenciaDto),
  permitido: z.boolean(),
  stock: EstadoStock,
  propuesta: PropuestaLotesDto.nullable(),
});
