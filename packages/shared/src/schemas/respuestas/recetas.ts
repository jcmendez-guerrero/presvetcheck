import { z } from 'zod';
import { CodigoEquivalencia, CodigoIncidencia } from '../../codes';
import {
  Decision,
  EquivalenciaIndicacion,
  EstadoLinea,
  EstadoReceta,
  ModoSustitucion,
  TipoReceta,
} from '../../enums';
import { FechaHora } from '../../privacidad';
import { AvisoContacto } from '../contactos';
import { RecetaConfirmada } from '../receta';
import { Autor, FechaPublica, IdPublico, IncidenciaDto, TextoLibre, TextoPublico } from './comun';
import { RecuentoConciliacion, SalidasConciliadas } from './conciliacion';
import { FormatoFraccionDto, PropuestaLotesDto } from './medicamentos';

/** Respuestas de `rutas/recetas.ts` (specs/028). */

/** Cantidad exacta: `Decimal` recién calculada, texto si se leyó guardada. */
const Cantidad = z.unknown().transform(String).pipe(z.string()).meta({ personal: false });

const Concentracion = z.object({ valor: Cantidad, num: TextoPublico, den: TextoPublico });

const TipoAlternativa = z.enum(['MISMA_PRESENTACION', 'CAMBIO_FORMATO', 'CAMBIO_CONCENTRACION']);

const FormatoDto = z.object({
  valido: z.boolean(),
  tipo: TipoAlternativa,
  envasesPropuestos: z.number(),
  totalPrescrito: Cantidad.nullable(),
  totalPorEnvase: Cantidad.nullable(),
  motivos: z.array(CodigoEquivalencia),
  avisos: z.array(CodigoIncidencia),
  factorDosis: Cantidad.nullable(),
  unidadDosis: TextoPublico.nullable(),
  concentracionPrescrita: Concentracion.nullable(),
  concentracionCandidato: Concentracion.nullable(),
  otroLaboratorio: z.boolean(),
});

const Descartados = z.array(
  z.object({ cn: TextoPublico, nombre: TextoPublico, motivos: z.array(CodigoEquivalencia) }),
);

const otroMedicamento = {
  cn: TextoPublico,
  nombre: TextoPublico,
  labtitular: TextoPublico.nullable(),
  /** Problemas de suministro según CIMAVet (null = desconocido). */
  psum: z.boolean().nullish(),
};

/** El que elige la persona (`sustituir-manual`) solo lleva el medicamento, los envases y su motivo. */
export const SustitutoDto = z.object({
  ...otroMedicamento,
  nregistro: TextoPublico,
  modo: ModoSustitucion,
  equivalencia: z.object({
    equivalente: z.boolean().optional(),
    revisarManual: z.boolean().optional(),
    indicacion: EquivalenciaIndicacion.optional(),
    motivos: z.array(CodigoEquivalencia).optional(),
    requiereAprobacionPrevia: z.boolean().optional(),
    envases: z.number().optional(),
  }),
  origen: TextoPublico.optional(),
  formato: FormatoDto.nullish(),
  disponible: z.number().optional(),
  caducidadFefo: FechaPublica.nullish(),
  precioCoste: TextoPublico.nullish(),
  envases: z.number().optional(),
  nota: TextoPublico.nullish(),
  id: IdPublico.optional(),
  sustitucionId: IdPublico.optional(),
});

const Evidencias = z.object({
  forzable: z.boolean(),
  forzado: z.boolean(),
  codigosForzados: z.array(CodigoIncidencia),
  psicotropo: z.boolean(),
  cn: TextoPublico.nullable(),
  lotes: PropuestaLotesDto.optional(),
  /** Fracciones del medicamento prescrito (specs/031). */
  fraccion: z
    .object({
      autorizada: z.boolean().nullable(),
      texto: TextoPublico.nullable(),
      prescritas: z.number().nullable(),
      unidadesCaja: z.number().nullable(),
      formatos: z.array(FormatoFraccionDto.extend({ lotes: PropuestaLotesDto })),
      porClasificar: z.number(),
    })
    .optional(),
  alternativaFormato: z
    .object({
      cn: TextoPublico,
      nregistro: TextoPublico,
      nombre: TextoPublico,
      envases: z.number(),
      formato: FormatoDto,
      nota: TextoPublico.nullable(),
      lotes: PropuestaLotesDto,
    })
    .optional(),
  /** Tamaños del mismo medicamento que se pueden entregar, o el motivo por el que no (specs/033). */
  presentaciones: z
    .array(
      z.object({
        cn: TextoPublico,
        nombre: TextoPublico,
        contenido: TextoPublico.nullable(),
        tipo: TipoAlternativa,
        restantes: z.number(),
        disponible: z.number().nullable(),
        motivos: z.array(CodigoEquivalencia),
        avisos: z.array(CodigoIncidencia),
        nota: TextoPublico.nullable(),
        lotes: PropuestaLotesDto.nullable(),
        admiteFraccion: z.boolean(),
        porDefecto: z.boolean(),
      }),
    )
    .optional(),
  alternativasDescartadas: Descartados,
  sustitucionBloqueada: z.array(CodigoIncidencia),
  sustitutos: z.array(SustitutoDto),
  descartados: Descartados,
  revisarManual: Descartados,
  pedido: z.object({ ...otroMedicamento, equivalentes: z.array(z.object(otroMedicamento)) }).optional(),
  sustitutoElegido: z
    .object({
      cn: TextoPublico,
      nregistro: TextoPublico,
      nombre: TextoPublico,
      sustitucionId: IdPublico,
      motivo: TextoLibre,
    })
    .optional(),
});

