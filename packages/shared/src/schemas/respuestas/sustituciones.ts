import { z } from 'zod';
import { EstadoSustitucion, ModoSustitucion } from '../../enums';
import { FechaHora } from '../../privacidad';
import { Autor, IdPublico, TextoLibre, TextoPublico } from './comun';
import { SustitutoDto } from './recetas';

/** Respuestas de `/api/sustituciones*` (specs/028). */

const registro = { fechaHora: FechaHora, empleado: Autor };
/** Nombre del farmacéutico garante. */
const garante = { ...registro, garante: Autor };

export const SustitucionRespuesta = z.object({
  id: IdPublico,
  recetaLineaId: IdPublico,
  cnPrescrito: TextoPublico.nullable(),
  cnPropuesto: TextoPublico,
  nregistroPropuesto: TextoPublico.nullable(),
  /** El sustituto propuesto por el motor, o el elegido a mano (`sobreescritura`) con su motivo. */
  equivalencia: SustitutoDto.partial({ equivalencia: true }).extend({
    sobreescritura: z.boolean().optional(),
    motivo: TextoLibre.optional(),
  }),
  consentimientoTutor: z
    .object({ ...registro, consiente: z.boolean(), medio: TextoLibre, motivo: TextoLibre.optional() })
    .nullable(),
  avisoVeterinario: z.object({ ...registro, medio: TextoLibre, resultado: TextoLibre.optional() }).nullable(),
  urgencia: z.object({ ...registro, justificacion: TextoLibre }).nullable(),
  autorizacion: z
    .object({
      previa: z.object({ ...garante, medio: TextoLibre, confirmaIndicacionProbable: z.boolean() }).nullish(),
      firma: z.object(garante).nullish(),
    })
    .nullable(),
  anotacion: z.object({ apartadaPor: Autor, at: FechaHora }).nullable(),
  rechazo: z.object({ actor: Autor, motivo: TextoLibre, fechaHora: FechaHora }).nullable(),
  historial: z.array(
    z.object({
      /** Texto y no la lista: las filas antiguas guardan estados que ya no existen, como `VALIDADA`. */
      estado: TextoPublico,
      accion: TextoPublico.optional(),
      por: Autor,
      at: FechaHora,
      dispensaciones: z.array(IdPublico).optional(),
    }),
  ),
  estado: EstadoSustitucion,
  modo: ModoSustitucion,
  procedimientoVersion: TextoPublico.nullable(),
  createdAt: FechaHora,
  updatedAt: FechaHora,
});

export type SustitucionRespuesta = z.input<typeof SustitucionRespuesta>;

export const SustitucionDetalle = SustitucionRespuesta.extend({
  puedeDispensar: z.boolean(),
  /** Envases del sustituto que aún caben sin superar lo recetado; nulo si no se puede calcular. */
  restantes: z.number().nullable(),
  prescrito: z.object({ cn: TextoPublico, nombre: TextoPublico }).nullable(),
  sustituto: z
    .object({ cn: TextoPublico, nombre: TextoPublico, laboratorio: TextoPublico.nullable() })
    .nullable(),
  plantillaAvisoVeterinario: TextoPublico,
  etiqueta: TextoPublico,
  recetaId: IdPublico.nullable(),
  lineaOrden: z.number().nullable(),
});
