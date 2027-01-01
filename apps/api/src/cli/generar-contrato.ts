import { loadConfig } from '@mmx/shared';
import { buildApp } from '../app';
import type { AppDeps } from '../deps';

/** Contrato OpenAPI a partir de las rutas, sin base de datos ni servicios (SPEC §7). */
export async function generarContrato() {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'pglite://memory',
    BLOB_CONNECTION_STRING: 'x',
    AUTH_MODE: 'dev',
  });
  const deps = {
    config,
    extractor: { proveedor: 'fake' },
    stock: { tipo: 'demo' },
    rules: { bundle: { version: '' } },
  } as unknown as AppDeps;
  const app = await buildApp({ deps, logger: false });
  await app.ready();
  const contrato = app.swagger();
  const rutas = app.rutasApi;
  await app.close();
  return { contrato, rutas };
}
