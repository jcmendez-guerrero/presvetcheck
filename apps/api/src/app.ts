import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import multipart from '@fastify/multipart';
import { taparDnis } from '@mmx/domain';
import { MAX_PAGINAS_DOCUMENTO } from '@mmx/shared';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import fastifyStatic from '@fastify/static';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AppDeps } from './deps';
import { registrarAuth, type OpcionesAuth } from './plugins/auth';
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

/** Opciones del log. Además de las claves redactadas, ninguna línea sale con un DNI o NIE (tampoco en la dirección). */
const opcionesLog = (level: string) => ({
  level,
  redact: { paths: REDACCION, censor: '[redactado]' },
  hooks: { streamWrite: taparDnis },
});

export interface BuildAppOptions {
  deps: AppDeps;
  auth?: Pick<OpcionesAuth, 'verificar'>;
  /** `false` lo apaga; un destino lo enciende también en pruebas. */
  logger?: false | { write(linea: string): void };
}

export async function buildApp({ deps, auth, logger }: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      logger === false || (!logger && deps.config.NODE_ENV === 'test')
        ? false
        : { ...opcionesLog(deps.config.LOG_LEVEL), ...(logger && { stream: logger }) },
    genReqId: () => crypto.randomUUID(),
    requestIdHeader: 'x-request-id',
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registrarErrores(app);
  await app.register(multipart, {
    limits: { fileSize: 20 * 1024 * 1024, files: MAX_PAGINAS_DOCUMENTO, fields: 30 },
  });
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Mundo Mascotix · Recetas veterinarias',
        version: '0.1.0',
        description: 'API de verificación de recetas, dispensación y registro de entradas/salidas (SPEC §7).',
      },
      components: { securitySchemes: { entra: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
      security: [{ entra: [] }],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/api/docs' });
  app.get('/api/openapi.json', { schema: { hide: true } }, async () => app.swagger());

  await registrarAuth(app, {
    config: deps.config,
    ...(auth?.verificar ? { verificar: auth.verificar } : {}),
  });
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
  if (web && existsSync(web)) {
    await app.register(fastifyStatic, { root: web, wildcard: false });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api/')
        ? reply.status(404).send({ error: { code: 'NO_ENCONTRADO' } })
        : reply.sendFile('index.html'),
    );
  }
  return app;
}
