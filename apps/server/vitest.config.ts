import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Vite does not read `paths` from tsconfig, so the workspace aliases are
    // repeated here. tsc and esbuild pick them up from tsconfig.base.json.
    alias: {
      '@mera/types': fileURLToPath(new URL('../../packages/types/src', import.meta.url)),
      '@mera/config': fileURLToPath(new URL('../../packages/config/src', import.meta.url)),
      '@mera/db': fileURLToPath(new URL('../../packages/db/src', import.meta.url)),
      '@mera/auth': fileURLToPath(new URL('../../packages/auth/src', import.meta.url)),
      '@mera/trpc': fileURLToPath(new URL('../../packages/trpc/src', import.meta.url)),
      '@mera/model-catalog': fileURLToPath(
        new URL('../../packages/model-catalog/src', import.meta.url),
      ),
      '@mera/model-runtime': fileURLToPath(
        new URL('../../packages/model-runtime/src', import.meta.url),
      ),
      '@mera/agent-runtime': fileURLToPath(
        new URL('../../packages/agent-runtime/src', import.meta.url),
      ),
      '@mera/builtin-tools': fileURLToPath(
        new URL('../../packages/builtin-tools/src', import.meta.url),
      ),
      '@mera/tools': fileURLToPath(new URL('../../packages/tools/src', import.meta.url)),
      '@mera/tool-runtime': fileURLToPath(
        new URL('../../packages/tool-runtime/src', import.meta.url),
      ),
      '@mera/mcp': fileURLToPath(new URL('../../packages/mcp/src', import.meta.url)),
      '@mera/connectors': fileURLToPath(
        new URL('../../packages/connectors/src', import.meta.url),
      ),
      '@mera/prompts': fileURLToPath(new URL('../../packages/prompts/src', import.meta.url)),
      '@mera/observability': fileURLToPath(
        new URL('../../packages/observability/src', import.meta.url),
      ),
      '@mera/context': fileURLToPath(new URL('../../packages/context/src', import.meta.url)),
      '@mera/file': fileURLToPath(new URL('../../packages/file/src', import.meta.url)),
      '@mera/rag': fileURLToPath(new URL('../../packages/rag/src', import.meta.url)),
    },
  },
  test: {
    setupFiles: ['./src/testSetup.ts'],
  },
});
