import type { FastifySchema } from 'fastify';
import type { SwaggerTransform, SwaggerTransformObject } from '@fastify/swagger';
import { jsonSchemaTransform, serializerCompiler } from 'fastify-type-provider-zod';
import type { CodigoError } from '@mmx/shared';
import { estadoHttp } from './plugins/errores';
import { esPublica, rolesDeRuta } from './plugins/auth';
import { PREFIJO_MOVIL } from './rutas/movil';
import { ABIERTAS } from './acceso';

declare module 'fastify' {
  interface FastifySchema {
    /** Fecha (AAAA-MM-DD) en que se retira una operación con `deprecated: true` (ADR-22). */
    'x-sunset'?: string;
    /** Códigos de error propios de la operación, además de los comunes. */
    'x-errores'?: CodigoError[];
    /** Tipos de fichero que puede devolver, solos o además del JSON descrito. */
    'x-ficheros'?: readonly string[];
  }
}

/** Primer campo de `original` que no está en `serializado`; `undefined` si no falta ninguno. */
function campoSinDescribir(original: unknown, serializado: unknown, ruta = ''): string | undefined {
  if (!original || !serializado || typeof original !== 'object' || typeof serializado !== 'object') return;
  for (const [k, v] of Object.entries(original)) {
    if (v === undefined) continue;
    const campo = ruta ? `${ruta}.${k}` : k;
    const falta =
      k in serializado ? campoSinDescribir(v, (serializado as Record<string, unknown>)[k], campo) : campo;
    if (falta) return falta;
  }
  return;
}

/**
 * Serializador de las pruebas y de desarrollo (Playwright usa este): falla si la respuesta lleva un campo que el
 * contrato no describe. En producción ese campo se quita sin avisar, y un olvido al describir haría desaparecer un dato de la pantalla (specs/028, R7).
 */
export const serializadorEstricto: typeof serializerCompiler = (o) => {
  const serializar = serializerCompiler(o);
  return (data) => {
    const json = serializar(data);
    const campo = campoSinDescribir(data, JSON.parse(json));
    if (campo) {
      const mensaje = `${o.method} ${o.url} devuelve «${campo}», que su respuesta no describe`;
      // El registro está apagado en las pruebas y el cliente solo ve un 500: sin esto no se sabría qué campo es.
      console.error(mensaje);
      throw new Error(mensaje);
    }
    return json;
  };
};

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `GET /api/recetas/:id/imagenes/:pagina` → `getRecetasIdImagenesPagina`. */
export const operationId = (metodo: string, url: string) =>
  metodo.toLowerCase() +
  url
    .replace(/^\/api/, '')
    .split(/[^A-Za-z0-9]+/)
    .map(mayuscula)
    .join('');

type Nodo = Record<string, unknown>;

/** Un agente o servicio no recibe este campo: es personal, o una lista de datos personales. */
const seOmite = (n: Nodo): boolean =>
  !!n['x-personal'] ||
  (!!n.items && seOmite(n.items as Nodo)) ||
  // Un campo que admite `null` llega como `anyOf`.
  !!(n.anyOf as Nodo[] | undefined)?.some(seOmite);

/**
 * Pasa la marca de los campos a `x-personal`, que solo sale si el campo es personal. Con `opcionales`, esos campos
 * dejan de ser obligatorios, para que un cliente generado acepte que falten.
 */
function marcarPersonales(n: unknown, opcionales: boolean): unknown {
  if (Array.isArray(n)) return n.map((x) => marcarPersonales(x, opcionales));
  if (!n || typeof n !== 'object') return n;
  const { personal, ...resto } = n as Nodo;
  const r: Nodo = Object.fromEntries(
    Object.entries(resto).map(([k, v]) => [k, marcarPersonales(v, opcionales)]),
  );
  // Un campo que se llamara «personal» sería un esquema, no una marca.
  if (personal && typeof personal === 'object') r.personal = marcarPersonales(personal, opcionales);
  else if (personal) r['x-personal'] = personal;
  if (opcionales && Array.isArray(r.required)) {
    const campos = r.properties as Record<string, Nodo>;
    const required = (r.required as string[]).filter((c) => !seOmite(campos[c]!));
    if (required.length) r.required = required;
    else delete r.required;
  }
  return r;
}

/** Añade a cada operación su identificador, quién puede usarla y qué datos son personales. */
export const transformarRuta: SwaggerTransform = (input) => {
  const { schema, url } = jsonSchemaTransform(input as Parameters<typeof jsonSchemaTransform>[0]);
  if (schema?.hide) return { schema, url };
  const { route } = input;
  const roles = rolesDeRuta(route.preHandler);
  const acceso = ABIERTAS.get(`${String(route.method)} ${route.url}`);
  const { response, ...entrada } = (schema ?? {}) as Nodo;
  return {
    url,
    schema: {
      ...(marcarPersonales(entrada, false) as Nodo),
      ...(response ? { response: marcarPersonales(response, !!acceso) } : {}),
      operationId: operationId(String(route.method), route.url),
      ...(roles ? { 'x-roles': roles } : {}),
      // Sin `x-area`, la operación es solo para personas.
      ...(acceso ? { 'x-area': acceso.area, 'x-modo': acceso.modo } : {}),
      ...(esPublica(route.url)
        ? { security: route.url.startsWith(PREFIJO_MOVIL) ? [{ movil: [] }] : [] }
        : {}),
    } as FastifySchema,
  };
};

