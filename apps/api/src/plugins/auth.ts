import type { FastifyBaseLogger, FastifyInstance, FastifyRequest, FastifySchema } from 'fastify';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { DomainError, Rol, type AppConfig } from '@mmx/shared';

/** Usuario autenticado (Microsoft Entra ID con app roles, SPEC §9.1). */
export interface Usuario {
  id: string;
  nombre: string;
  roles: Rol[];
  /** Autenticación multifactor en la sesión (claim `amr`). */
  mfa: boolean;
  tipo: TipoIdentidad;
}

/** Quién llama: una persona, un agente de IA en su nombre o un servicio de la empresa (ADR-22). */
export type TipoIdentidad = 'persona' | 'agente' | 'servicio';

export interface RutaApi {
  metodo: string;
  url: string;
  /** Roles que la pueden usar; vacío si basta con identificarse; sin definir en las públicas y la documentación. */
  roles?: Rol[];
  schema?: FastifySchema;
}

declare module 'fastify' {
  interface FastifyRequest {
    usuario: Usuario | null;
  }
  interface FastifyInstance {
    rutasApi: RutaApi[];
  }
}

/** Usuarios del modo dev (selector de usuario/rol en la UI y cabecera `x-dev-user`). */
export const USUARIOS_DEV: Record<string, { nombre: string; roles: Rol[] }> = {
  'dev-empleado': { nombre: 'Empleada de prueba', roles: ['empleado'] },
  'dev-veterinaria': { nombre: 'Veterinaria responsable de prueba', roles: ['veterinaria_responsable'] },
  'dev-admin': { nombre: 'Administración de prueba', roles: ['admin'] },
};

// `/api/movil/m`: el móvil emparejado; cada ruta exige el token del QR (servicios/movil.ts).
const PUBLICAS = ['/api/health', '/api/ready', '/api/config/publica', '/api/movil/m'];
/** Páginas de la documentación: piden identificarse, pero las registra su plugin y no declaran roles. */
export const RUTA_DOCS = '/api/docs';

const bajo = (ruta: string, base: string) => ruta === base || ruta.startsWith(`${base}/`);
export const esPublica = (ruta: string) => PUBLICAS.some((p) => bajo(ruta, p));

export interface OpcionesAuth {
  config: Pick<AppConfig, 'AUTH_MODE' | 'NODE_ENV' | 'ENTRA_TENANT_ID' | 'ENTRA_CLIENT_ID'> & {
    AUTH_EASYAUTH?: boolean;
  };
  /** Verificador inyectable (tests). Por defecto, JWKS de Entra. */
  verificar?: (token: string) => Promise<JWTPayload>;
}

export function verificadorEntra(tenant: string, clientId: string) {
  const jwks = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`));
  return async (token: string) =>
    (
      await jwtVerify(token, jwks, {
        issuer: `https://login.microsoftonline.com/${tenant}/v2.0`,
        audience: [clientId, `api://${clientId}`],
      })
    ).payload;
}

/** Lo que se enseña si la sesión no trae ningún nombre. */
export const SIN_NOMBRE = 'Usuario';

/**
 * Distingue quién llama (ADR-22). Los `roles` no sirven: en un acceso delegado son los de la persona y en uno de
 * aplicación, los asignados a ella. `null` = no se reconoce y se deniega.
 */
export function clasificarIdentidad(
  c: JWTPayload,
  clientIdPropio: string | undefined,
  via: 'bearer' | 'cabecera',
): TipoIdentidad | null {
  const azp = c.azp ?? c.appid;
  const delegado = c.scp !== undefined;
  if (c.idtyp === 'app' || (azp !== undefined && !delegado)) return 'servicio';
  if (delegado && azp !== undefined) return azp === clientIdPropio ? 'persona' : 'agente';
  // Sesión del navegador: la cabecera de Container Apps no trae ninguno de esos datos.
  return via === 'cabecera' && !delegado && c.idtyp === undefined ? 'persona' : null;
}

/** Hasta que haya alta de clientes (specs/028, US3), agentes y servicios no entran. */
function admitir(c: JWTPayload, clientIdPropio: string | undefined, via: 'bearer' | 'cabecera'): Usuario {
  const tipo = clasificarIdentidad(c, clientIdPropio, via);
  if (!tipo) throw new DomainError('NO_AUTORIZADO');
  if (tipo !== 'persona') throw new DomainError('CLIENTE_NO_AUTORIZADO');
  const u = usuarioDesdeClaims(c, tipo);
  if (!u.id) throw new DomainError('NO_AUTORIZADO');
  return u;
}

