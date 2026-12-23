import { z } from 'zod';
import { EquivalenciaIndicacion, EstadoReceta, EstadoSustitucion, ModoSustitucion } from '../../enums';
import { FechaHora } from '../../privacidad';
import { Autor, FechaPublica, IdPublico, TextoLibre, TextoPublico } from './comun';

/** Respuestas de `/api/pendientes` y `/api/discrepancias*` (specs/028). */

export const DiscrepanciaDto = z.object({
  id: IdPublico,
  tipo: TextoPublico,
  origen: TextoPublico,
  fecha: FechaHora,
  datos: z.object({
    tipo: TextoPublico.optional(),
    dispensacionId: IdPublico.nullish(),
    movimientoId: IdPublico.nullish(),
    cn: TextoPublico.nullish(),
    loteDispensacion: TextoPublico.nullish(),
    loteTicket: TextoPublico.nullish(),
    unidadesDispensacion: z.number().nullish(),
    unidadesTicket: z.number().nullish(),
    ticket: TextoPublico.nullish(),
  }),
  estado: z.enum(['abierta', 'resuelta']),
  resueltaPor: Autor.nullable(),
  resueltaAt: FechaHora.nullable(),
  notaResolucion: TextoLibre.nullable(),
  createdAt: FechaHora,
  updatedAt: FechaHora,
});

export type DiscrepanciaDto = z.input<typeof DiscrepanciaDto>;

export const PendientesRespuesta = z.object({
  registros: z.array(
    z.object({
      id: IdPublico,
      numero: TextoPublico.nullable(),
      fecha: FechaHora.nullable(),
      estado: EstadoReceta,
    }),
  ),
  sinConciliar: z.object({
    configurado: z.boolean(),
    salidas: z.array(
      z.object({
        id: IdPublico,
        cn: TextoPublico,
        nombre: TextoPublico,
        lote: TextoPublico,
        unidades: z.number(),
        fecha: FechaHora,
        recetaId: IdPublico.nullable(),
        fraccion: z.boolean(),
      }),
    ),
  }),
  sustituciones: z.array(
    z.object({
      id: IdPublico,
      estado: EstadoSustitucion,
      modo: ModoSustitucion,
      cnPrescrito: TextoPublico.nullable(),
      cnPropuesto: TextoPublico,
      indicacion: EquivalenciaIndicacion.nullable(),
      antiguedadDias: z.number(),
      alerta: z.boolean(),
    }),
  ),
  discrepancias: z.array(DiscrepanciaDto),
  /** Veterinarios y clínicas por revisar (specs/027): solo el número. */
  contactos: z.number(),
  retiradasSiweb: z.array(
    z.object({
      lineaId: IdPublico,
      retiradaId: IdPublico,
      numero: TextoPublico,
      fecha: FechaPublica,
      cn: TextoPublico,
      nombre: TextoPublico,
      lote: TextoPublico,
      unidades: z.number(),
      confirmadaAt: FechaHora,
      envioEnCola: IdPublico.nullable(),
      cerradaAMano: z.boolean(),
    }),
  ),
});
