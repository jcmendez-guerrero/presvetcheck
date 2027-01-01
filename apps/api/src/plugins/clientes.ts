import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { accesoApi, type Db } from '@mmx/db';
import type { Clock } from '@mmx/domain';
import { separarPersonales } from '@mmx/shared';
import { operationId } from '../contrato';

declare module 'fastify' {
  interface FastifyRequest {
    /** La respuesta lleva datos del titular. Con JSON lo decide el esquema; con imágenes y ficheros, la ruta. */
    datosTitular: boolean;
    /** El contenido ya pasó por `separarPersonales`. */
    sinPersonales: boolean;
  }
}

const esquemaDe = (req: FastifyRequest, reply: FastifyReply) =>
  (req.routeOptions.schema?.response as Record<number, z.ZodType> | undefined)?.[reply.statusCode];

/**
 * Datos personales en las respuestas (specs/028, R8 y R9). A un agente o servicio se le quitan. De una persona que
 * lee datos del titular queda un apunte, escrito antes de enviar: si no se puede escribir, no se entregan.
 */
export function registrarClientes(app: FastifyInstance, d: { db: Db; clock: Clock }) {
  app.decorateRequest('datosTitular', false);
  app.decorateRequest('sinPersonales', false);

  app.addHook('preSerialization', async (req, reply, payload) => {
    const u = req.usuario;
    if (!u || reply.statusCode >= 400) return payload;
    const esquema = esquemaDe(req, reply);
    if (u.tipo === 'persona') {
      if (esquema && separarPersonales(esquema, payload).personales.some((p) => p.marca === 'titular'))
        req.datosTitular = true;
      return payload;
    }
    // Se convierte antes de quitar: después ya no cumpliría el esquema, que exige los campos que faltan.
    const r = esquema?.safeParse(payload);
    if (!r?.success) throw new Error(`${req.method} ${req.routeOptions.url} no cumple su respuesta descrita`);
    const { valor, personales } = separarPersonales(esquema!, r.data);
    if (personales.length) reply.header('X-Datos-Omitidos', 'personales');
    reply.serializer(JSON.stringify);
    req.sinPersonales = true;
    return valor;
  });

  app.addHook('onSend', async (req, reply, payload) => {
    const u = req.usuario;
    if ((req.routeOptions.url ?? req.url).startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    if (!u || reply.statusCode >= 400) return payload;
    // Un fichero, una imagen o un texto no pasan por el recorrido: a un programa no se le entregan.
    if (u.tipo !== 'persona' && !req.sinPersonales && payload !== null && payload !== undefined)
      throw new Error(`${req.method} ${req.routeOptions.url} no puede enviar ficheros a un programa`);
    if (u.tipo === 'persona' && req.datosTitular)
      await d.db.insert(accesoApi).values({
        at: new Date(d.clock.now().epochMilliseconds),
        origen: 'persona',
        persona: u.id,
        operacion: operationId(req.method, req.routeOptions.url!),
        entidadId: (req.params as { id?: string }).id ?? null,
        estado: reply.statusCode,
        datosTitular: true,
      });
    return payload;
  });
}
