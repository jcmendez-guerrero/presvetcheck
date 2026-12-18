import { z } from 'zod';
import { AnularRetiradaBody, CrearRetiradaBody, ListaRetiradasQuery } from '@mmx/shared';
import type { AppDeps } from '../deps';
import { ROLES, requiereRol } from '../plugins/auth';
import { IdParam } from '../schemas';
import { RetiradasService } from '../servicios/retiradas';
import { ctx, type App } from './comun';

/** Retiradas de medicamentos con albarán (specs/018). */
export async function rutasRetiradas(app: App, d: AppDeps) {
  const svc = new RetiradasService(d);
  const crear = requiereRol(...ROLES.operativa, 'admin');
  const lectura = requiereRol(...ROLES.lecturaRegistros);

  app.get(
    '/api/retiradas/lotes',
    {
      preHandler: crear,
      schema: {
        tags: ['retiradas'],
        summary: 'Nombre CIMAVet, lotes del registro de entradas y stock de Siweb360 de un código nacional',
        querystring: z.object({ cn: z.string().regex(/^\d{6,7}$/) }),
      },
    },
    async (req) => svc.lotes(req.query.cn),
  );

  app.get(
    '/api/retiradas/proveedores',
    {
      preHandler: crear,
      schema: { tags: ['retiradas'], summary: 'Proveedores de la app para elegir en una línea de retirada' },
    },
    async () => svc.proveedores(),
  );

  app.post(
    '/api/retiradas',
    {
      preHandler: crear,
      schema: {
        tags: ['retiradas'],
        summary: 'Confirma una retirada: numera el albarán y encola la salida de las líneas marcadas',
        body: CrearRetiradaBody,
      },
    },
    async (req, reply) => reply.code(201).send(await svc.confirmar(req.body, ctx(req))),
  );

  app.get(
    '/api/retiradas',
    {
      preHandler: lectura,
      schema: {
        tags: ['retiradas'],
        summary: 'Lista de retiradas con filtros',
        querystring: ListaRetiradasQuery,
      },
    },
    async (req) => svc.listar(req.query),
  );

  app.get(
    '/api/retiradas/:id',
    {
      preHandler: lectura,
      schema: { tags: ['retiradas'], summary: 'Albarán de una retirada', params: IdParam },
    },
    async (req) => svc.detalle(req.params.id),
  );

  app.post(
    '/api/retiradas/:id/anular',
    {
      preHandler: crear,
      schema: {
        tags: ['retiradas'],
        summary: 'Anula una retirada entera con motivo (no escribe stock)',
        params: IdParam,
        body: AnularRetiradaBody,
      },
    },
    async (req) => svc.anular(req.params.id, req.body.motivo, ctx(req)),
  );
}
