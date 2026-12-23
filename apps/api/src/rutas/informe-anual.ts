import { z } from 'zod';
import { AnioInforme, Establecimiento, InformeAnual, PrepararInformeBody } from '@mmx/shared';
import type { AppDeps } from '../deps';
import { ROLES, requiereRol } from '../plugins/auth';
import { InformeAnualService } from '../servicios/informe-anual';
import { ctx, type App } from './comun';

/** Informe anual de existencias (specs/030): cifras de los registros, sin datos del titular ni de la receta. */
export async function rutasInformeAnual(app: App, d: AppDeps) {
  const svc = new InformeAnualService(d);
  const preHandler = requiereRol(...ROLES.informeAnual);
  const params = z.object({ anio: AnioInforme });
  const tags = ['informe-anual'];

  app.get(
    '/api/informe-anual/:anio',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Informe anual de un año, calculado con los registros; no guarda nada',
        params,
        response: { 200: InformeAnual },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return svc.leer(req.params.anio);
    },
  );
  app.patch(
    '/api/informe-anual/:anio',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Cambia las existencias iniciales, con motivo, o la explicación de las diferencias',
        params,
        body: PrepararInformeBody,
        response: { 200: InformeAnual },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return svc.preparar(req.params.anio, req.body, ctx(req));
    },
  );
  app.put(
    '/api/informe-anual/establecimiento',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Datos del establecimiento que imprime el informe',
        body: Establecimiento,
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      await svc.guardarEstablecimiento(req.body, ctx(req));
      return reply.code(204).header('Cache-Control', 'no-store').send(null);
    },
  );
}
