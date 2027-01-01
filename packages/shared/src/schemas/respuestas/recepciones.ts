import { z } from 'zod';
import { FechaHora } from '../../privacidad';
import { ESTADOS_RECEPCION_POR_TEXTO } from '../../recepciones';
import { Autor, FechaPublica, IdPublico, IncidenciaDto, TextoLibre, TextoPublico } from './comun';

/** Respuestas de `/api/recepciones*` (specs/028). */

const EstadoRecepcion = z.enum(ESTADOS_RECEPCION_POR_TEXTO);

export const RecepcionCabecera = z.object({
  id: IdPublico,
  distribuidorId: IdPublico,
  albaran: TextoPublico.nullable(),
  fechaCompra: FechaPublica,
  fechaRecepcion: FechaPublica.nullable(),
  regimen: z.enum(['recargo_equivalencia', 'nacional']),
  estado: EstadoRecepcion,
  descartadaAt: FechaHora.nullable(),
  descartadaPor: Autor.nullable(),
  motivoDescarte: TextoLibre.nullable(),
  empleado: Autor,
  finalizadaAt: FechaHora.nullable(),
  syncEstado: TextoPublico.nullable(),
  costeProveedor: z.boolean(),
  productosSiweb: z.boolean(),
  createdAt: FechaHora,
  updatedAt: FechaHora,
});

/** Los importes son texto con punto decimal, para no perder céntimos. */
export const RecepcionLineaDto = z.object({
  id: IdPublico,
  recepcionId: IdPublico,
  numero: z.number(),
  tipo: z.enum(['medicamento', 'producto']),
  cn: TextoPublico.nullable(),
  nregistro: TextoPublico.nullable(),
  nombreFarmaco: TextoPublico,
  principioActivoTxt: TextoPublico.nullable(),
  formaTxt: TextoPublico.nullable(),
  lote: TextoPublico.nullable(),
  caducidad: FechaPublica.nullable(),
  unidades: z.number(),
  seriales: z.array(TextoPublico).nullable(),
  gtin: TextoPublico.nullable(),
  precioBruto: TextoPublico.nullable(),
  descuentoPct: TextoPublico.nullable(),
  precioNetoCompra: TextoPublico.nullable(),
  ivaPct: TextoPublico.nullable(),
  ivaOrigen: TextoPublico.nullable(),
  ivaRevisar: z.boolean(),
  rePct: TextoPublico.nullable(),
  precioCoste: TextoPublico.nullable(),
  origenDatos: TextoPublico,
  siwebVariantId: z.number().nullable(),
  siwebSku: TextoPublico.nullable(),
  actualizarStock: z.boolean(),
  actualizarPrecio: z.boolean(),
  estado: TextoPublico,
  empleado: Autor,
  createdAt: FechaHora,
  updatedAt: FechaHora,
});

/** Se guarda como JSON: a las lecturas antiguas les faltan los campos que se añadieron después. */
export const LecturaAlbaranDto = z.object({
  proveedor: TextoPublico.nullable(),
  numero: TextoPublico.nullable(),
  fecha: FechaPublica.nullable(),
  totales: z
    .object({
      base: TextoPublico.nullable(),
      impuestos: TextoPublico.nullable(),
      total: TextoPublico.nullable(),
    })
    .nullish(),
  modelo: TextoPublico.nullish(),
  simulada: z.boolean().nullish(),
  lineas: z.array(
    z.object({
      descripcion: TextoLibre.nullable(),
      cantidad: z.number().nullable(),
      precioUnitario: TextoPublico.nullable(),
      descuentoPct: TextoPublico.nullish(),
      ivaPct: TextoPublico.nullish(),
      cn: TextoPublico.nullable(),
      lote: TextoPublico.nullable(),
      caducidad: FechaPublica.nullable(),
      candidato: z.object({ cn: TextoPublico, nombre: TextoPublico }).nullable(),
    }),
  ),
});
export type LecturaAlbaranDto = z.infer<typeof LecturaAlbaranDto>;

const CabeceraCorregida = z.object({
  distribuidor: TextoPublico.nullable().optional(),
  albaran: TextoPublico.nullable().optional(),
  fechaCompra: FechaPublica.nullable().optional(),
  fechaRecepcion: FechaPublica.nullable().optional(),
});

export const RecepcionDetalle = RecepcionCabecera.extend({
  distribuidor: TextoPublico.nullable(),
  totales: z.object({
    base: TextoPublico,
    iva: TextoPublico,
    recargo: TextoPublico,
    total: TextoPublico,
  }),
  costeProveedorPendiente: z.number(),
  costeProveedorSinConsulta: z.number(),
  correcciones: z.array(
    z.object({
      at: FechaHora,
      actor: Autor,
      motivo: TextoLibre.nullable(),
      antes: CabeceraCorregida,
      despues: CabeceraCorregida,
    }),
  ),
  lectura: LecturaAlbaranDto.nullable(),
  documento: z.object({ url: TextoPublico, pdf: z.boolean(), paginas: z.number() }).nullable(),
  fechaCorte: FechaPublica.nullable(),
  escrituraStock: TextoPublico,
  lineas: z.array(
    RecepcionLineaDto.extend({
      esperaSku: z.boolean(),
      /** Por qué se anuló la línea tras finalizar, y quién. */
      anulacion: z.object({ motivo: TextoLibre, empleado: Autor, at: FechaHora }).nullable(),
      faltan: z.array(TextoPublico),
      avisos: z.array(IncidenciaDto),
    }),
  ),
});

export const RecepcionesLista = z.object({
  filas: z.array(
    z.object({
      id: IdPublico,
      albaran: TextoPublico.nullable(),
      proveedor: TextoPublico,
      fechaRecepcion: FechaPublica.nullable(),
      fechaCompra: FechaPublica,
      registradaAt: FechaHora,
      estado: EstadoRecepcion,
    }),
  ),
  total: z.number(),
  pagina: z.number(),
  porPagina: z.number(),
  proveedores: z.array(z.object({ id: IdPublico, nombre: TextoPublico })),
});

export const ProveedoresRecepcion = z.object({
  proveedores: z.array(z.object({ nombre: TextoPublico, origen: z.enum(['app', 'siweb']) })),
  siwebDisponible: z.boolean(),
});

export const AlbaranLeido = z.object({
  documentoId: IdPublico,
  lectura: LecturaAlbaranDto,
  distribuidorSugerido: TextoPublico.nullable(),
  duplicados: z.array(
    z.object({
      id: IdPublico,
      albaran: TextoPublico.nullable(),
      fechaCompra: FechaPublica,
      estado: EstadoRecepcion,
    }),
  ),
  mismoFichero: z.object({ recepcionId: IdPublico }).nullable(),
});

const AvisoEan = z.object({
  code: z.enum(['EAN_VARIAS_VARIANTES', 'EAN_DE_OTRA_VARIANTE', 'SIWEB_NO_DISPONIBLE']),
  sku: TextoPublico.nullable().optional(),
});

export const LineaGuardada = z.object({
  linea: RecepcionLineaDto,
  duplicado: z.boolean().optional(),
  aviso: AvisoEan.optional(),
});

export const LineaVinculada = z.object({
  linea: RecepcionLineaDto,
  aviso: AvisoEan.nullable(),
  ivaEnConflicto: z.array(TextoPublico),
});

export const RecepcionFinalizada = z.object({
  encoladas: z.number(),
  pendientesAlta: z.number(),
  escrituraDesactivada: z.boolean(),
  pedidosRecibidos: z.number(),
  ivaEnConflicto: z.array(TextoPublico),
});
