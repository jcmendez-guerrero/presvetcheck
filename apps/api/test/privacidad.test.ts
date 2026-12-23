import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { accesoApi } from '@mmx/db';
import { Autor, IdPublico, marcaPersonal, TextoPublico } from '@mmx/shared';
import { ABIERTAS } from '../src/acceso';
import { buildApp } from '../src/app';
import { registrarClientes } from '../src/plugins/clientes';
import { registrarErrores } from '../src/plugins/errores';
import { api, confirmar, CLOCK, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';

/** Datos inventados: ninguno puede salir en el rastro, en el registro técnico ni hacia un programa. */
const TITULAR = {
  nombre: 'Centinela Nombre',
  telefono: '600999111',
  direccion: 'Calle Centinela 1',
  dni: '12345678Z',
};
const CENTINELA = /centinela|600999111|12345678Z/i;

let E: Entorno;
let id: string;
beforeAll(async () => {
  E = await entorno();
  id = await crearReceta(E.app);
  await confirmar(E.app, id, (r) => ({ ...recetaCorrecta('R-PRIV-1')(r), titular: TITULAR }));
}, 180_000);
afterAll(async () => {
  await E.app.close();
});

const apuntes = () => E.h.db.select().from(accesoApi).orderBy(accesoApi.id);
/** Apuntes que deja `f`. */
async function deja(f: () => Promise<unknown>) {
  const antes = (await apuntes()).length;
  await f();
  return (await apuntes()).slice(antes);
}

/** Campos de una respuesta que un programa no debería encontrarse: texto sin marcar o tipo libre. */
function sinMarcar(
  s: z.core.$ZodType,
  ruta: string,
  alCampo: (ruta: string, s: z.core.$ZodType) => void,
): string[] {
  alCampo(ruta, s);
  if (marcaPersonal(s) !== undefined) return [];
  const d = (s as z.core.$ZodTypes)._zod.def;
  const bajar = (x: z.core.$ZodType, r = ruta) => sinMarcar(x, r, alCampo);
  switch (d.type) {
    case 'object':
      return Object.entries(d.shape).flatMap(([k, v]) => bajar(v, `${ruta}.${k}`));
    case 'array':
      return bajar(d.element, `${ruta}[]`);
    case 'union':
      return d.options.flatMap((o) => bajar(o));
    case 'record':
      return [...bajar(d.keyType, `${ruta}{clave}`), ...bajar(d.valueType, `${ruta}{}`)];
    case 'optional':
    case 'nullable':
    case 'default':
    case 'catch':
      return bajar(d.innerType);
    case 'pipe':
      return bajar(d.out);
    case 'number':
    case 'boolean':
    case 'enum':
    case 'literal':
    case 'null':
      return [];
    default:
      return [`${ruta}: ${d.type}`];
  }
}

describe('operaciones abiertas a programas', () => {
  it('los datos de veterinarios y clínicas (specs/027) y el análisis (specs/026) también están marcados', () => {
    const rutas = E.app.rutasApi.filter((r) => /^\/api\/(contactos|veterinarios|analisis)\b/.test(r.url));
    expect(rutas.length).toBeGreaterThan(10);
    const fallos = rutas.flatMap((r) =>
      Object.values((r.schema?.response ?? {}) as Record<string, z.core.$ZodType>).flatMap((s) =>
        sinMarcar(s, `${r.metodo} ${r.url}`, () => {}),
      ),
    );
    expect(fallos).toEqual([]);
  });

  it('todo texto está marcado, no hay tipos libres y quien aparece como autor es personal', () => {
    const fallos: string[] = [];
    let vistas = 0;
    for (const r of E.app.rutasApi) {
      const clave = `${r.metodo} ${r.url}`;
      if (!ABIERTAS.has(clave)) continue;
      const respuestas = Object.values((r.schema?.response ?? {}) as Record<string, z.core.$ZodType>);
      expect(respuestas.length, clave).toBeGreaterThan(0);
      vistas++;
      for (const s of respuestas)
        fallos.push(
          ...sinMarcar(s, clave, (ruta, campo) => {
            if (
              /\.(empleado|\w*[pP]or|actor|garante|propietario\w*|veterinario\w*|contactoTutor\w*|titular)$/.test(
                ruta,
              ) &&
              marcaPersonal(campo) === false
            )
              fallos.push(`${ruta}: señala a una persona y está marcado como no personal`);
          }),
        );
    }
    expect(vistas).toBe(ABIERTAS.size);
    expect(fallos).toEqual([]);
  });
});

describe('rastro de lecturas de datos del titular por personas', () => {
  it('leer la receta deja un apunte con quién, cuándo, qué operación y qué registro, y nada personal', async () => {
    const filas = await deja(async () => {
      const r = await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`);
      expect(r.json.confirmacion.titular).toEqual(TITULAR);
    });
    expect(filas).toEqual([
      {
        id: expect.any(String),
        at: new Date(CLOCK.now().epochMilliseconds),
        origen: 'persona',
        cliente: null,
        persona: 'dev-empleado',
        operacion: 'getRecetasId',
        entidadId: id,
        estado: 200,
        datosTitular: true,
      },
    ]);
    expect(JSON.stringify(filas)).not.toMatch(CENTINELA);
  });

  it('también la imagen y la exportación que los lleva; sin ellos, no hay apunte', async () => {
    const operaciones = async (url: string) =>
      (
        await deja(async () => {
          expect((await api(E.app, 'dev-empleado', 'GET', url)).status, url).toBe(200);
        })
      ).map((f) => f.operacion);
    expect(await operaciones(`/api/recetas/${id}/imagenes/1`)).toEqual(['getRecetasIdImagenesPagina']);
    const periodo = 'desde=2026-10-01&hasta=2026-10-31';
    for (const [ruta, operacion] of [
      ['salidas', 'getRegistrosSalidas'],
      ['todas-salidas', 'getRegistrosTodasSalidas'],
      ['movimientos', 'getRegistrosMovimientos'],
    ]) {
      const url = `/api/registros/${ruta}?${periodo}&formato=xlsx`;
      expect(await operaciones(`${url}&incluirPropietario=1`)).toEqual([operacion]);
      expect(await operaciones(url)).toEqual([]);
    }
    expect(await operaciones('/api/recepciones')).toEqual([]);
  });

  it('una petición rechazada no deja apunte', async () => {
    expect(await deja(() => api(E.app, 'dev-admin', 'GET', `/api/recetas/${id}`))).toEqual([]);
    expect(await deja(() => api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}/imagenes/99`))).toEqual([]);
  });

  it('si el apunte no se puede escribir, la respuesta es un error sin datos', async () => {
    await E.h.db.execute(sql`alter table acceso_api rename to acceso_api_fuera`);
    try {
      for (const url of [`/api/recetas/${id}`, `/api/recetas/${id}/imagenes/1`]) {
        const { status, json, res } = await api(E.app, 'dev-empleado', 'GET', url);
        expect(status, url).toBe(500);
        expect(json.error.code).toBe('ERROR_INTERNO');
        expect(res.body).not.toMatch(CENTINELA);
      }
    } finally {
      await E.h.db.execute(sql`alter table acceso_api_fuera rename to acceso_api`);
    }
  });

  it('el registro técnico no lleva ningún dato del titular, ni al fallar', async () => {
    const lineas: string[] = [];
    const app = await buildApp({ deps: E.deps, logger: { write: (l) => void lineas.push(l) } });
    await api(app, 'dev-empleado', 'GET', `/api/recetas/${id}`);
    await api(app, 'dev-empleado', 'PUT', `/api/recetas/${id}/confirmacion`, { titular: TITULAR });
    await api(app, 'dev-empleado', 'GET', `/api/medicamentos/buscar?q=${encodeURIComponent(TITULAR.nombre)}`);
    await app.close();
    expect(lineas.length).toBeGreaterThan(3);
    expect(lineas.join('')).not.toMatch(CENTINELA);
  });
});