export function usuarioDesdeClaims(p: JWTPayload, tipo: TipoIdentidad = 'persona'): Usuario {
  const roles = (tipo !== 'servicio' && Array.isArray(p.roles) ? p.roles : []).filter(
    (r): r is Rol => Rol.safeParse(r).success,
  );
  const amr = Array.isArray(p.amr) ? (p.amr as string[]) : [];
  return {
    id: String(p.oid ?? p.sub ?? ''),
    nombre: String(p.name ?? p.preferred_username ?? SIN_NOMBRE),
    roles,
    mfa: amr.includes('mfa'),
    tipo,
  };
}

export async function registrarAuth(app: FastifyInstance, o: OpcionesAuth) {
  // Doble comprobación (además de la validación de configuración): el modo dev nunca en producción.
  if (o.config.AUTH_MODE === 'dev' && o.config.NODE_ENV === 'production') {
    throw new Error('AUTH_MODE=dev está prohibido con NODE_ENV=production');
  }
  const verificar =
    o.verificar ??
    (o.config.AUTH_MODE === 'entra' && o.config.ENTRA_TENANT_ID && o.config.ENTRA_CLIENT_ID
      ? verificadorEntra(o.config.ENTRA_TENANT_ID, o.config.ENTRA_CLIENT_ID)
      : null);

  app.decorate('rutasApi', []);
  // Cerrado por defecto: una ruta que no dice quién puede usarla impide arrancar (ADR-22).
  app.addHook('onRoute', (r) => {
    if (!r.url.startsWith('/api/')) {
      // Fuera de /api solo van los ficheros de la app web (@fastify/static los registra ocultos): lo demás sería
      // público y no estaría en el contrato.
      const deFichero = r.schema?.hide && [r.method].flat().every((m) => m === 'GET' || m === 'HEAD');
      if (!deFichero) throw new Error(`La ruta ${String(r.method)} ${r.url} está fuera de /api`);
      return;
    }
    const roles = rolesDeRuta(r.preHandler);
    if (!roles && !esPublica(r.url) && !bajo(r.url, RUTA_DOCS))
      throw new Error(`La ruta ${String(r.method)} ${r.url} no declara quién puede usarla`);
    for (const metodo of [r.method].flat())
      if (metodo !== 'HEAD' && !bajo(r.url, RUTA_DOCS))
        app.rutasApi.push({
          metodo,
          url: r.url,
          ...(roles ? { roles } : {}),
          ...(r.schema ? { schema: r.schema } : {}),
        });
  });

  app.decorateRequest('usuario', null);
  app.addHook('onRequest', async (req) => {
    // La ruta resuelta y no la dirección pedida: `/%61pi/docs` llega a la misma ruta y se saltaría la comprobación.
    const ruta = req.routeOptions.url ?? req.url.split('?')[0] ?? '';
    if (!ruta.startsWith('/api/') || esPublica(ruta)) return;
    if (o.config.AUTH_MODE === 'dev') {
      const id = String(req.headers['x-dev-user'] ?? '');
      const u = USUARIOS_DEV[id];
      if (!u) throw new DomainError('NO_AUTORIZADO', 'Cabecera x-dev-user ausente o desconocida');
      req.usuario = {
        id,
        nombre: u.nombre,
        roles: u.roles,
        mfa: req.headers['x-dev-mfa'] === '1',
        tipo: 'persona',
      };
      return;
    }
    const auth = req.headers.authorization ?? '';
    const principal = req.headers['x-ms-client-principal'];
    if (!auth.startsWith('Bearer ') && o.config.AUTH_EASYAUTH && typeof principal === 'string') {
      req.usuario = usuarioDesdePrincipal(principal, o.config.ENTRA_CLIENT_ID, req.log);
      return;
    }
    if (!auth.startsWith('Bearer ') || !verificar) throw new DomainError('NO_AUTORIZADO');
    let claims: JWTPayload;
    try {
      claims = await verificar(auth.slice(7));
    } catch {
      throw new DomainError('NO_AUTORIZADO', 'Token no válido');
    }
    req.usuario = admitir(claims, o.config.ENTRA_CLIENT_ID, 'bearer');
  });
}

