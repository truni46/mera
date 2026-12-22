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
  ADMIN_FRONTEND_URL: z.string().default('http://localhost:5174'),
  // Comma-separated emails allowed into the admin console even without a DB role.
  ADMIN_EMAILS: z.string().default(''),
  CORS_ORIGINS: z.string().default(''),

  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().default(5432),
  DB_NAME: z.string().default('mera'),
  DB_USER: z.string().default('mera'),
  DB_PASSWORD: z.string().default(''),

  // Default provider/model offered first in the composer. Provider API keys are
  // never read from the environment: every key comes from Settings > Providers.
  LLM_PROVIDER: z.string().default('ollama'),
  LLM_MODEL: z.string().default('mistral'),
  OPENROUTER_BASE_URL: z.string().default('https://openrouter.ai/api/v1'),
  OLLAMA_BASE_URL: z.string().default('http://localhost:11434/v1'),
  VLLM_BASE_URL: z.string().default('http://localhost:8000/v1'),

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

  // Public server URL used for OAuth redirects; falls back to AUTH_BASE_URL.
  APP_URL: z.string().default(''),

  // Deployment-default OAuth clients (optional); users may override per provider.
  GOOGLE_OAUTH_CLIENT_ID: z.string().default(''),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().default(''),
  JIRA_OAUTH_CLIENT_ID: z.string().default(''),
  JIRA_OAUTH_CLIENT_SECRET: z.string().default(''),

  // MCP client + marketplace (Official MCP Registry; no key required).
  MCP_REGISTRY_URL: z.string().default('https://registry.modelcontextprotocol.io/v0.1'),
  MCP_REGISTRY_API_KEY: z.string().default(''),
  MARKETPLACE_SYNC_ON_STARTUP: z.string().default('true'),
  MARKETPLACE_SYNC_INTERVAL_HOURS: z.coerce.number().default(6),
  MCP_CONNECT_TIMEOUT_MS: z.coerce.number().default(15_000),
  MCP_TOOL_TIMEOUT_MS: z.coerce.number().default(60_000),
  MCP_MAX_OUTPUT_BYTES: z.coerce.number().default(1_048_576),
  MCP_SESSION_IDLE_TTL_MS: z.coerce.number().default(300_000),
  MCP_ALLOW_PRIVATE_NETWORK: z.string().default('false'),
  MCP_STDIO_ENABLED: z.string().default('false'),
  MCP_STDIO_ALLOWED_COMMANDS: z.string().default('npx,uvx,node,docker,bunx'),
  MCP_STDIO_IDLE_TTL_MS: z.coerce.number().default(300_000),
  MCP_STDIO_MAX_PROCESSES: z.coerce.number().default(2),

  // Builtin filesystem tools, sandboxed under WORKSPACE_ROOT/<userId>.
  BUILTIN_FS_ENABLED: z.string().default('true'),
  WORKSPACE_ROOT: z.string().default('./data/workspaces'),
  FS_MAX_READ_BYTES: z.coerce.number().default(262_144),
  FS_MAX_WRITE_BYTES: z.coerce.number().default(1_048_576),
  FS_MAX_GREP_MATCHES: z.coerce.number().default(200),
  FS_MAX_LIST_ENTRIES: z.coerce.number().default(500),
  FS_WRITE_APPROVAL: z.string().default('true'),

  // Observability is opt-in and metadata-only. Prompt/completion content is
  // never captured. OTLP endpoints point at the local collector.
  ENABLE_TELEMETRY: z.string().default('false'),
  OTEL_SERVICE_NAME: z.string().default('mera-server'),
  OTEL_SERVICE_VERSION: z.string().default('1.0.0'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().default('http://localhost:4318'),
  OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: z.string().default(''),
  OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: z.string().default(''),
  OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: z.string().default(''),
  OTEL_EXPORTER_OTLP_HEADERS: z.string().default(''),
  OTEL_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(1),
  OTEL_TRACES_ENABLED: z.string().default('true'),
  OTEL_METRICS_ENABLED: z.string().default('true'),
  OTEL_LOGS_ENABLED: z.string().default('true'),
});

const raw = schema.parse(process.env);

const truthy = (value: string) => ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());

/** Parses the OTLP `key=value,key2=value2` header format without logging values. */
function parseOtlpHeaders(value: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const entry of value.split(',')) {
    const separator = entry.indexOf('=');
    if (separator <= 0) continue;
    const key = entry.slice(0, separator).trim();
    if (key === '') continue;
    const rawValue = entry.slice(separator + 1).trim();
    try {
      headers[key] = decodeURIComponent(rawValue);
    } catch {
      headers[key] = rawValue;
    }
  }
  return headers;
}

