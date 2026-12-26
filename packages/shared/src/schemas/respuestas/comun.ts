import { z } from 'zod';
import { CodigoIncidencia } from '../../codes';
import { Severidad } from '../../enums';

/** Texto que no es de nadie: nombre de un medicamento, lote, código, versión de reglas (specs/028, R8). */
export const TextoPublico = z.string().meta({ personal: false });

/** Identificador que no señala a una persona. */
export const IdPublico = z.string().meta({ personal: false });

/** Fecha AAAA-MM-DD. */
export const FechaPublica = z.string().meta({ personal: false });

/** Defecto o aviso del motor de reglas. */
export const IncidenciaDto = z.object({
  code: CodigoIncidencia,
  severidad: Severidad,
  ambito: z.enum(['receta', 'linea']),
  linea: z.number().optional(),
  campo: TextoPublico.optional(),
  params: z.record(TextoPublico, z.union([TextoPublico, z.number()])).optional(),
  porPsicotropo: z.boolean().optional(),
});

/** Quién lo hizo: identificador del personal. */
export const Autor = z.string().meta({ personal: 'profesional' });

/** Texto escrito por una persona o leído de un documento: podría nombrar a alguien. */
export const TextoLibre = z.string().meta({ personal: 'libre' });

export const SinContenido = z.null().describe('Hecho. No devuelve nada.');
