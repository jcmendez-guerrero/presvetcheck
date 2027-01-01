import { z } from 'zod';
import { AsignacionEspecie, ConciliacionEspecies, EspecieOfrecidaDto } from '@mmx/shared';
import type { AppDeps } from '../deps';
import { ROLES, requiereRol } from '../plugins/auth';
import { EspeciesService } from '../servicios/especies';
import { ctx, type App } from './comun';

export async function rutasEspecies(app: App, d: AppDeps) {
  const especies = new EspeciesService(d);
  const tags = ['medicamentos'];

  app.get(
    '/api/especies',
    {
      preHandler: requiereRol(...ROLES.operativa, 'admin'),
      schema: {
        tags,
        summary: 'Especies de destino de CIMAVet que se pueden elegir (specs/037)',
        response: { 200: z.array(EspecieOfrecidaDto) },
      },
    },
    async () => (await d.cimavet.especies(d.rules.bundle)).ofrecidas,
  );

  app.get(
    '/api/especies/conciliacion',
    {
      preHandler: requiereRol(...ROLES.altaManual),
      schema: {
        tags,
        summary: 'Textos de especie de las salidas que CIMAVet no identifica (specs/037)',
        response: { 200: ConciliacionEspecies },
      },
    },
    async () => especies.conciliacion(),
  );

  app.post(
    '/api/especies/conciliacion',
    {
      preHandler: requiereRol(...ROLES.altaManual),
      schema: {
        tags,
        summary: 'Asigna una especie de CIMAVet a un texto, o retira la asignación (specs/037)',
        body: AsignacionEspecie,
        response: { 201: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req, reply) => {
      await especies.asignar(ctx(req), req.body);
      return reply.status(201).send({ ok: true });
    },
  );
}