const ERRORES = {
  400: ['Validacion', 'Los datos enviados no son válidos.'],
  401: ['SinIdentificar', 'Falta identificarse o el acceso ha caducado.'],
  403: ['SinPermiso', 'Quien llama no tiene permiso.'],
  404: ['NoEncontrado', 'No existe.'],
  default: ['OtroError', 'Cualquier otro error; `code` dice cuál.'],
} as const;

const ERROR_JSON = { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } };

const METODOS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/** Añade los errores, iguales en toda la API (`plugins/errores.ts`). */
export const completarContrato: SwaggerTransformObject = (doc) => {
  if (!('openapiObject' in doc)) return doc.swaggerObject;
  const o = doc.openapiObject;
  for (const ruta of Object.values(o.paths ?? {}))
    for (const metodo of METODOS) {
      const op = ruta?.[metodo];
      if (!op) continue;
      const roles = (op as { 'x-roles'?: string[] })['x-roles'];
      const abierta = op.security?.length === 0;
      const ficheros = (op as { 'x-ficheros'?: string[] })['x-ficheros'] ?? [];
      if (ficheros.length) {
        const fichero = { schema: { type: 'string' as const, format: 'binary' } };
        const r = op.responses!['200'] as { content?: Record<string, object> };
        r.content = { ...r.content, ...Object.fromEntries(ficheros.map((t) => [t, fichero])) };
      }
      for (const r of Object.values(op.responses ?? {}) as { description: string; content?: object }[])
        if (r.content && r.description === 'Default Response') r.description = 'Correcto.';
      const codigos = [
        ...(op.parameters?.length || op.requestBody ? [400 as const] : []),
        ...(abierta ? [] : [401 as const]),
        ...(roles?.length ? [403 as const] : []),
        ...(op.parameters?.some((p) => 'in' in p && p.in === 'path') ? [404 as const] : []),
        'default' as const,
      ];
      for (const code of (op as { 'x-errores'?: CodigoError[] })['x-errores'] ?? []) {
        const estado = estadoHttp(code);
        const comun = ERRORES[estado as keyof typeof ERRORES]?.[1];
        const previa = op.responses![estado] as { description: string } | undefined;
        op.responses![estado] = {
          description: previa
            ? `${previa.description}, \`${code}\``
            : `${comun ? `${comun} ` : ''}Códigos: \`${code}\``,
          content: ERROR_JSON,
        };
      }
      for (const c of codigos) op.responses![c] ??= { $ref: `#/components/responses/${ERRORES[c][0]}` };
    }
  // Los tipos de OpenAPI 3.0, 3.1 y 3.2 no se pueden ampliar a la vez; aquí siempre es la 3.0.
  return {
    ...o,
    components: {
      ...o.components,
      schemas: {
        ...o.components?.schemas,
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'mensaje', 'detalles'],
              properties: {
                code: { type: 'string', description: 'Código estable, p. ej. `NO_AUTORIZADO`' },
                mensaje: { type: 'string', description: 'Explicación en español' },
                detalles: { nullable: true, description: 'Datos de apoyo; nunca los valores enviados' },
              },
            },
          },
        },
      },
      responses: Object.fromEntries(
        Object.values(ERRORES).map(([nombre, description]) => [
          nombre,
          {
            description,
            content: ERROR_JSON,
          },
        ]),
      ),
    },
  } as typeof o;
};

const ENTRA = 'https://login.microsoftonline.com/{tenant}/oauth2/v2.0';

/** Cómo identificarse. `{tenant}` se queda así en el fichero versionado: el repositorio es público. */
export const ESQUEMAS_SEGURIDAD = {
  entra: {
    type: 'oauth2',
    description:
      'Acceso de Microsoft Entra ID en `Authorization: Bearer`. Las personas entran con la sesión de la app. ' +
      'Agentes de IA y servicios todavía no están habilitados: reciben `CLIENTE_NO_AUTORIZADO`.',
    flows: {
      authorizationCode: {
        authorizationUrl: `${ENTRA}/authorize`,
        tokenUrl: `${ENTRA}/token`,
        scopes: { 'datos.leer': 'Consultar datos', 'datos.escribir': 'Preparar y modificar datos' },
      },
    },
  },
  movil: {
    type: 'apiKey',
    in: 'header',
    name: 'x-movil-token',
    description: 'Código del QR que empareja el móvil con el ordenador',
  },
} as const;

/** El contrato que sirve la app a quien se ha identificado sí lleva la dirección real. */
export const conTenant = <T>(contrato: T, tenant: string | undefined): T =>
  tenant ? (JSON.parse(JSON.stringify(contrato).replaceAll('{tenant}', tenant)) as T) : contrato;
