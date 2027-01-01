import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { loadConfig, DomainError } from '@mmx/shared';
import {
  clasificarIdentidad,
  registrarAuth,
  usuarioDesdeClaims,
  usuarioDesdePrincipal,
  requiereRol,
} from '../src/plugins/auth';
import { registrarErrores } from '../src/plugins/errores';
import { buildApp } from '../src/app';
import { entorno, type Entorno } from './entorno';

/** Lo que distingue el acceso de una persona desde la propia app (ENTRA_CLIENT_ID = 'c'). */
const PERSONA = { azp: 'c', scp: 'acceso' };

describe('autenticación Microsoft Entra (SPEC §9.1)', () => {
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
      auth: {
        verificar: async (token) => {
          if (token === 'admin-mfa')
            return { ...PERSONA, oid: 'g1', name: 'Admin', roles: ['admin'], amr: ['pwd', 'mfa'] };
          if (token === 'empleado')
            return { ...PERSONA, oid: 'e1', name: 'Empleada', roles: ['empleado', 'rol_inventado'] };
          if (token === 'agente') return { oid: 'e1', roles: ['admin'], scp: 'datos.leer', azp: 'otra-app' };
          if (token === 'servicio')
            return { oid: 's1', roles: ['empleado', 'admin'], azp: 'otra-app', idtyp: 'app' };
          if (token === 'sin-aplicacion') return { oid: 'e1', roles: ['admin'] };
          throw new Error('firma no válida');
        },
      },
    });
  }, 180_000);
  afterAll(async () => {
    await app.close();
    await E.app.close();
  });

  it('valida el Bearer, mapea app roles y MFA (amr)', async () => {
    const me = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: 'Bearer admin-mfa' },
    });
    expect(me.json()).toEqual({ id: 'g1', nombre: 'Admin', roles: ['admin'], mfa: true });
    const e = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: 'Bearer empleado' },
    });
    expect(e.json()).toMatchObject({ roles: ['empleado'], mfa: false });
    expect(
      (await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: 'Bearer malo' } }))
        .statusCode,
    ).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/me' })).statusCode).toBe(401);
    // x-dev-user no tiene efecto en modo entra
    expect(
      (await app.inject({ method: 'GET', url: '/api/me', headers: { 'x-dev-user': 'dev-empleado' } }))
        .statusCode,
    ).toBe(401);
  });

  it.each([
    ['agente', 403, 'CLIENTE_NO_AUTORIZADO'],
    ['servicio', 403, 'CLIENTE_NO_AUTORIZADO'],
    ['sin-aplicacion', 401, 'NO_AUTORIZADO'],
  ])('un acceso de %s no pasa por una persona, tenga los roles que tenga', async (token, estado, code) => {
    for (const url of ['/api/me', '/api/admin/reglas']) {
      const res = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
      expect(res.statusCode).toBe(estado);
      expect(res.json().error.code).toBe(code);
    }
  });

  it('cabecera X-MS-CLIENT-PRINCIPAL solo con AUTH_EASYAUTH=true', async () => {
    const principal = Buffer.from(
      JSON.stringify({
        claims: [
          { typ: 'http://schemas.microsoft.com/identity/claims/objectidentifier', val: 'p1' },
          { typ: 'name', val: 'Empleada' },
          { typ: 'roles', val: 'empleado' },
          { typ: 'roles', val: 'farmaceutico_garante' },
          { typ: 'amr', val: 'mfa' },
        ],
      }),
    ).toString('base64');
    expect(
      (await app.inject({ method: 'GET', url: '/api/me', headers: { 'x-ms-client-principal': principal } }))
        .statusCode,
    ).toBe(401);
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'x',
      BLOB_CONNECTION_STRING: 'x',
      AUTH_MODE: 'entra',
      ENTRA_TENANT_ID: 't',
      ENTRA_CLIENT_ID: 'c',
      AUTH_EASYAUTH: 'true',
    });
    const lineas: string[] = [];
    const app2 = await buildApp({
      deps: { ...E.deps, config },
      logger: { write: (l) => void lineas.push(l) },
      auth: { verificar: async () => ({}) },
    });
    expect(
      (
        await app2.inject({ method: 'GET', url: '/api/me', headers: { 'x-ms-client-principal': principal } })
      ).json(),
    ).toEqual({ id: 'p1', nombre: 'Empleada', roles: ['empleado'], mfa: true }); // el rol garante ya no existe en la app
    expect(
      (
        await app2.inject({
          method: 'GET',
          url: '/api/me',
          headers: { 'x-ms-client-principal': 'no-es-json' },
        })
      ).statusCode,
    ).toBe(401);
    // Una sesión rechazada deja en el registro técnico los nombres de sus datos, nunca los valores.
    expect(lineas.join('')).not.toContain('sesión de la plataforma rechazada');
    const ajena = Buffer.from(
      JSON.stringify({
        claims: [
          { typ: 'name', val: 'Centinela' },
          { typ: 'http://x/claims/scope', val: 'Centinela' },
          { typ: 'azp', val: 'Centinela' },
        ],
      }),
    ).toString('base64');
    expect(
      (await app2.inject({ method: 'GET', url: '/api/me', headers: { 'x-ms-client-principal': ajena } }))
        .statusCode,
    ).toBe(403);
    await app2.close();
    const aviso = lineas.find((l) => l.includes('sesión de la plataforma rechazada'));
    expect(JSON.parse(aviso!)).toMatchObject({ nombres: ['name', 'http://x/claims/scope', 'azp'] });
    expect(lineas.join('')).not.toContain('Centinela');
  });

  it('claims sin roles ni oid', () => {
    expect(usuarioDesdeClaims({ sub: 's' })).toEqual({
      id: 's',
      nombre: 'Usuario',
      roles: [],
      mfa: false,
      tipo: 'persona',
    });
    // Un rol de persona asignado a un servicio no le da nada (FR-011).
    expect(usuarioDesdeClaims({ oid: 's', roles: ['empleado'] }, 'servicio')).toMatchObject({
      roles: [],
      tipo: 'servicio',
    });
  });

  it.each([
    ['acceso de aplicación', { idtyp: 'app', azp: 'otra' }, 'servicio'],
    ['aplicación con el identificador propio', { idtyp: 'app', azp: 'c', scp: 'x' }, 'servicio'],
    ['sin permiso delegado', { azp: 'otra', roles: ['empleado'] }, 'servicio'],
    ['delegado de otra aplicación', { azp: 'otra', scp: 'datos.leer' }, 'agente'],
    ['delegado de otra aplicación, v1', { appid: 'otra', scp: 'datos.leer' }, 'agente'],
    ['delegado de la propia app', { azp: 'c', scp: 'acceso' }, 'persona'],
    ['delegado sin aplicación', { scp: 'acceso' }, null],
  ])('clasifica igual en Bearer y en la cabecera de la plataforma: %s', (_caso, claims, esperado) => {
    expect(clasificarIdentidad(claims, 'c', 'bearer')).toBe(esperado);
    expect(clasificarIdentidad(claims, 'c', 'cabecera')).toBe(esperado);
  });

  it('sin ninguno de esos datos: sesión del navegador en la cabecera, y nada en Bearer', () => {
    expect(clasificarIdentidad({ oid: 'e1', roles: ['empleado'] }, 'c', 'cabecera')).toBe('persona');
    expect(clasificarIdentidad({ oid: 'e1', roles: ['empleado'] }, 'c', 'bearer')).toBeNull();
  });

  it.each([
    [
      'agente',
      [
        ['http://schemas.microsoft.com/identity/claims/scope', 'datos.leer'],
        ['azp', 'otra'],
      ],
    ],
    [
      'agente v1',
      [
        ['scp', 'datos.leer'],
        ['http://schemas.microsoft.com/identity/claims/appid', 'otra'],
      ],
    ],
    ['agente sin aplicación', [['http://schemas.microsoft.com/identity/claims/scope', 'datos.leer']]],
    ['servicio', [['appid', 'otra']]],
    ['servicio con idtyp', [['http://schemas.microsoft.com/identity/claims/idtyp', 'app']]],
  ])('cabecera con nombres largos: %s nunca sale como persona', (_caso, claims) => {
    const b64 = Buffer.from(
      JSON.stringify({
        claims: [...claims, ['oid', 'x1'], ['roles', 'admin']].map(([typ, val]) => ({ typ, val })),
      }),
    ).toString('base64');
    expect(() => usuarioDesdePrincipal(b64, 'c')).toThrow(DomainError);
  });
});

describe('AUTH_MODE=dev es imposible en producción', () => {
  it('la configuración lo rechaza y el plugin también', async () => {
    expect(() => loadConfig({ NODE_ENV: 'production', AUTH_MODE: 'dev', DATABASE_URL: 'x' })).toThrow(
      /AUTH_MODE=dev/,
    );
    const app = Fastify();
    registrarErrores(app);
    await expect(
      registrarAuth(app, {
        config: {
          AUTH_MODE: 'dev',
          NODE_ENV: 'production',
          ENTRA_TENANT_ID: undefined,
          ENTRA_CLIENT_ID: undefined,
        },
      }),
    ).rejects.toThrow(/prohibido/);
  });

  it('requiereRol sin usuario → NO_AUTORIZADO', async () => {
    await expect(requiereRol('admin')({ usuario: null } as never)).rejects.toBeInstanceOf(DomainError);
  });
});