/** Decisión del motor de reglas por línea, con sus motivos y la versión de las reglas (FR-022). */
export const EvaluacionRespuesta = z.object({
  recetaId: IdPublico,
  resumen: Decision.nullable(),
  validez: z.object({ efectiva: FechaPublica, caso: TextoPublico, maximoLegal: FechaPublica }).nullable(),
  incidenciasReceta: z.array(IncidenciaDto),
  lineas: z.array(
    z.object({
      orden: z.number(),
      lineaId: IdPublico.nullish(),
      /** Nulo si la línea aún no se ha guardado. Las evaluaciones anteriores a specs/024 no lo llevan. */
      estado: EstadoLinea.nullish(),
      /** Quién marcó que el propietario no la quiere (specs/032). Las evaluaciones anteriores no lo llevan. */
      noQuerida: z.object({ por: Autor, porNombre: Autor, at: FechaHora }).nullish(),
      resultado: z.object({
        decision: Decision,
        motivos: z.array(IncidenciaDto),
        evidencias: Evidencias,
        reglaVersion: TextoPublico,
      }),
      incidencias: z.array(IncidenciaDto),
      forzado: z.object({ codigos: z.array(CodigoIncidencia), motivo: TextoLibre }).nullable(),
      opcionesSoloPA: z
        .array(
          z.object({
            cn: TextoPublico,
            nregistro: TextoPublico,
            nombre: TextoPublico,
            labtitular: TextoPublico.nullable(),
            comerc: z.boolean(),
            enStock: z.boolean(),
          }),
        )
        .nullable(),
    }),
  ),
  reglaVersion: TextoPublico,
  evaluadaAt: FechaHora,
});

const ValorCorregido = z.union([z.string(), z.number(), z.boolean()]).meta({ personal: 'libre' }).nullish();

export const RecetaDetalle = z.object({
  id: IdPublico,
  estado: EstadoReceta,
  tipo: TipoReceta,
  origen: z.enum(['escaneo', 'manual']),
  motivoAlta: TextoLibre.nullable(),
  custodiaPapel: TextoLibre.nullable(),
  creadaPor: Autor,
  createdAt: FechaHora,
  primeraDispensacionAt: FechaHora.nullable(),
  registroCompletadoAt: FechaHora.nullable(),
  validezEfectiva: FechaPublica.nullable(),
  reglaVersion: TextoPublico.nullable(),
  imagenes: z.array(z.object({ pagina: z.number(), mime: TextoPublico, url: TextoPublico })),
  /** Texto reconocido en la imagen: lleva los datos del propietario. */
  extraccion: z
    .object({ ocrTexto: z.string().meta({ personal: 'titular' }).nullable(), modelo: TextoPublico })
    .nullable(),
  /** Especie y líneas detectadas al leer la imagen, antes de corregir nada (specs/037 y specs/032). */
  extraido: z
    .object({
      especie: z.object({ texto: TextoLibre.nullable() }),
      lineas: z.array(z.object({ orden: z.number() })),
    })
    .nullable(),
  dudosos: z.array(TextoPublico),
  confirmacion: RecetaConfirmada.nullable(),
  correcciones: z.array(
    z.object({
      campo: TextoPublico,
      extraido: ValorCorregido,
      corregido: ValorCorregido,
      por: Autor,
      porNombre: Autor,
      at: FechaHora,
    }),
  ),
  /** `null` también si se guardó con reglas antiguas cuyos códigos ya no existen: se evalúa otra vez. */
  evaluacion: EvaluacionRespuesta.nullable().catch(null),
  lineas: z.array(
    z.object({
      id: IdPublico,
      orden: z.number(),
      nregistro: TextoPublico.nullable(),
      cnPrescrito: TextoPublico.nullable(),
      cantidadEnvases: z.number().nullable(),
      decision: Decision.nullable(),
      estado: EstadoLinea,
      /** Si tiene alguna entrega vigente, aunque sea en parte (specs/032). */
      entregada: z.boolean(),
    }),
  ),
});

export const RecetaCreada = z.object({ id: IdPublico, aviso: TextoPublico.nullable().optional() });

export const PaginasAdjuntadas = z.object({ paginas: z.array(z.number()) });

export const ConfirmacionGuardada = z.object({
  correcciones: z.number(),
  /** Diferencias con la ficha del veterinario o de la clínica (specs/027). */
  avisos: z.array(AvisoContacto),
});

export const RegistroCompletado = z.object({
  cambios: z.number(),
  avisos: z.array(AvisoContacto),
  conciliacion: RecuentoConciliacion.extend({ salidas: SalidasConciliadas }),
});

export const ValidezRespuesta = z.object({
  validez: z
    .object({
      validaHasta: FechaPublica,
      caso: TextoPublico,
      plazoMaximo: TextoPublico,
      caducada: z.boolean(),
      fechaReferencia: FechaPublica,
    })
    .nullable(),
});

export const ComprobacionRespuesta = z.object({ incidencias: z.array(IncidenciaDto) });

export const NoQueridaRespuesta = z.object({
  estadoLinea: EstadoLinea,
  estadoReceta: EstadoReceta,
  pedidosCancelados: z.number(),
});

export const SustitucionManualRespuesta = z.object({ ok: z.literal(true), sustitucionId: IdPublico });
