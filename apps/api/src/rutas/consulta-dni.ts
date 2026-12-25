import type { FastifyRequest } from 'fastify';
import {
  PeriodoConsultasDni,
  PeticionConsultaDni,
  PeticionExportacionDni,
  PeticionVistaPreviaDni,
  RespuestaConsultaDni,
  RespuestaConsultasDni,
  RespuestaMotivosDni,
  RespuestaVistaPreviaDni,
} from '@mmx/shared';
import type { AppDeps } from '../deps';
import { ROLES, requiereRol } from '../plugins/auth';
import { ConsultaDniService } from '../servicios/consulta-dni';
import { ctx, enviarFichero, type App } from './comun';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** DNI completo por obligación legal (specs/023). En los POST decide `permiso`, que apunta los denegados; `requiereRol` declara el rol en el contrato. */
export async function rutasConsultaDni(app: App, d: AppDeps) {
  const svc = new ConsultaDniService(d);
  // Antes de validar el cuerpo: un intento sin permiso se apunta aunque el formulario esté mal.
  const permiso = (entidad: 'salida' | 'registro_salidas') => async (req: FastifyRequest) => {
    const id = PeticionConsultaDni.shape.salidaId.safeParse(
      (req.body as { salidaId?: unknown } | null)?.salidaId,
    );
    await svc.exigirPermiso(ctx(req), entidad, entidad === 'salida' && id.success ? id.data : null, req.log);
  };

  app.get(
    '/api/registros/dni/motivos',
    {
      preHandler: requiereRol(...ROLES.admin),
      schema: {
        tags: ['registros'],
        summary: 'Motivos legales para ver un DNI completo',
        response: { 200: RespuestaMotivosDni },
      },
    },
    async () => svc.motivos(),
  );

  app.post(
    '/api/registros/dni/consulta',
    {
      preValidation: permiso('salida'),
      preHandler: requiereRol(...ROLES.admin),
      schema: {
        tags: ['registros'],
        summary: 'DNI completo de una salida (administración con MFA, justificado y auditado)',
        body: PeticionConsultaDni,
        response: { 200: RespuestaConsultaDni },
        'x-errores': ['DNI_NO_CONSTA', 'DNI_ILEGIBLE'],
      },
    },
    async (req, reply) => {
      const dni = await svc.consultar(req.body, ctx(req));
      return reply.header('Cache-Control', 'no-store').send(dni);
    },
  );

  app.post(
    '/api/registros/dni/exportacion/vista-previa',
    {
      preValidation: permiso('registro_salidas'),
      preHandler: requiereRol(...ROLES.admin),
      schema: {
        tags: ['registros'],
        summary: 'Cuántas salidas y DNI llevaría la exportación (sin datos personales)',
        body: PeticionVistaPreviaDni,
        response: { 200: RespuestaVistaPreviaDni },
        'x-errores': ['DNI_ILEGIBLE'],
      },
    },
    async (req) => {
      return svc.vistaPrevia(req.body);
    },
  );

  app.post(
    '/api/registros/dni/exportacion',
    {
      preValidation: permiso('registro_salidas'),
      preHandler: requiereRol(...ROLES.admin),
      schema: {
        tags: ['registros'],
        summary: 'Exporta salidas con el DNI completo (administración con MFA, justificado y auditado)',
        body: PeticionExportacionDni,
        'x-ficheros': ['text/csv', XLSX],
        'x-errores': ['DNI_NO_CONSTA', 'DNI_ILEGIBLE'],
      },
    },
    async (req, reply) => {
      const { formato, desde, hasta } = req.body;
      const fichero = await svc.exportar(req.body, ctx(req));
      req.datosTitular = true;
      return enviarFichero(
        reply,
        `salidas-dni-completo-${desde}_${hasta}.${formato}`,
        formato === 'csv' ? 'text/csv; charset=utf-8' : XLSX,
        fichero,
      );
    },
  );

  app.get(
    '/api/registros/dni/consultas',
    {
      preHandler: requiereRol('admin', 'veterinaria_responsable'),
      schema: {
        tags: ['registros'],
        summary: 'Quién ha visto o exportado DNI completos, cuándo y por qué',
        querystring: PeriodoConsultasDni,
        response: { 200: RespuestaConsultasDni },
      },
    },
    async (req) => ({ consultas: await svc.listar(req.query.desde, req.query.hasta) }),
  );
}
