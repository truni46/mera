import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Mirrors tsconfig.base.json so tests resolve workspace packages without node_modules links.
    alias: {
      '@mera/tools': fileURLToPath(new URL('../tools/src', import.meta.url)),
      '@mera/config': fileURLToPath(new URL('../config/src', import.meta.url)),
    },
  },
});
