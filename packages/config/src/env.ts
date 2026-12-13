import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { expand } from 'dotenv-expand';
import { z } from 'zod';

function findRepoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(resolve(dir, '.env'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

const repoRoot = findRepoRoot();
const appEnv = process.env.APP_ENV ?? 'local';

// Loading order: base, then env override, then local. Later files win.
const parsed: Record<string, string> = {};
function loadFile(path: string, override: boolean): void {
  const result = loadEnv({ path, override });
  if (result.parsed) Object.assign(parsed, result.parsed);
}

loadFile(resolve(repoRoot, '.env'), false);
loadFile(resolve(repoRoot, `.env.${appEnv}`), true);
loadFile(resolve(repoRoot, '.env.local'), true);

// Expand `${VAR}` / `$VAR` references (e.g. `http://${DOMAIN}:5173`). Only keys that
// dotenv actually applied are expanded, so a real shell variable keeps precedence
// over the same key in `.env`.
const applied = Object.fromEntries(
  Object.entries(parsed).filter(([key, value]) => process.env[key] === value),
);
expand({ parsed: applied });

/** Positive relative duration jose's `setExpirationTime` accepts (e.g. `30s`, `5m`). */
const INTERNAL_JWT_EXPIRATION_PATTERN =
  /^\d+(?:\.\d+)? ?(?:seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)$/i;

const schema = z.object({
  APP_ENV: z.string().default('local'),
  BACKEND_PORT: z.coerce.number().default(3001),
  BACKEND_HOST: z.string().default('0.0.0.0'),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().default(''),

  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().default(5432),
  DB_NAME: z.string().default('mera'),
  DB_USER: z.string().default('mera'),
  DB_PASSWORD: z.string().default(''),

  LLM_PROVIDER: z.string().default('ollama'),
  LLM_MODEL: z.string().default('mistral'),
  OPENAI_API_KEY: z.string().default(''),
  GEMINI_API_KEY: z.string().default(''),
  OPENROUTER_API_KEY: z.string().default(''),
  OPENROUTER_BASE_URL: z.string().default('https://openrouter.ai/api/v1'),
  OLLAMA_BASE_URL: z.string().default('http://localhost:11434/v1'),
  OLLAMA_API_KEY: z.string().default('ollama'),
  VLLM_BASE_URL: z.string().default('http://localhost:8000/v1'),
  VLLM_API_KEY: z.string().default('EMPTY'),

  R2_ENABLED: z.string().default('false'),
  R2_BUCKET_NAME: z.string().default('mera'),
  R2_ENDPOINT_URL: z.string().default(''),
  R2_ACCOUNT_ID: z.string().default(''),
  R2_ACCESS_KEY_ID: z.string().default(''),
  R2_SECRET_ACCESS_KEY: z.string().default(''),
  R2_REGION: z.string().default('auto'),

  // Embedding provider. `generic` speaks the OpenAI `/embeddings` contract, so it
  // also covers OpenRouter, vLLM, Ollama's OpenAI shim and most self-hosted servers.
  EMBEDDING_PROVIDER: z.string().default('generic'),
  EMBEDDING_BASE_URL: z.string().default(''),
  EMBEDDING_API_KEY: z.string().default(''),
  EMBEDDING_MODEL: z.string().default(''),
  EMBEDDING_DIM: z.coerce.number().default(1024),
  EMBEDDING_BATCH_SIZE: z.coerce.number().default(8),
  EMBEDDING_CONCURRENCY: z.coerce.number().default(2),

  // Knowledge chunking (characters) and the hard cap for a single parsed file.
  FILE_CHUNK_SIZE: z.coerce.number().default(1200),
  FILE_CHUNK_OVERLAP: z.coerce.number().default(100),
  MAX_FILE_PARSE_SIZE: z.coerce.number().default(50 * 1024 * 1024),
  UPLOAD_MAX_FILE_SIZE: z.coerce.number().default(50 * 1024 * 1024),
  UPLOAD_MAX_FILES: z.coerce.number().default(20),

  // Optional: Better Auth falls back to BETTER_AUTH_SECRET or a generated dev
  // secret when it is unset, mirroring LobeHub. Set a strong value in production.
  AUTH_SECRET: z.string().optional(),
  // Encrypts user-supplied provider keys at rest. Falls back to AUTH_SECRET /
  // JWKS_KEY so an existing deployment can enable BYOK without new config.
  BYOK_SECRET: z.string().optional(),
  AUTH_BASE_URL: z.string().default('http://localhost:3001'),

  // Internal service JWT (RS256 JWKS) used to authenticate the async router, kept
  // separate from the session secret. Generate a key with `pnpm gen:jwk`.
  JWKS_KEY: z.string().optional(),
  INTERNAL_JWT_EXPIRATION: z
    .string()
    .regex(
      INTERNAL_JWT_EXPIRATION_PATTERN,
      'INTERNAL_JWT_EXPIRATION needs a positive duration with a unit, e.g. "15s" or "1m"',
    )
    .default('30s'),

  // Base URL the server uses to call its own async router; defaults to AUTH_BASE_URL.
  INTERNAL_APP_URL: z.string().default(''),
});

const raw = schema.parse(process.env);

const truthy = (value: string) => ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());

/** Parsed, fail-fast process environment. Only place that reads `process.env`. */
export const env = {
  repoRoot,
  appEnv,
  port: raw.BACKEND_PORT,
  host: raw.BACKEND_HOST,
  frontendUrl: raw.FRONTEND_URL,
  corsOrigins: raw.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0),
  db: {
    host: raw.DB_HOST,
    port: raw.DB_PORT,
    name: raw.DB_NAME,
    user: raw.DB_USER,
    password: raw.DB_PASSWORD,
  },
  llm: {
    provider: raw.LLM_PROVIDER,
    model: raw.LLM_MODEL,
    openaiApiKey: raw.OPENAI_API_KEY,
    geminiApiKey: raw.GEMINI_API_KEY,
    openrouterApiKey: raw.OPENROUTER_API_KEY,
    openrouterBaseUrl: raw.OPENROUTER_BASE_URL,
    ollamaBaseUrl: raw.OLLAMA_BASE_URL,
    ollamaApiKey: raw.OLLAMA_API_KEY,
    vllmBaseUrl: raw.VLLM_BASE_URL,
    vllmApiKey: raw.VLLM_API_KEY,
  },
  r2: {
    enabled: truthy(raw.R2_ENABLED),
    bucket: raw.R2_BUCKET_NAME,
    endpoint: raw.R2_ENDPOINT_URL,
    accountId: raw.R2_ACCOUNT_ID,
    accessKeyId: raw.R2_ACCESS_KEY_ID,
    secretAccessKey: raw.R2_SECRET_ACCESS_KEY,
    region: raw.R2_REGION,
  },
  embedding: {
    provider: raw.EMBEDDING_PROVIDER,
    baseUrl: raw.EMBEDDING_BASE_URL,
    apiKey: raw.EMBEDDING_API_KEY,
    model: raw.EMBEDDING_MODEL,
    dim: raw.EMBEDDING_DIM,
    batchSize: raw.EMBEDDING_BATCH_SIZE,
    concurrency: raw.EMBEDDING_CONCURRENCY,
  },
  chunk: {
    size: raw.FILE_CHUNK_SIZE,
    overlap: raw.FILE_CHUNK_OVERLAP,
  },
  uploads: {
    maxFileSize: raw.UPLOAD_MAX_FILE_SIZE,
    maxFiles: raw.UPLOAD_MAX_FILES,
    maxParseSize: raw.MAX_FILE_PARSE_SIZE,
  },
  auth: {
    secret: raw.AUTH_SECRET,
    baseUrl: raw.AUTH_BASE_URL,
    jwksKey: raw.JWKS_KEY,
    internalJwtExpiration: raw.INTERNAL_JWT_EXPIRATION,
  },
  security: {
    byokSecret: raw.BYOK_SECRET ?? raw.AUTH_SECRET ?? raw.JWKS_KEY ?? '',
  },
  internal: {
    appUrl: (raw.INTERNAL_APP_URL || raw.AUTH_BASE_URL).replace(/\/+$/, ''),
  },
} as const;
