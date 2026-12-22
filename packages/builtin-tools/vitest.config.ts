import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@mera/tools': fileURLToPath(new URL('../tools/src', import.meta.url)),
      '@mera/types': fileURLToPath(new URL('../types/src', import.meta.url)),
    },
  },
});