/**
 * Cabecera X-MS-CLIENT-PRINCIPAL (base64 JSON con `claims[]`) que inyecta la autenticación integrada de
 * Container Apps tras validar la sesión de Entra. Solo se usa con AUTH_EASYAUTH=true.
 */
export function usuarioDesdePrincipal(
  b64: string,
  clientIdPropio?: string,
  log?: FastifyBaseLogger,
): Usuario {
  let claims: { typ: string; val: string }[];
  try {
    const p = JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) as { claims?: typeof claims };
    claims = (p.claims ?? []).map((c) => ({ typ: String(c.typ), val: c.val }));
  } catch {
    throw new DomainError('NO_AUTORIZADO');
  }
  const val = (...t: string[]) => claims.filter((c) => t.includes(c.typ)).map((c) => c.val);
  // La plataforma puede usar nombres largos (`http://…/claims/scope`): basta el último tramo, sea cual sea el prefijo.
  const corto = (...t: string[]) =>
    claims.find((c) => t.includes(c.typ.split('/').pop()?.toLowerCase() ?? ''))?.val;
  try {
    return admitir(
      {
        oid: val('http://schemas.microsoft.com/identity/claims/objectidentifier', 'oid')[0],
        name: val('name')[0],
        roles: val('roles', 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role'),
        amr: val('amr', 'http://schemas.microsoft.com/claims/authnmethodsreferences'),
        azp: corto('azp', 'appid'),
        scp: corto('scp', 'scope'),
        idtyp: corto('idtyp'),
      },
      clientIdPropio,
      'cabecera',
    );
  } catch (e) {
    // Solo los nombres de los datos, nunca los valores: dicen por qué no entra una sesión del navegador (T003).
    log?.warn({ nombres: claims.map((c) => c.typ) }, 'sesión de la plataforma rechazada');
    throw e;
  }
}

/** preHandler: exige alguno de los roles. Los deja a la vista para el contrato y la comprobación de arranque. */
export function requiereRol(...roles: Rol[]) {
  return Object.assign(
    async (req: FastifyRequest) => {
      const u = req.usuario;
      if (!u) throw new DomainError('NO_AUTORIZADO');
      if (!u.roles.some((r) => roles.includes(r)))
        throw new DomainError('PROHIBIDO', `Requiere rol: ${roles.join(' o ')}`);
    },
    { roles },
  );
}

/** preHandler: basta con identificarse. Solo para rutas sin datos de negocio. */
export const soloIdentidad = Object.assign(
  async (req: FastifyRequest) => {
    usuario(req);
  },
  { roles: [] as Rol[] },
);

/** Roles que declara el preHandler de una ruta; `undefined` si no declara ninguno. */
export function rolesDeRuta(preHandler: unknown): Rol[] | undefined {
  return [preHandler]
    .flat()
    .map((h) => (h as { roles?: Rol[] } | undefined)?.roles)
    .find((r) => r !== undefined);
}

/** Acciones que exigen MFA (aprobar reglas, ver el DNI completo). */
export function exigirMfa(req: FastifyRequest) {
  if (!req.usuario?.mfa)
    throw new DomainError('PROHIBIDO', 'Esta acción exige autenticación multifactor (MFA)');
}

export function usuario(req: FastifyRequest): Usuario {
  if (!req.usuario) throw new DomainError('NO_AUTORIZADO');
  return req.usuario;
}

/**
 * Grupos de roles (SPEC §9.1). El farmacéutico garante NO usa la app: sus actuaciones (autorizar, firmar,
 * revisar) se hacen fuera y las registra el empleado. El admin no participa en la operativa.
 */
export const ROLES = {
  operativa: ['empleado', 'veterinaria_responsable'] as Rol[],
  lecturaRegistros: ['empleado', 'veterinaria_responsable', 'admin'] as Rol[],
  admin: ['admin'] as Rol[],
  /** Alta manual de recetas sin imagen (specs/011): solo la veterinaria responsable. */
  altaManual: ['veterinaria_responsable'] as Rol[],
  /** Panel de análisis (specs/026). */
  analisis: ['veterinaria_responsable', 'admin'] as Rol[],
  /** Informe anual de existencias (specs/030). */
  informeAnual: ['veterinaria_responsable', 'admin'] as Rol[],
};
