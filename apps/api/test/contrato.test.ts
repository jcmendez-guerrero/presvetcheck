import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import { z } from 'zod';
import { CODIGOS_ERROR, FechaHora, type CodigoError } from '@mmx/shared';
import { serializerCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { ABIERTAS } from '../src/acceso';
import { generarContrato } from '../src/cli/generar-contrato';
import { buildApp } from '../src/app';
import { serializadorEstricto } from '../src/contrato';
import { estadoHttp, registrarErrores } from '../src/plugins/errores';
import { entorno } from './entorno';
import { SIN_DESCRIBIR } from './sin-describir';

describe('respuestas con campos sin describir (specs/028, FR-003)', () => {
  const Respuesta = z.object({
    cn: z.string(),
    lineas: z.array(z.object({ lote: z.string() })),
    creada: FechaHora,
  });
  const pedir = async (estricto: boolean, extra: { raiz?: object; linea?: object } = {}) => {
    const app = Fastify().withTypeProvider<ZodTypeProvider>();
    app.setSerializerCompiler(estricto ? serializadorEstricto : serializerCompiler);
    registrarErrores(app);
    app.get('/x', { schema: { response: { 200: Respuesta } } }, async () => ({
      cn: '570016',
      lineas: [{ lote: 'A' }, { lote: 'B', ...extra.linea }],
      creada: new Date(0),
      ...extra.raiz,
    }));
    return app.inject('/x');
  };
  const bien = { cn: '570016', lineas: [{ lote: 'A' }, { lote: 'B' }], creada: '1970-01-01T00:00:00.000Z' };

  it.each([
    ['en la raíz', { raiz: { nombre: 'Ana Pérez' } }, 'nombre'],
    ['dentro de una lista', { linea: { nombre: 'Ana Pérez' } }, 'lineas.1.nombre'],
  ])('las pruebas fallan y dicen el campo, no el valor: %s', async (_caso, extra, campo) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await pedir(true, extra);
    const avisos = error.mock.calls.flat().join();
    error.mockRestore();
    expect(res.statusCode).toBe(500);
    expect(avisos).toContain(`«${campo}»`);
    expect(avisos + res.body).not.toContain('Ana');
    // En producción se quita el campo y la persona sigue trabajando.
    const prod = await pedir(false, extra);
    expect(prod.statusCode).toBe(200);
    expect(prod.json()).toEqual(bien);
  });

  it('una respuesta bien descrita pasa, con sus campos opcionales sin valor', async () => {
    const res = await pedir(true, { raiz: { otro: undefined } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(bien);
  });
});

describe('qué serializador usa la app (specs/028, FR-003)', () => {
  // Las pruebas de Playwright arrancan la API en `development`: ahí también tiene que fallar.
  it.each([
    ['test', 500],
    ['development', 500],
    ['production', 200],
  ] as const)('con NODE_ENV=%s un campo sin describir da %i', async (NODE_ENV, estado) => {
    const E = await entorno();
    const app = await buildApp({
      deps: { ...E.deps, config: { ...E.deps.config, NODE_ENV, AUTH_MODE: 'entra' } },
      logger: false,
    });
    app.get(
      '/api/health/prueba',
      { schema: { response: { 200: z.object({ a: z.string() }) } } },
      async () => ({ a: '1', b: '2' }),
    );
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await app.inject('/api/health/prueba');
    error.mockRestore();
    expect(res.statusCode).toBe(estado);
    if (estado === 200) expect(res.json()).toEqual({ a: '1' });
    await app.close();
    await E.app.close();
  });
});

interface Operacion {
  id: string;
  operationId?: string;
  summary?: string;
  deprecated?: boolean;
  security?: object[];
  'x-roles'?: string[];
  'x-sunset'?: string;
  'x-errores'?: string[];
  'x-area'?: string;
  'x-modo'?: string;
  responses: Record<string, { description?: string; content?: object }>;
}

describe('contrato OpenAPI (specs/028, US1)', () => {
  let g: Awaited<ReturnType<typeof generarContrato>>;
  let ops: Operacion[];
  beforeAll(async () => {
    g = await generarContrato();
    ops = Object.entries(g.contrato.paths ?? {}).flatMap(([url, metodos]) =>
      Object.entries(metodos as Record<string, Operacion>).map(([m, op]) => ({
        ...op,
        id: `${m.toUpperCase()} ${url}`,
      })),
    );
  });
  const las = (falla: (o: Operacion) => boolean) => ops.filter(falla).map((o) => o.id);

  it('cada operación tiene identificador único y resumen', () => {
    expect(ops.length).toBeGreaterThan(125);
    expect(las((o) => !o.operationId || !o.summary)).toEqual([]);
    expect(new Set(ops.map((o) => o.operationId)).size).toBe(ops.length);
  });

  it('cada operación dice quién puede usarla y qué errores da', () => {
    const conCodigo = (o: Operacion) => JSON.stringify(o.security) === '[{"movil":[]}]';
    const publica = (o: Operacion) => o.security?.length === 0;
    expect(las(publica)).toEqual(['GET /api/health', 'GET /api/ready', 'GET /api/config/publica']);
    expect(las(conCodigo).every((id) => id.includes(' /api/movil/m/'))).toBe(true);
    expect(las((o) => !o['x-roles'] && !publica(o) && !conCodigo(o))).toEqual([]);
    expect(las((o) => !o.responses.default || (!publica(o) && !o.responses['401']))).toEqual([]);
    expect(las((o) => !!o['x-roles']?.length && !o.responses['403'])).toEqual([]);
  });

  it('los códigos de error propios de cada operación existen y salen en la respuesta de su estado', () => {
    const conErrores = ops.filter((o) => o['x-errores']);
    expect(conErrores.map((o) => o.id)).toContain('GET /api/venta/comprobar');
    expect(
      las((o) =>
        (o['x-errores'] ?? []).some(
          (c) =>
            !CODIGOS_ERROR.includes(c as CodigoError) ||
            !o.responses[estadoHttp(c as CodigoError)]?.description?.includes(`\`${c}\``),
        ),
      ),
    ).toEqual([]);
  });

  it('las operaciones sin respuesta descrita son exactamente las de la lista, que solo puede menguar', () => {
    const sin = las(
      (o) =>
        !Object.entries(o.responses).some(
          ([c, r]) => c.startsWith('2') && r.description !== 'Default Response',
        ),
    );
    expect(sin.sort()).toEqual([...SIN_DESCRIBIR].sort());
  });

  it('dice qué está abierto a programas, y el resto es solo para personas', () => {
    const conArea = ops.filter((o) => o['x-area'] || o['x-modo']);
    expect(
      conArea.map((o) => `${o['x-area']}:${o['x-modo']} ${o.id.replace(/\{(\w+)\}/g, ':$1')}`).sort(),
    ).toEqual([...ABIERTAS].map(([k, a]) => `${a.area}:${a.modo} ${k}`).sort());
  });

  it('marca los datos personales, y en lo abierto a programas no los exige', () => {
    const texto = JSON.stringify(g.contrato);
    expect(texto).not.toMatch(/"personal":(false|")/);
    expect(new Set(texto.match(/"x-personal":[^,}]+/g))).toEqual(
      new Set(['titular', 'profesional', 'libre'].map((m) => `"x-personal":"${m}"`)),
    );

    const exigidos: string[] = [];
    const mirar = (n: unknown, ruta: string) => {
      if (!n || typeof n !== 'object') return;
      const { required, properties } = n as { required?: unknown; properties?: Record<string, object> };
      if (Array.isArray(required) && properties)
        for (const c of required as string[])
          if ('x-personal' in properties[c]!) exigidos.push(`${ruta}.${c}`);
      for (const [k, v] of Object.entries(n)) mirar(v, `${ruta}.${k}`);
    };
    for (const o of ops.filter((x) => x['x-area'])) mirar(o.responses, o.id);
    expect(exigidos).toEqual([]);
  });

  it('una operación que se retira dice cuándo', () => {
    expect(las((o) => !!o.deprecated && !/^\d{4}-\d{2}-\d{2}$/.test(o['x-sunset'] ?? ''))).toEqual([]);
  });

  it('ninguna ruta queda fuera del contrato, salvo la que lo sirve', () => {
    const ids = new Set(ops.map((o) => o.id));
    const fuera = g.rutas
      .map((r) => `${r.metodo} ${r.url.replace(/:(\w+)/g, '{$1}')}`)
      .filter((id) => !ids.has(id));
    expect(fuera).toEqual(['GET /api/openapi.json']);
  });

  it('no lleva identificadores reales', () => {
    // Las expresiones de validación de uuid sí contienen uuid de ejemplo.
    const texto = JSON.stringify(g.contrato, (k, v) => (k === 'pattern' ? undefined : (v as unknown)));
    expect(texto).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(texto.match(/login\.microsoftonline\.com\/[^/]+/g)).toEqual(
      Array(2).fill('login.microsoftonline.com/{tenant}'),
    );
  });

  it('apps/api/openapi.json está al día (pnpm --filter @mmx/api openapi)', () => {
    const versionado = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../openapi.json'), 'utf8'),
    ) as unknown;
    expect(JSON.parse(JSON.stringify(g.contrato))).toEqual(versionado);
  });
});
