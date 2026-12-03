import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Vite does not read `paths` from tsconfig, so the shared alias is repeated
    // here. tsc and esbuild pick it up from tsconfig.json on their own.
    alias: {
      '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
    },
  },
  test: {
    setupFiles: ['./src/testSetup.ts'],
  },
});
