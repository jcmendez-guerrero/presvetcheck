import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { DomainError, textoError, type CodigoError } from '@mmx/shared';
import { buildApp } from '../src/app';
import { registrarErrores } from '../src/plugins/errores';
import { api, entorno } from './entorno';

/** Registro técnico del error 500 (specs/012): causa original sí, parámetros de la consulta (datos personales) no. */
/** Lanza `error` desde una ruta y devuelve la respuesta y lo que se escribió en el registro técnico. */
async function provocar(error: Error) {
  const lineas: string[] = [];
  const app = Fastify({ logger: { level: 'error', stream: { write: (l: string) => lineas.push(l) } } });
  registrarErrores(app);
  app.get('/falla', async () => {
    throw error;
  });
  const res = await app.inject({ method: 'GET', url: '/falla' });
  await app.close();
  return { res, log: lineas.join('') };
}

describe('error no controlado', () => {
  it('registra la causa de la base de datos sin los parámetros de la consulta y responde con el mensaje genérico', async () => {
    const causa = Object.assign(new Error('boom de driver'), { code: 'ERR_X', detail: 'Ana Pérez' });
    const { res, log } = await provocar(
      new Error('Failed query: select 1\nparams: Ana Pérez,600000000', { cause: causa }),
    );

    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: {
        code: 'ERROR_INTERNO',
        mensaje: 'Se ha producido un error. Inténtalo de nuevo.',
        detalles: null,
      },
    });
    expect(log).toContain('Failed query: select 1');
    expect(log).toContain('ERR_X');
    expect(log).toContain('boom de driver');
    expect(log).not.toContain('Ana');
    expect(log).not.toContain('600000000');
  });

  it('de un error de Postgres registra el código pero no su mensaje, que puede incluir el valor rechazado', async () => {
    const pg = Object.assign(new Error('invalid input syntax for type uuid: "Ana Pérez"'), {
      name: 'PostgresError',
      severity: 'ERROR',
      code: '22P02',
    });
    const { log } = await provocar(new Error('Failed query: select 1', { cause: pg }));

    expect(log).toContain('22P02');
    expect(log).toContain('PostgresError');
    expect(log).not.toContain('Ana');
  });

  it('no deja pasar los parámetros a la pila aunque el mensaje lleve símbolos especiales de reemplazo ($&)', async () => {
    const { log } = await provocar(new Error('Failed query: select $& from t\nparams: Ana Pérez'));

    expect(log).toContain('select $& from t');
    expect(log).not.toContain('Ana');
  });
});

describe('registro técnico de cada petición (specs/028, FR-028)', () => {
  it.each(['/api/conciliacion/tickets', '/api/no-existe'])(
    'guarda la dirección sin lo que se ha escrito en la búsqueda: %s',
    async (ruta) => {
      const E = await entorno();
      const lineas: string[] = [];
      const app = await buildApp({ deps: E.deps, logger: { write: (l) => lineas.push(l) } });
      await api(app, 'dev-empleado', 'GET', `${ruta}?search=Ana%20Inventada%20600000000`);
      await app.close();
      await E.app.close();
      const log = lineas.join('');
      expect(log).toContain(`"url":"${ruta}"`);
      expect(log).not.toMatch(/Ana|Inventada|600000000/);
    },
  );
});

describe('dirección mal escrita (specs/028, FR-002 y FR-028)', () => {
  it('responde con el formato de siempre y no repite lo escrito, tampoco en el registro', async () => {
    const E = await entorno();
    const lineas: string[] = [];
    const app = await buildApp({ deps: E.deps, logger: { write: (l) => lineas.push(l) } });
    const res = await app.inject('/api/recetas/%zz?q=Ana%20Inventada');
    await app.close();
    await E.app.close();
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      error: { code: 'VALIDACION', mensaje: textoError('VALIDACION'), detalles: null },
    });
    expect(lineas.join('')).not.toMatch(/Ana|Inventada/);
  });
});

describe('errores de agentes y servicios (specs/028)', () => {
  it.each<[CodigoError, number]>([
    ['IDEMPOTENCIA_OBLIGATORIA', 400],
    ['CLIENTE_NO_AUTORIZADO', 403],
    ['PERMISO_INSUFICIENTE', 403],
    ['ACTO_RESERVADO', 403],
    ['IDEMPOTENCIA_EN_CURSO', 409],
    ['VERSION_OBSOLETA', 412],
    ['IDEMPOTENCIA_DISTINTA', 422],
    ['DATO_PERSONAL_NO_ADMITIDO', 422],
    ['VERSION_OBLIGATORIA', 428],
    ['LIMITE_PETICIONES', 429],
  ])('%s → %i con mensaje en español', async (code, estado) => {
    const { res } = await provocar(new DomainError(code));
    expect(res.statusCode).toBe(estado);
    expect(res.json().error.code).toBe(code);
    expect(res.json().error.mensaje).not.toBe(code);
  });
});
