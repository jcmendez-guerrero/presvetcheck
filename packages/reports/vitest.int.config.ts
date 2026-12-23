import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.int.test.ts'],
    testTimeout: 180_000,
    hookTimeout: 180_000,
    // Dos ficheros miden velocidad: a la vez se medirían el uno al otro.
    fileParallelism: false,
  },
});
