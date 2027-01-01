import { z } from 'zod';
import { FechaPublica, IdPublico, TextoPublico } from './comun';

/** Respuestas de la conciliación con los tickets del TPV (specs/028). */

export const SalidasConciliadas = z.array(
  z.object({ dispensacionId: IdPublico, estado: z.enum(['conciliada', 'discrepancia', 'pendiente']) }),
);

/** Sin conexión con el TPV (`configurado: false`) no hay recuento. */
export const RecuentoConciliacion = z.object({
  configurado: z.boolean(),
  conciliadas: z.number().optional(),
  loteSinVerificar: z.number().optional(),
  discrepancias: z.number().optional(),
  pendientes: z.number().optional(),
  fraccionadasSinConciliar: z.number().optional(),
});

export const ConciliacionReceta = z.object({ configurado: z.boolean(), salidas: SalidasConciliadas });

/** Del ticket de Siweb360 solo lo que hace falta para reconocerlo: ni sus observaciones ni los datos del cliente. */
export const TicketsEncontrados = z.object({
  tickets: z.array(
    z.object({
      id: z.number(),
      numero: TextoPublico.nullish(),
      fecha: FechaPublica.nullish(),
      hora: TextoPublico.nullish(),
      estado: TextoPublico.nullish(),
      total: z.number().nullish(),
      items: z
        .array(
          z.object({
            id: z.number().nullish(),
            nombre: TextoPublico.nullish(),
            cantidad: z.number().nullish(),
            subtotal: z.number().nullish(),
          }),
        )
        .nullish(),
    }),
  ),
});
export type TicketsEncontrados = z.input<typeof TicketsEncontrados>;

export const TicketAsociado = z.object({
  ok: z.literal(true),
  conciliacion: z.object({
    dispensacionId: IdPublico,
    ticket: TextoPublico,
    movimientoId: IdPublico,
    loteVerificado: z.boolean(),
    origen: z.literal('manual'),
  }),
});

export const TicketVinculado = z.object({
  ok: z.literal(true),
  ticketId: IdPublico,
  ticketNumero: TextoPublico,
  recetasVinculadas: z.array(IdPublico),
});

export const TicketDesvinculado = z.object({ ok: z.literal(true) });
