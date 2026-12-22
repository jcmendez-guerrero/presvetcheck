import { defineConfig, devices } from '@playwright/test';

const NODE = process.execPath;
/** Pruebas que miden tiempos: criterio SC-003 de specs/022. */
const RENDIMIENTO = /\(SC-003\)/;

/** Test de humo de la UI (SPEC §12.1.8, AGENTS.md): API con EXTRACTOR=fake y PGlite, sin Docker. */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: 'http://localhost:5174',
    viewport: { width: 1024, height: 768 },
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'tablet',
      grepInvert: RENDIMIENTO,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 } },
    },
    {
      // Los tiempos se miden con la aplicación compilada, como en producción, y sin grabar la traza: la grabación copia
      // toda la página en cada paso y, con miles de filas, sumaba un tercio del tiempo medido.
      name: 'rendimiento',
      grep: RENDIMIENTO,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1024, height: 768 },
        baseURL: 'http://localhost:5175',
        trace: 'off',
        serviceWorkers: 'block',
      },
    },
  ],
  webServer: [
    {
      // CIMAVet simulado: las pruebas no llaman al servicio real (AGENTS.md). Responde 404 y la app usa los datos
      // del Nomenclátor; si el real no contesta, cada evaluación puede esperar más de 40 s.
      command: `${NODE} -e "require('http').createServer((_, r) => r.writeHead(404).end()).listen(3102, '127.0.0.1')"`,
      port: 3102,
      reuseExistingServer: false,
    },
    {
      command: `${NODE} ../../node_modules/tsx/dist/cli.mjs ../api/src/main.ts`,
      url: 'http://localhost:3101/api/ready',
      timeout: 120_000,
      reuseExistingServer: false,
      // Clave de cifrado de columnas solo de desarrollo (la misma de .env.example): sin ella la API no arranca en la CI,
      // donde no hay .env.
      env: {
        DEV_BOOTSTRAP: '1',
        DATABASE_URL: 'pglite://memory',
        BLOB_CONNECTION_STRING: 'memory',
        AUTH_MODE: 'dev',
        EXTRACTOR: 'fake',
        ASSISTANT: 'fake',
        CIMAVET_BASE_URL: 'http://127.0.0.1:3102/',
        // Alta manual de recetas activada para su prueba (specs/011); por defecto está desactivada.
        MANUAL_PRESCRIPTION_ENTRY: 'enabled',
        // Modo formación activado para la prueba del lote propuesto (specs/021); por defecto está desactivado.
        RETROSPECTIVE_DISPENSATION_MODE: 'enabled',
        PORT: '3101',
        LOG_LEVEL: 'warn',
        NODE_ENV: 'development',
        COLUMN_ENCRYPTION_KEY: 'ZGV2LWtleS1ub3QtZm9yLXByb2R1Y3Rpb24tMzJiISE=',
      },
    },
    {
      command: `${NODE} node_modules/vite/bin/vite.js --port 5174 --strictPort`,
      url: 'http://localhost:5174',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { VITE_API_PROXY: 'http://localhost:3101' },
    },
    {
      command: `${NODE} node_modules/vite/bin/vite.js build && ${NODE} node_modules/vite/bin/vite.js preview --port 5175 --strictPort`,
      url: 'http://localhost:5175',
      timeout: 120_000,
      reuseExistingServer: false,
      env: { VITE_API_PROXY: 'http://localhost:3101' },
    },
  ],
});
