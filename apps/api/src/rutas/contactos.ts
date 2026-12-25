import { z } from 'zod';
import {
  BuscarContactosBody,
  BuscarContactosRespuesta,
  CompletarContactoBody,
  ConciliacionContactos,
  ConocidoBody,
  ConocidoRespuesta,
  ContactoEncontrado,
  EntidadContacto,
  PendientesContactos,
  ResolverContactoBody,
  ResolverDiferenciaBody,
  UuidPublico,
} from '@mmx/shared';
import type { AppDeps } from '../deps';
import { ROLES, requiereRol } from '../plugins/auth';
import { IdParam } from '../schemas';
import { ContactosApp } from '../servicios/contactos';
import { ctx, type App } from './comun';

/** Veterinarios y clínicas como proveedores de Siweb360 (specs/027). */
export async function rutasContactos(app: App, d: AppDeps) {
  const svc = new ContactosApp(d);
  const operativa = requiereRol(...ROLES.operativa);
  const lectura = requiereRol(...ROLES.operativa, 'admin');
  const gestion = requiereRol('veterinaria_responsable', 'admin');
  const admin = requiereRol(...ROLES.admin);
  const Ficha = z.object({ entidad: EntidadContacto, id: z.uuid() });
  const Ok = z.object({ ok: z.boolean() });
  const tags = ['contactos'];

  // Las dos búsquedas son POST aunque solo lean: la URL queda en el registro de peticiones (FR-020).
  app.post(
    '/api/veterinarios/conocido',
    {
      preHandler: operativa,
      schema: {
        tags,
        summary: 'Ficha y clínicas vigentes de un veterinario por su número de colegiado',
        body: ConocidoBody,
        response: { 200: ConocidoRespuesta },
      },
    },
    async (req) => ({ veterinario: await svc.conocido(req.body.numColegiado, req.body.colegio) }),
  );

  app.post(
    '/api/contactos/buscar',
    {
      preHandler: operativa,
      schema: {
        tags,
        summary: 'Busca por nombre en la app y en Siweb360',
        body: BuscarContactosBody,
        response: { 200: BuscarContactosRespuesta },
      },
    },
    async (req) => svc.buscar(req.body.texto, req.body.tipo),
  );

  app.get(
    '/api/contactos/:id/datos',
    {
      preHandler: operativa,
      schema: {
        tags,
        summary: 'Datos de un contacto de Siweb360 para rellenar la receta',
        params: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: ContactoEncontrado },
      },
    },
    async (req) => svc.datos(req.params.id),
  );

  app.get(
    '/api/contactos/pendientes',
    {
      preHandler: lectura,
      schema: {
        tags,
        summary: 'Veterinarios y clínicas por revisar, y diferencias abiertas',
        response: { 200: PendientesContactos },
      },
    },
    async () => svc.pendientes(),
  );

  app.get(
    '/api/contactos/:entidad/:id/candidatos',
    {
      preHandler: gestion,
      schema: {
        tags,
        summary: 'Contactos de Siweb360 que pueden corresponder',
        params: Ficha,
        response: { 200: z.object({ candidatos: z.array(ContactoEncontrado) }) },
      },
    },
    async (req) => svc.candidatos(req.params.entidad, req.params.id),
  );

  app.post(
    '/api/contactos/:entidad/:id/resolver',
    {
      preHandler: gestion,
      schema: {
        tags,
        summary: 'Relaciona, crea o reintenta un contacto por revisar',
        params: Ficha,
        body: ResolverContactoBody,
        response: { 200: Ok },
      },
    },
    async (req) => svc.resolverContacto(req.params.entidad, req.params.id, req.body, ctx(req)),
  );

  app.put(
    '/api/contactos/:entidad/:id',
    {
      preHandler: gestion,
      schema: {
        tags,
        summary: 'Completa los datos que faltan',
        params: Ficha,
        body: CompletarContactoBody,
        response: { 200: Ok },
      },
    },
    async (req) => svc.completar(req.params.entidad, req.params.id, req.body, ctx(req)),
  );

  app.post(
    '/api/contactos/diferencias/:id/resolver',
    {
      preHandler: gestion,
      schema: {
        tags,
        summary: 'Resuelve una diferencia',
        params: IdParam,
        body: ResolverDiferenciaBody,
        response: { 200: Ok },
      },
    },
    async (req) => svc.resolverDiferencia(req.params.id, req.body.decision, ctx(req)),
  );

  app.post(
    '/api/contactos/conciliar',
    {
      preHandler: admin,
      schema: {
        tags,
        summary: 'Compara ahora los contactos con Siweb360 (en segundo plano)',
        response: { 202: z.object({ id: UuidPublico }) },
      },
    },
    async (req, reply) => reply.code(202).send(await svc.conciliar(ctx(req))),
  );

  app.get(
    '/api/contactos/conciliaciones',
    {
      preHandler: gestion,
      schema: {
        tags,
        summary: 'Últimas conciliaciones de contactos',
        response: { 200: z.object({ conciliaciones: z.array(ConciliacionContactos) }) },
      },
    },
    async () => ({ conciliaciones: await svc.conciliaciones() }),
  );
}
