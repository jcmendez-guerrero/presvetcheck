import { z } from 'zod';
import {
  AnadirLineaInformeBody,
  AnioInforme,
  ConfirmarLineaInformeBody,
  DefinitivoInformeBody,
  Establecimiento,
  InformeAnual,
  LineaInforme,
  PrepararInformeBody,
  ReabrirInformeBody,
  SinContenido,
  VersionInformeAnual,
} from '@mmx/shared';
import type { AppDeps } from '../deps';
import { ROLES, requiereRol } from '../plugins/auth';
import { InformeAnualService } from '../servicios/informe-anual';
import { ctx, type App } from './comun';

/**
 * Informe anual de existencias (specs/030): cifras de los registros, confirmación por lote y versiones definitivas, sin
 * datos del titular ni de la receta.
 */
export async function rutasInformeAnual(app: App, d: AppDeps) {
  const svc = new InformeAnualService(d);
  const preHandler = requiereRol(...ROLES.informeAnual);
  const params = z.object({ anio: AnioInforme });
  const deLinea = z.object({ anio: AnioInforme, id: z.string().uuid() });
  const deVersion = z.object({ anio: AnioInforme, version: z.coerce.number().int().min(1).max(10_000) });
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
        response: { 204: SinContenido },
      },
    },
    async (req, reply) => {
      await svc.guardarEstablecimiento(req.body, ctx(req));
      return reply.code(204).header('Cache-Control', 'no-store').send(null);
    },
  );
  app.get(
    '/api/informe-anual/:anio/versiones/:version',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Copia guardada de una versión definitiva; no recalcula nada',
        params: deVersion,
        response: { 200: VersionInformeAnual },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return svc.version(req.params.anio, req.params.version);
    },
  );
  app.post(
    '/api/informe-anual/:anio/lista',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Trae las existencias de Siweb360 en segundo plano; solo lectura',
        params,
        response: { 202: z.object({ listaEstado: z.literal('leyendo') }) },
        'x-errores': ['INFORME_CONFIRMACION_TERMINADA'],
      },
    },
    async (req, reply) => {
      const { anio } = req.params;
      await svc.traerLista(anio, (e) =>
        // Drizzle añade los valores después de «params:»: no van a los registros.
        req.log.error(
          { anio, error: e.name, mensaje: e.message.split('\nparams:')[0] },
          'No se ha podido traer la lista del informe anual',
        ),
      );
      return reply
        .code(202)
        .header('Cache-Control', 'no-store')
        .send({ listaEstado: 'leyendo' as const });
    },
  );
  app.get(
    '/api/informe-anual/:anio/lineas',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Lotes de la confirmación de existencias',
        params,
        response: { 200: z.object({ lineas: z.array(LineaInforme) }) },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return { lineas: await svc.lineas(req.params.anio) };
    },
  );
  app.post(
    '/api/informe-anual/:anio/lineas',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Añade un lote que Siweb360 no tiene, con su motivo',
        params,
        body: AnadirLineaInformeBody,
        response: { 201: LineaInforme },
        'x-errores': ['INFORME_CONFIRMACION_TERMINADA', 'INFORME_JUSTIFICACION_OBLIGATORIA', 'CONFLICTO'],
      },
    },
    async (req, reply) => {
      const r = await svc.anadir(req.params.anio, req.body, ctx(req));
      return reply.code(201).header('Cache-Control', 'no-store').send(r);
    },
  );
  app.post(
    '/api/informe-anual/:anio/lineas/:id/confirmar',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Confirma las unidades de un lote, o que no es un medicamento',
        params: deLinea,
        body: ConfirmarLineaInformeBody,
        response: { 200: LineaInforme },
        'x-errores': ['INFORME_CONFIRMACION_TERMINADA', 'INFORME_JUSTIFICACION_OBLIGATORIA'],
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return svc.confirmar(req.params.anio, req.params.id, req.body, ctx(req));
    },
  );
  app.delete(
    '/api/informe-anual/:anio/lineas/:id',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Quita un lote añadido a mano',
        params: deLinea,
        response: { 204: SinContenido },
        'x-errores': ['INFORME_CONFIRMACION_TERMINADA', 'CONFLICTO'],
      },
    },
    async (req, reply) => {
      await svc.quitar(req.params.anio, req.params.id);
      return reply.code(204).header('Cache-Control', 'no-store').send(null);
    },
  );
  app.post(
    '/api/informe-anual/:anio/terminar',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Termina la confirmación de existencias',
        params,
        response: { 200: InformeAnual },
        'x-errores': [
          'INFORME_CONFIRMACION_TERMINADA',
          'INFORME_ANIO_SIN_TERMINAR',
          'INFORME_LISTA_SIN_ACTUALIZAR',
          'INFORME_LINEAS_SIN_CONFIRMAR',
        ],
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return svc.terminar(req.params.anio, ctx(req));
    },
  );
  app.post(
    '/api/informe-anual/:anio/reabrir',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Abre otra vez la confirmación, con motivo',
        params,
        body: ReabrirInformeBody,
        response: { 200: InformeAnual },
        'x-errores': ['CONFLICTO'],
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return svc.reabrir(req.params.anio, req.body.motivo, ctx(req));
    },
  );
  app.post(
    '/api/informe-anual/:anio/definitivo',
    {
      preHandler,
      schema: {
        tags,
        summary: 'Guarda una versión definitiva o una corrección; después no se puede cambiar',
        params,
        body: DefinitivoInformeBody,
        response: { 201: z.object({ version: z.number().int() }) },
        'x-errores': ['INFORME_INCOMPLETO', 'INFORME_CIFRAS_CAMBIADAS', 'INFORME_MOTIVO_CORRECCION'],
      },
    },
    async (req, reply) => {
      const r = await svc.darPorDefinitivo(req.params.anio, req.body, ctx(req));
      return reply.code(201).header('Cache-Control', 'no-store').send(r);
    },
  );
}
