import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import type { Algorithm } from 'jsonwebtoken';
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

  JWT_SECRET: z.string().default('super-secret-key-change-this'),
  JWT_ALGORITHM: z.string().default('HS256'),
  ACCESS_TOKEN_EXPIRE_MINUTES: z.coerce.number().default(1440),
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
  jwt: {
    secret: raw.JWT_SECRET,
    algorithm: raw.JWT_ALGORITHM as Algorithm,
    expiresMinutes: raw.ACCESS_TOKEN_EXPIRE_MINUTES,
  },
} as const;
