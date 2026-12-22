import { defineConfig } from 'tsup';

// Empaqueta la API con los paquetes del workspace (exportan TypeScript fuente).
export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/^@mmx\//],
  // unzipper (vía exceljs) solo lo carga para leer ZIP de S3, que no se usa.
  external: ['@aws-sdk/client-s3'],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
