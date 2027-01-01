import { z } from 'zod';
import { FechaHora } from '../privacidad';
import { Autor, TextoLibre, TextoPublico } from './respuestas/comun';

/** Especie de destino de CIMAVet que se puede elegir (specs/037). */
export const EspecieOfrecidaDto = z.object({
  id: z.number().int(),
  nombre: TextoPublico,
  habitual: z.boolean(),
  /** Productora de alimentos; null = no consta y hay que preguntarlo. */
  produccion: z.boolean().nullable(),
});
export type EspecieOfrecidaDto = z.infer<typeof EspecieOfrecidaDto>;

const EspecieRef = z.object({ id: z.number().int(), nombre: TextoPublico });

/** Textos de especie de las salidas que CIMAVet no identifica y lo que se les ha asignado (specs/037). */
export const ConciliacionEspecies = z.object({
  pendientes: z.array(z.object({ texto: TextoLibre, salidas: z.number().int() })),
  asignadas: z.array(
    z.object({
      texto: TextoLibre,
      especie: EspecieRef,
      salidas: z.number().int(),
      /** De la primera a la última; `especie` nula = se retiró la asignación. */
      historial: z.array(z.object({ especie: EspecieRef.nullable(), por: Autor, fecha: FechaHora })),
    }),
  ),
});
export type ConciliacionEspecies = z.infer<typeof ConciliacionEspecies>;

export const AsignacionEspecie = z.object({
  texto: z.string().trim().min(1).max(200),
  /** `null` retira la asignación. */
  especieId: z.number().int().positive().nullable(),
});
export type AsignacionEspecie = z.infer<typeof AsignacionEspecie>;
