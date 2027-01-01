import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { loadConfig, textoError } from '@mmx/shared';
import { ABIERTAS } from '../src/acceso';
import { buildApp } from '../src/app';
import { registrarAuth, requiereRol, soloIdentidad } from '../src/plugins/auth';
import { entorno, ROOT, type Entorno } from './entorno';

/** Lista cerrada de lo que se puede pedir sin identificarse (specs/028, contracts/api.md). */
const PUBLICAS = ['/api/health', '/api/ready', '/api/config/publica'];
const DEL_MOVIL = '/api/movil/m/';
/** Con identidad, pero sin rol: quién soy y el contrato. No dan datos de negocio. */
const SIN_ROL = ['/api/me', '/api/openapi.json'];

describe('acceso a las rutas (specs/028, FR-007 y FR-008)', () => {
  let E: Entorno;
  let app: Awaited<ReturnType<typeof buildApp>>;
  beforeAll(async () => {
    E = await entorno();
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'x',
      BLOB_CONNECTION_STRING: 'x',
      AUTH_MODE: 'entra',
      ENTRA_TENANT_ID: 't',
      ENTRA_CLIENT_ID: 'c',
    });
    app = await buildApp({
      deps: { ...E.deps, config },
      logger: false,
      auth: { verificar: async () => ({ oid: 'p1', name: 'Sin rol', azp: 'c', scp: 'acceso', roles: [] }) },
    });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    await E.app.close();
  });

  const pedir = (r: { metodo: string; url: string }, authorization?: string) =>
    app.inject({
      method: r.metodo as 'GET',
      url: r.url.replace(/:\w+/g, '1'),
      ...(authorization ? { headers: { authorization } } : {}),
    });

  it('sin identificarse, todas las rutas responden 401 salvo la lista cerrada', async () => {
    expect(app.rutasApi.length).toBeGreaterThan(125);
    for (const r of app.rutasApi) {
      const res = await pedir(r);
      const publica = PUBLICAS.includes(r.url);
      // Las del móvil piden el código del QR y responden 401 (o 400 si el cuerpo no es válido): nunca datos.
      const esperado = publica ? [200] : r.url.startsWith(DEL_MOVIL) ? [400, 401] : [401];
      expect(esperado, `${r.metodo} ${r.url}`).toContain(res.statusCode);
    }
  });

  it.each([
    '/api/docs',
    '/api/docs/',
    '/api/docs/json',
    '/api/docs/static/index.html',
    '/api/openapi.json',
    '/api/no-existe',
    '/%61pi/docs/json',
    '/%61pi/openapi.json',
  ])('%s también pide identificarse', async (url) => {
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
  });

  it('el contrato que se sirve a quien se identifica lleva la dirección real de Entra', async () => {
    for (const url of ['/api/openapi.json', '/api/docs/json']) {
      const res = await pedir({ metodo: 'GET', url }, 'Bearer sin-rol');
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('login.microsoftonline.com/t/oauth2');
      expect(res.body).not.toContain('{tenant}');
    }
  });

  it('una dirección de la API que no existe responde con el formato de error, sin repetirla', async () => {
    const res = await pedir({ metodo: 'GET', url: '/api/no-existe/Ana' }, 'Bearer sin-rol');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      error: { code: 'NO_ENCONTRADO', mensaje: textoError('NO_ENCONTRADO'), detalles: null },
    });
  });

  it('una persona sin ningún rol no obtiene datos', async () => {
    for (const r of app.rutasApi) {
      if (PUBLICAS.includes(r.url) || r.url.startsWith(DEL_MOVIL)) continue;
      const { statusCode } = await pedir(r, 'Bearer sin-rol');
      if (SIN_ROL.includes(r.url)) expect(statusCode, r.url).toBe(200);
      else expect([400, 403, 415], `${r.metodo} ${r.url}`).toContain(statusCode);
    }
  });

  it('solo las rutas previstas se abren sin rol', () => {
    const abiertas = app.rutasApi.filter((r) => r.roles?.length === 0).map((r) => r.url);
    expect(abiertas.sort()).toEqual([...SIN_ROL].sort());
  });

  it('lo abierto a programas existe y es lo que dice contracts/acceso.md, salvo lo que aún no se ha hecho', () => {
    const rutas = new Set(app.rutasApi.map((r) => `${r.metodo} ${r.url}`));
    expect([...ABIERTAS.keys()].filter((k) => !rutas.has(k))).toEqual([]);

    const doc = readFileSync(resolve(ROOT, 'specs/028-api-first-oauth/contracts/acceso.md'), 'utf8');
    const filas = (titulo: string, modo: string) =>
      doc
        .split(`\n## ${titulo}`)[1]!
        .split('\n## ')[0]!
        .split('\n')
        .filter((l) => l.startsWith('| `'))
        .flatMap((l) => {
          const [, area, operaciones] = l.split('|');
          return [...operaciones!.matchAll(/`([A-Z]+ [^`]+)`/g)]
            .map((m) => m[1]!)
            .filter((op) => !op.includes('(nueva)'))
            .map((op) => `${area!.trim().replaceAll('`', '')}:${modo} ${op.replace(/\{(\w+)\}/g, ':$1')}`);
        });
    const documentadas = [
      ...filas('Abiertas para leer', 'leer'),
      ...filas('Abiertas para escribir', 'escribir'),
    ];
    expect(documentadas).toHaveLength(33);
    expect([...ABIERTAS].map(([k, a]) => `${a.area}:${a.modo} ${k}`).sort()).toEqual(documentadas.sort());
  });

  const nueva = async () => {
    const a = Fastify();
    await registrarAuth(a, {
      config: {
        AUTH_MODE: 'dev',
        NODE_ENV: 'test',
        ENTRA_TENANT_ID: undefined,
        ENTRA_CLIENT_ID: undefined,
      },
    });
    return a;
  };

  it('una ruta que no declara quién puede usarla impide arrancar', async () => {
    const a = await nueva();
    expect(() => a.get('/api/nueva', async () => ({}))).toThrow(/\/api\/nueva/);
    expect(() => a.get('/api/nueva', { preHandler: async () => {} }, async () => ({}))).toThrow(
      /\/api\/nueva/,
    );
    const b = await nueva();
    b.get('/api/con-rol', { preHandler: [requiereRol('admin')] }, async () => ({}));
    b.get('/api/con-identidad', { preHandler: soloIdentidad }, async () => ({}));
    b.get('/api/health', async () => ({}));
    // Los ficheros de la app web los registra @fastify/static, siempre ocultos en el contrato.
    b.get('/index.html', { schema: { hide: true } }, async () => '');
    await b.ready();
  });

  it('una ruta fuera de /api impide arrancar: sería pública y no estaría en el contrato', async () => {
    const a = await nueva();
    expect(() => a.get('/otra', async () => ({}))).toThrow(/\/otra/);
    expect(() => a.post('/otra', { schema: { hide: true } }, async () => ({}))).toThrow(/\/otra/);
    expect(() => a.get('/otra', { preHandler: requiereRol('admin') }, async () => ({}))).toThrow(/\/otra/);
  });
});
