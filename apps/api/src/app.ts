import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import multipart from '@fastify/multipart';
import { taparDnis } from '@mmx/domain';
import { DomainError, MAX_PAGINAS_DOCUMENTO, textoError } from '@mmx/shared';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import fastifyStatic from '@fastify/static';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AppDeps } from './deps';
import { registrarAuth, RUTA_DOCS, soloIdentidad, type OpcionesAuth } from './plugins/auth';
import {
  completarContrato,
  conTenant,
  ESQUEMAS_SEGURIDAD,
  serializadorEstricto,
  transformarRuta,
} from './contrato';
import { registrarClientes } from './plugins/clientes';
import { registrarErrores } from './plugins/errores';
import { rutasAdmin } from './rutas/admin';
import { rutasAsistente } from './rutas/asistente';
import { rutasConsultaDni } from './rutas/consulta-dni';
import { rutasContactos } from './rutas/contactos';
import { rutasEspecies } from './rutas/especies';
import { rutasMedicamentos } from './rutas/medicamentos';
import { rutasMovil } from './rutas/movil';
import { rutasOperativa } from './rutas/operativa';
import { rutasRecetas } from './rutas/recetas';
import { rutasRegistros } from './rutas/registros';
import { rutasRetiradas } from './rutas/retiradas';
import { rutasTrazabilidad } from './rutas/trazabilidad';
import { rutasAnalisis } from './rutas/analisis';
import { rutasInformeAnual } from './rutas/informe-anual';
import { rutasReportes } from './rutas/reportes';
import { rutasSistema } from './rutas/sistema';

// Mensajes de validación en español (se devuelven a la UI campo a campo).
z.config(z.locales.es());

/** Rutas de log que se redactan: nunca datos personales en logs (SPEC §9.2, §11). */
export const REDACCION = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-dev-user"]',
  'req.headers["x-movil-token"]',
  'req.headers["x-ms-client-principal"]',
  'req.headers["x-ms-client-principal-name"]',
  'req.headers["x-ms-client-principal-id"]',
  '*.dni',
  '*.dniRetira',
  '*.movil',
  '*.telefono',
  '*.pregunta',
  '*.respuesta',
  '*.texto',
  '*.comentario',
  '*.direccion',
  '*.propietario',
  '*.titular',
  '*.contactoTutor',
  '*.retira',
  '*.referencia',
  '*.destinatario',
  '*.destinatarios',
  '*.explicacion',
];

/** Opciones del log. Además de las claves redactadas, ninguna línea sale con un DNI o NIE. */
const opcionesLog = (level: string) => ({
  level,
  redact: { paths: REDACCION, censor: '[redactado]' },
  hooks: { streamWrite: taparDnis },
  serializers: {
    // Sin lo que sigue a `?`: ahí va lo que la persona escribe en las búsquedas (specs/028, FR-028).
    req: (req: FastifyRequest) => ({
      method: req.method,
      url: req.url.replace(/\?.*/s, ''),
      host: req.host,
      remoteAddress: req.ip,
    }),
  },
});

export interface BuildAppOptions {
  deps: AppDeps;
  auth?: Pick<OpcionesAuth, 'verificar'>;
  /** `false` lo apaga; un destino lo recoge (pruebas). Por defecto, la salida estándar, y apagado en las pruebas. */
  logger?: false | { write(linea: string): void };
}

export async function buildApp({ deps, auth, logger }: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      logger === false || (!logger && deps.config.NODE_ENV === 'test')
        ? false
        : { ...opcionesLog(deps.config.LOG_LEVEL), ...(logger && { stream: logger }) },
    // Una dirección mal escrita se rechaza antes de llegar a registrarErrores, y Fastify la repetiría entera.
    frameworkErrors: (_err, _req, reply: FastifyReply) => {
      void reply.status(400).send({
        error: { code: 'VALIDACION', mensaje: textoError('VALIDACION'), detalles: null },
      });
    },
    genReqId: () => crypto.randomUUID(),
    requestIdHeader: 'x-request-id',
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(
    deps.config.NODE_ENV === 'production' ? serializerCompiler : serializadorEstricto,
  );
  registrarErrores(app);
  await app.register(multipart, {
    limits: { fileSize: 20 * 1024 * 1024, files: MAX_PAGINAS_DOCUMENTO, fields: 30 },
  });
  registrarClientes(app, deps);
  // Antes que Swagger: así también piden identificarse el contrato y su documentación.
  await registrarAuth(app, {
    config: deps.config,
    ...(auth?.verificar ? { verificar: auth.verificar } : {}),
  });
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Mundo Mascotix · Recetas veterinarias',
        version: '0.1.0',
        description: 'API de verificación de recetas, dispensación y registro de entradas/salidas (SPEC §7).',
      },
      components: { securitySchemes: ESQUEMAS_SEGURIDAD },
      security: [{ entra: [] }],
    },
    transform: transformarRuta,
    transformObject: completarContrato,
  });
  await app.register(swaggerUi, {
    routePrefix: RUTA_DOCS,
    transformSpecification: (c) => conTenant(c, deps.config.ENTRA_TENANT_ID),
  });
  app.get('/api/openapi.json', { preHandler: soloIdentidad, schema: { hide: true } }, async () =>
    conTenant(app.swagger(), deps.config.ENTRA_TENANT_ID),
  );

  await rutasSistema(app, deps);
  await rutasRecetas(app, deps);
  await rutasMedicamentos(app, deps);
  await rutasEspecies(app, deps);
  await rutasOperativa(app, deps);
  await rutasRegistros(app, deps);
  await rutasConsultaDni(app, deps);
  await rutasRetiradas(app, deps);
  await rutasContactos(app, deps);
  await rutasTrazabilidad(app, deps);
  await rutasAnalisis(app, deps);
  await rutasInformeAnual(app, deps);
  await rutasAdmin(app, deps);
  await rutasReportes(app, deps);
  await rutasMovil(app, deps);
  await rutasAsistente(app, deps);

  // SPA estática (PWA) en producción: misma app "mmx-api" (SPEC §1.1).
  const web = deps.config.WEB_DIST_DIR;
  const hayWeb = !!web && existsSync(web);
  if (hayWeb) await app.register(fastifyStatic, { root: web, wildcard: false });
  app.setNotFoundHandler(async (req, reply) => {
    if (hayWeb && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
    throw new DomainError('NO_ENCONTRADO');
  });
  return app;
}
