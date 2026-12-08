import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Vite does not read `paths` from tsconfig, so the workspace alias is
    // repeated here. tsc and esbuild pick it up from tsconfig.base.json.
    alias: {
      '@mera/types': fileURLToPath(new URL('../../packages/types/src', import.meta.url)),
    },
  },
  test: {
    setupFiles: ['./src/testSetup.ts'],
  },
});