describe('caché', () => {
  it.each([
    ['datos', 'dev-empleado', '/api/recepciones', 200],
    ['pública', null, '/api/health', 200],
    ['sin identificarse', null, '/api/recepciones', 401],
    ['no existe', 'dev-empleado', '/api/no-existe', 404],
    ['contrato', 'dev-empleado', '/api/openapi.json', 200],
  ] as const)('ninguna respuesta se guarda: %s', async (_caso, u, url, estado) => {
    const r = await api(E.app, u, 'GET', url);
    expect(r.status).toBe(estado);
    expect(r.res.headers['cache-control']).toBe('no-store');
  });

  it('tampoco las imágenes', async () => {
    const r = await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}/imagenes/1`);
    expect(r.res.headers['cache-control']).toBe('no-store');
  });
});

// Agentes y servicios aún no entran (US3): se prueba el paso con una identidad puesta a mano.
describe('respuestas a un programa', () => {
  const Respuesta = z.object({ id: IdPublico, por: Autor, lineas: z.array(z.object({ cn: TextoPublico })) });
  const datos = { id: 'r1', por: 'Centinela', lineas: [{ cn: '570016' }], extra: 'Centinela' };

  async function pedir(ruta: { response?: Record<number, z.ZodType>; envia: unknown; estado?: number }) {
    const app = Fastify();
    app.setSerializerCompiler(
      ({ schema }) =>
        (d) =>
          JSON.stringify((schema as z.ZodType).parse(d)),
    );
    registrarErrores(app);
    registrarClientes(app, { db: E.h.db, clock: CLOCK });
    app.decorateRequest('usuario', null);
    app.addHook('onRequest', async (req) => {
      req.usuario = { id: 's', nombre: 'S', roles: [], mfa: false, tipo: 'servicio' };
    });
    app.get(
      '/api/x',
      { schema: { ...(ruta.response ? { response: ruta.response } : {}) } },
      async (_r, reply) => reply.status(ruta.estado ?? 200).send(ruta.envia),
    );
    const res = await app.inject({ method: 'GET', url: '/api/x' });
    await app.close();
    return res;
  }

  it('quita lo personal y lo dice en una cabecera', async () => {
    const res = await pedir({ response: { 200: Respuesta }, envia: datos });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: 'r1', lineas: [{ cn: '570016' }] });
    expect(res.headers['x-datos-omitidos']).toBe('personales');
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('sin nada que quitar, no hay cabecera; un error llega con su formato', async () => {
    const limpia = await pedir({ response: { 200: z.object({ id: IdPublico }) }, envia: { id: 'r1' } });
    expect(limpia.json()).toEqual({ id: 'r1' });
    expect(limpia.headers['x-datos-omitidos']).toBeUndefined();
    const error = { error: { code: 'NO_ENCONTRADO', mensaje: 'No existe', detalles: null } };
    expect((await pedir({ envia: error, estado: 404 })).json()).toEqual(error);
  });

  it.each([
    ['una operación sin respuesta descrita', { envia: datos }],
    ['una respuesta que no cumple su esquema', { response: { 200: Respuesta }, envia: { id: 'Centinela' } }],
    ['un fichero', { response: { 200: Respuesta }, envia: Buffer.from('Centinela') }],
    ['un texto', { response: { 200: Respuesta }, envia: 'Centinela' }],
  ])('no entrega %s', async (_caso, ruta) => {
    const res = await pedir(ruta);
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toMatch(CENTINELA);
  });

  it('sus lecturas no quedan como lecturas de una persona', async () => {
    await pedir({ response: { 200: Respuesta }, envia: datos });
    expect(await E.h.db.select().from(accesoApi).where(eq(accesoApi.persona, 's'))).toEqual([]);
  });
});
