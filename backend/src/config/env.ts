import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Algorithm } from 'jsonwebtoken';
import { config } from 'dotenv';

function findRepoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(resolve(dir, '.env'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

const repoRoot = findRepoRoot();
const appEnv = process.env.APP_ENV ?? 'local';

config({ path: resolve(repoRoot, '.env') });
config({ path: resolve(repoRoot, `.env.${appEnv}`), override: true });
config({ path: resolve(repoRoot, '.env.local'), override: true });

export const env = {
  repoRoot,
  appEnv,
  // The Python service keeps `PORT` (3000). The gateway uses its own var so
  // both can read the same `.env` without fighting over the port.
  port: Number(process.env.BACKEND_PORT ?? 3001),
  host: process.env.BACKEND_HOST ?? '0.0.0.0',
  pythonUrl: process.env.PYTHON_URL ?? 'http://localhost:3000',
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    name: process.env.DB_NAME ?? 'mera',
    user: process.env.DB_USER ?? 'mera',
    password: process.env.DB_PASSWORD ?? '',
  },
  /**
   * Origins allowed to call the gateway from a browser. In production nginx
   * serves the client and proxies `/api`, so requests are same-origin and this
   * list is unused; it matters when the client points `VITE_API_URL` straight at
   * this port. The Python service allows `*`; an explicit list is used here
   * instead because a wildcard cannot be combined with credentials safely.
   */
  corsOrigins: (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0),
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  /** Provider settings for the agent runtime, mirroring `llmProvider.py`. */
  llm: {
    provider: process.env.LLM_PROVIDER ?? 'ollama',
    model: process.env.LLM_MODEL ?? 'mistral',
    openaiApiKey: process.env.OPENAI_API_KEY ?? '',
    geminiApiKey: process.env.GEMINI_API_KEY ?? '',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434/v1',
    ollamaApiKey: process.env.OLLAMA_API_KEY ?? 'ollama',
    vllmBaseUrl: process.env.VLLM_BASE_URL ?? 'http://localhost:8000/v1',
    vllmApiKey: process.env.VLLM_API_KEY ?? 'EMPTY',
  },
  /** Cloudflare R2, mirroring `server/modules/storage/r2Storage.py`. */
  r2: {
    enabled: ['1', 'true', 'yes', 'on'].includes((process.env.R2_ENABLED ?? 'false').toLowerCase()),
    bucket: process.env.R2_BUCKET_NAME ?? 'mera',
    endpoint: process.env.R2_ENDPOINT_URL ?? '',
    accountId: process.env.R2_ACCOUNT_ID ?? '',
    accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '',
    region: process.env.R2_REGION ?? 'auto',
  },
  jwt: {
    secret: process.env.JWT_SECRET ?? 'super-secret-key-change-this',
    algorithm: (process.env.JWT_ALGORITHM ?? 'HS256') as Algorithm,
    expiresMinutes: Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES ?? 1440),
  },
} as const;