function signalEndpoint(base: string, explicit: string, path: string): string {
  if (explicit !== '') return explicit;
  return `${base.replace(/\/+$/, '')}${path}`;
}

/** Parsed, fail-fast process environment. Only place that reads `process.env`. */
export const env = {
  repoRoot,
  appEnv,
  port: raw.BACKEND_PORT,
  host: raw.BACKEND_HOST,
  frontendUrl: raw.FRONTEND_URL,
  admin: {
    frontendUrl: raw.ADMIN_FRONTEND_URL.replace(/\/+$/, ''),
    emails: raw.ADMIN_EMAILS.split(',')
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email.length > 0),
  },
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
    openrouterBaseUrl: raw.OPENROUTER_BASE_URL,
    ollamaBaseUrl: raw.OLLAMA_BASE_URL,
    vllmBaseUrl: raw.VLLM_BASE_URL,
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
  connectors: {
    appUrl: (raw.APP_URL || raw.AUTH_BASE_URL).replace(/\/+$/, ''),
    redirectUri: `${(raw.APP_URL || raw.AUTH_BASE_URL).replace(/\/+$/, '')}/webapi/connectors/oauth/callback`,
    oauth: {
      google: { clientId: raw.GOOGLE_OAUTH_CLIENT_ID, clientSecret: raw.GOOGLE_OAUTH_CLIENT_SECRET },
      jira: { clientId: raw.JIRA_OAUTH_CLIENT_ID, clientSecret: raw.JIRA_OAUTH_CLIENT_SECRET },
    },
  },
  mcp: {
    registryUrl: raw.MCP_REGISTRY_URL.replace(/\/+$/, ''),
    registryApiKey: raw.MCP_REGISTRY_API_KEY,
    syncOnStartup: truthy(raw.MARKETPLACE_SYNC_ON_STARTUP),
    syncIntervalHours: raw.MARKETPLACE_SYNC_INTERVAL_HOURS,
    connectTimeoutMs: raw.MCP_CONNECT_TIMEOUT_MS,
    toolTimeoutMs: raw.MCP_TOOL_TIMEOUT_MS,
    maxOutputBytes: raw.MCP_MAX_OUTPUT_BYTES,
    sessionIdleTtlMs: raw.MCP_SESSION_IDLE_TTL_MS,
    allowPrivateNetwork: truthy(raw.MCP_ALLOW_PRIVATE_NETWORK),
    stdio: {
      enabled: truthy(raw.MCP_STDIO_ENABLED),
      allowedCommands: raw.MCP_STDIO_ALLOWED_COMMANDS.split(',')
        .map((command) => command.trim())
        .filter((command) => command.length > 0),
      idleTtlMs: raw.MCP_STDIO_IDLE_TTL_MS,
      maxProcesses: raw.MCP_STDIO_MAX_PROCESSES,
    },
  },
  filesystem: {
    enabled: truthy(raw.BUILTIN_FS_ENABLED),
    workspaceRoot: raw.WORKSPACE_ROOT,
    maxReadBytes: raw.FS_MAX_READ_BYTES,
    maxWriteBytes: raw.FS_MAX_WRITE_BYTES,
    maxGrepMatches: raw.FS_MAX_GREP_MATCHES,
    maxListEntries: raw.FS_MAX_LIST_ENTRIES,
    writeApproval: truthy(raw.FS_WRITE_APPROVAL),
  },
  observability: {
    enabled: truthy(raw.ENABLE_TELEMETRY),
    service: {
      name: raw.OTEL_SERVICE_NAME,
      version: raw.OTEL_SERVICE_VERSION,
      environment: appEnv,
    },
    signals: {
      traces: truthy(raw.OTEL_TRACES_ENABLED),
      metrics: truthy(raw.OTEL_METRICS_ENABLED),
      logs: truthy(raw.OTEL_LOGS_ENABLED),
    },
    endpoints: {
      traces: signalEndpoint(
        raw.OTEL_EXPORTER_OTLP_ENDPOINT,
        raw.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
        '/v1/traces',
      ),
      metrics: signalEndpoint(
        raw.OTEL_EXPORTER_OTLP_ENDPOINT,
        raw.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT,
        '/v1/metrics',
      ),
      logs: signalEndpoint(
        raw.OTEL_EXPORTER_OTLP_ENDPOINT,
        raw.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT,
        '/v1/logs',
      ),
    },
    headers: parseOtlpHeaders(raw.OTEL_EXPORTER_OTLP_HEADERS),
    sampleRatio: raw.OTEL_TRACES_SAMPLE_RATE,
  },
} as const;
