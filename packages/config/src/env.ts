import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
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
loadEnv({ path: resolve(repoRoot, '.env') });
loadEnv({ path: resolve(repoRoot, `.env.${appEnv}`), override: true });
loadEnv({ path: resolve(repoRoot, '.env.local'), override: true });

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

  AUTH_SECRET: z.string().default('super-secret-key-change-this'),
  AUTH_BASE_URL: z.string().default('http://localhost:3001'),

  // Server-to-server calls to the internal async router. The token defaults to
  // AUTH_SECRET; the URL defaults to AUTH_BASE_URL.
  INTERNAL_API_TOKEN: z.string().default(''),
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
  },
  internal: {
    appUrl: (raw.INTERNAL_APP_URL || raw.AUTH_BASE_URL).replace(/\/+$/, ''),
    token: raw.INTERNAL_API_TOKEN || raw.AUTH_SECRET,
  },
} as const;
