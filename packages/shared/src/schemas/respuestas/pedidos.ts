import { z } from 'zod';
import { FechaHora } from '../../privacidad';
import { Autor, IdPublico, TextoLibre, TextoPublico } from './comun';

/** Respuestas de `/api/pedidos*` (specs/028). Del contacto del tutor solo se dice si consta. */

const EstadoPedido = z.enum(['pendiente', 'recibido', 'entregado', 'cancelado']);

export const PedidosLista = z.array(
  z.object({
    id: IdPublico,
    cn: TextoPublico,
    nregistro: TextoPublico.nullable(),
    unidades: z.number(),
    motivo: TextoLibre,
    recetaLineaId: IdPublico.nullable(),
    estado: EstadoPedido,
    creadoPor: Autor,
    createdAt: FechaHora,
    updatedAt: FechaHora,
    tieneContacto: z.boolean(),
  }),
);

/** `creado`: solo si el pedido es de una línea de receta; falso si ya tenía uno abierto (specs/024). */
export const PedidoCreado = z.object({ id: IdPublico, creado: z.boolean().optional() });

export const PedidoEstado = z.object({ id: IdPublico, estado: EstadoPedido });
