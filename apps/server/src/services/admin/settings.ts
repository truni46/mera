import { env, logger } from '@mera/config';
import {
  deleteSystemSettings,
  listSystemSettings,
  upsertSystemSetting,
  type Database,
} from '@mera/db';
import { ApiError } from '../../common/errors';
import { decryptSecret, encryptSecret } from '../../common/crypto';

export type AdminSettingType = 'string' | 'url' | 'enum' | 'number' | 'boolean' | 'list' | 'secret';

export interface AdminSettingGroup {
  id: string;
  label: string;
  description: string;
}

export const ADMIN_SETTING_GROUPS: AdminSettingGroup[] = [
  {
    id: 'llm',
    label: 'Language models',
    description: 'Default chat provider/model and compatible endpoints.',
  },
  {
    id: 'embedding',
    label: 'Embeddings',
    description: 'Provider, model and batching for knowledge embeddings.',
  },
  {
    id: 'knowledge',
    label: 'Uploads & chunking',
    description: 'Upload limits and document chunking parameters.',
  },
  {
    id: 'connectors',
    label: 'Connectors & OAuth',
    description: 'Deployment OAuth clients for Google Workspace and Jira.',
  },
  {
    id: 'mcp',
    label: 'MCP & marketplace',
    description: 'Registry sync and MCP client runtime limits.',
  },
  {
    id: 'filesystem',
    label: 'Filesystem tools',
    description: 'Sandbox root and limits for builtin filesystem tools.',
  },
  {
    id: 'storage',
    label: 'Object storage',
    description: 'R2 storage backend (restart required).',
  },
  {
    id: 'observability',
    label: 'Observability',
    description: 'OTLP telemetry export settings (restart required).',
  },
];

export interface AdminSettingView {
  key: string;
  group: string;
  label: string;
  description: string;
  type: AdminSettingType;
  secret: boolean;
  restartRequired: boolean;
  options?: readonly string[];
  min?: number;
  max?: number;
  integer?: boolean;
  value: unknown;
  hasValue: boolean;
  maskedValue?: string;
  source: 'env' | 'database';
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface AdminSettingsResult {
  groups: typeof ADMIN_SETTING_GROUPS;
  settings: AdminSettingView[];
}

interface SettingSpec {
  key: string;
  group: string;
  label: string;
  description: string;
  type: AdminSettingType;
  restartRequired: boolean;
  options?: readonly string[];
  min?: number;
  max?: number;
  integer?: boolean;
  base: () => unknown;
  apply: (value: unknown) => void;
}

type SettingSpecBase = Omit<
  SettingSpec,
  'type' | 'apply' | 'base' | 'description' | 'restartRequired'
> & {
  description?: string;
  restartRequired?: boolean;
};

interface MutableEnv {
  llm: {
    provider: string;
    model: string;
    openrouterBaseUrl: string;
    ollamaBaseUrl: string;
    vllmBaseUrl: string;
  };
  embedding: {
    provider: string;
    baseUrl: string;
    apiKey: string;
    model: string;
    dim: number;
    batchSize: number;
    concurrency: number;
  };
  chunk: { size: number; overlap: number };
  uploads: { maxFileSize: number; maxFiles: number; maxParseSize: number };
  connectors: {
    appUrl: string;
    redirectUri: string;
    oauth: {
      google: { clientId: string; clientSecret: string };
      jira: { clientId: string; clientSecret: string };
    };
  };
  mcp: {
    registryUrl: string;
    registryApiKey: string;
    syncOnStartup: boolean;
    syncIntervalHours: number;
    connectTimeoutMs: number;
    toolTimeoutMs: number;
    maxOutputBytes: number;
    sessionIdleTtlMs: number;
    allowPrivateNetwork: boolean;
    stdio: {
      enabled: boolean;
      allowedCommands: string[];
      idleTtlMs: number;
      maxProcesses: number;
    };
  };
  filesystem: {
    enabled: boolean;
    workspaceRoot: string;
    maxReadBytes: number;
    maxWriteBytes: number;
    maxGrepMatches: number;
    maxListEntries: number;
    writeApproval: boolean;
  };
  r2: {
    enabled: boolean;
    bucket: string;
    endpoint: string;
    accountId: string;
    accessKeyId: string;
    secretAccessKey: string;
    region: string;
  };
  observability: {
    enabled: boolean;
    service: { name: string; version: string; environment: string };
    signals: { traces: boolean; metrics: boolean; logs: boolean };
    endpoints: { traces: string; metrics: string; logs: string };
    headers: Record<string, string>;
    sampleRatio: number;
  };
}

const mutableEnv = env as unknown as MutableEnv;

/** Snapshot of the env-derived defaults taken before any DB override is applied. */
const BASE = {
  llm: { ...env.llm },
  embedding: { ...env.embedding },
  chunk: { ...env.chunk },
  uploads: { ...env.uploads },
  connectors: {
    appUrl: env.connectors.appUrl,
    redirectUri: env.connectors.redirectUri,
    oauth: {
      google: { ...env.connectors.oauth.google },
      jira: { ...env.connectors.oauth.jira },
    },
  },
  mcp: {
    ...env.mcp,
    stdio: { ...env.mcp.stdio, allowedCommands: [...env.mcp.stdio.allowedCommands] },
  },
  filesystem: { ...env.filesystem },
  r2: { ...env.r2 },
  observability: {
    enabled: env.observability.enabled,
    service: { ...env.observability.service },
    signals: { ...env.observability.signals },
    endpoints: { ...env.observability.endpoints },
    headers: { ...env.observability.headers },
    sampleRatio: env.observability.sampleRatio,
  },
};

const headerText = (headers: Record<string, string>): string =>
  Object.entries(headers)
    .map(([key, value]) => `${key}=${value}`)
    .join(',');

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

const stringSpec = (
  spec: SettingSpecBase & {
    type?: 'string' | 'url' | 'enum';
    base: () => string;
    apply: (value: string) => void;
  },
): SettingSpec => ({
  ...spec,
  type: spec.type ?? 'string',
  description: spec.description ?? '',
  restartRequired: spec.restartRequired ?? false,
  apply: (value) => spec.apply(value as string),
});

const numberSpec = (
  spec: SettingSpecBase & {
    base: () => number;
    apply: (value: number) => void;
  },
): SettingSpec => ({
  ...spec,
  type: 'number',
  description: spec.description ?? '',
  restartRequired: spec.restartRequired ?? false,
  apply: (value) => spec.apply(value as number),
});

const boolSpec = (
  spec: SettingSpecBase & {
    base: () => boolean;
    apply: (value: boolean) => void;
  },
): SettingSpec => ({
  ...spec,
  type: 'boolean',
  description: spec.description ?? '',
  restartRequired: spec.restartRequired ?? false,
  apply: (value) => spec.apply(value as boolean),
});

const listSpec = (
  spec: SettingSpecBase & {
    base: () => string[];
    apply: (value: string[]) => void;
  },
): SettingSpec => ({
  ...spec,
  type: 'list',
  description: spec.description ?? '',
  restartRequired: spec.restartRequired ?? false,
  apply: (value) => spec.apply(value as string[]),
});

const secretSpec = (
  spec: SettingSpecBase & {
    base: () => string;
    apply: (value: string) => void;
  },
): SettingSpec => ({
  ...spec,
  type: 'secret',
  description: spec.description ?? '',
  restartRequired: spec.restartRequired ?? false,
  apply: (value) => spec.apply(value as string),
});

const SETTINGS: SettingSpec[] = [
  stringSpec({
    key: 'LLM_PROVIDER',
    group: 'llm',
    label: 'Default provider',
    description: 'Provider used when a chat turn does not specify one.',
    base: () => BASE.llm.provider,
    apply: (value) => {
      mutableEnv.llm.provider = value;
    },
  }),
  stringSpec({
    key: 'LLM_MODEL',
    group: 'llm',
    label: 'Default model',
    description: 'Model used when a chat turn does not specify one.',
    base: () => BASE.llm.model,
    apply: (value) => {
      mutableEnv.llm.model = value;
    },
  }),
  stringSpec({
    key: 'OPENROUTER_BASE_URL',
    group: 'llm',
    label: 'OpenRouter base URL',
    description: 'OpenAI-compatible endpoint for OpenRouter.',
    type: 'url',
    base: () => BASE.llm.openrouterBaseUrl,
    apply: (value) => {
      mutableEnv.llm.openrouterBaseUrl = value;
    },
  }),
  stringSpec({
    key: 'OLLAMA_BASE_URL',
    group: 'llm',
    label: 'Ollama base URL',
    description: 'OpenAI-compatible endpoint for Ollama.',
    type: 'url',
    base: () => BASE.llm.ollamaBaseUrl,
    apply: (value) => {
      mutableEnv.llm.ollamaBaseUrl = value;
    },
  }),
  stringSpec({
    key: 'VLLM_BASE_URL',
    group: 'llm',
    label: 'vLLM base URL',
    description: 'OpenAI-compatible endpoint for vLLM.',
    type: 'url',
    base: () => BASE.llm.vllmBaseUrl,
    apply: (value) => {
      mutableEnv.llm.vllmBaseUrl = value;
    },
  }),

  stringSpec({
    key: 'EMBEDDING_PROVIDER',
    group: 'embedding',
    label: 'Embedding provider',
    base: () => BASE.embedding.provider,
    apply: (value) => {
      mutableEnv.embedding.provider = value;
    },
  }),
  stringSpec({
    key: 'EMBEDDING_BASE_URL',
    group: 'embedding',
    label: 'Embedding base URL',
    type: 'url',
    base: () => BASE.embedding.baseUrl,
    apply: (value) => {
      mutableEnv.embedding.baseUrl = value;
    },
  }),
  secretSpec({
    key: 'EMBEDDING_API_KEY',
    group: 'embedding',
    label: 'Embedding API key',
    base: () => BASE.embedding.apiKey,
    apply: (value) => {
      mutableEnv.embedding.apiKey = value;
    },
  }),
  stringSpec({
    key: 'EMBEDDING_MODEL',
    group: 'embedding',
    label: 'Embedding model',
    base: () => BASE.embedding.model,
    apply: (value) => {
      mutableEnv.embedding.model = value;
    },
  }),
  numberSpec({
    key: 'EMBEDDING_DIM',
    group: 'embedding',
    label: 'Embedding dimensions',
    base: () => BASE.embedding.dim,
    integer: true,
    min: 1,
    max: 32768,
    apply: (value) => {
      mutableEnv.embedding.dim = value;
    },
  }),
  numberSpec({
    key: 'EMBEDDING_BATCH_SIZE',
    group: 'embedding',
    label: 'Embedding batch size',
    base: () => BASE.embedding.batchSize,
    integer: true,
    min: 1,
    max: 4096,
    apply: (value) => {
      mutableEnv.embedding.batchSize = value;
    },
  }),
  numberSpec({
    key: 'EMBEDDING_CONCURRENCY',
    group: 'embedding',
    label: 'Embedding concurrency',
    base: () => BASE.embedding.concurrency,
    integer: true,
    min: 1,
    max: 64,
    apply: (value) => {
      mutableEnv.embedding.concurrency = value;
    },
  }),

  numberSpec({
    key: 'FILE_CHUNK_SIZE',
    group: 'knowledge',
    label: 'Chunk size',
    description: 'Characters per knowledge chunk.',
    base: () => BASE.chunk.size,
    integer: true,
    min: 100,
    max: 100000,
    apply: (value) => {
      mutableEnv.chunk.size = value;
    },
  }),
  numberSpec({
    key: 'FILE_CHUNK_OVERLAP',
    group: 'knowledge',
    label: 'Chunk overlap',
    base: () => BASE.chunk.overlap,
    integer: true,
    min: 0,
    max: 50000,
    apply: (value) => {
      mutableEnv.chunk.overlap = value;
    },
  }),
  numberSpec({
    key: 'MAX_FILE_PARSE_SIZE',
    group: 'knowledge',
    label: 'Max parsed file size (bytes)',
    base: () => BASE.uploads.maxParseSize,
    integer: true,
    min: 1024,
    apply: (value) => {
      mutableEnv.uploads.maxParseSize = value;
    },
  }),
  numberSpec({
    key: 'UPLOAD_MAX_FILE_SIZE',
    group: 'knowledge',
    label: 'Max upload file size (bytes)',
    base: () => BASE.uploads.maxFileSize,
    integer: true,
    min: 1024,
    apply: (value) => {
      mutableEnv.uploads.maxFileSize = value;
    },
  }),
  numberSpec({
    key: 'UPLOAD_MAX_FILES',
    group: 'knowledge',
    label: 'Max upload files per request',
    base: () => BASE.uploads.maxFiles,
    integer: true,
    min: 1,
    max: 500,
    apply: (value) => {
      mutableEnv.uploads.maxFiles = value;
    },
  }),

  stringSpec({
    key: 'APP_URL',
    group: 'connectors',
    label: 'Public app URL',
    description: 'Public server origin used to build OAuth callback URLs.',
    type: 'url',
    base: () => BASE.connectors.appUrl,
    apply: (value) => {
      const normalized = value.replace(/\/+$/, '');
      mutableEnv.connectors.appUrl = normalized;
      mutableEnv.connectors.redirectUri = `${normalized}/webapi/connectors/oauth/callback`;
    },
  }),
  stringSpec({
    key: 'GOOGLE_OAUTH_CLIENT_ID',
    group: 'connectors',
    label: 'Google OAuth client ID',
    base: () => BASE.connectors.oauth.google.clientId,
    apply: (value) => {
      mutableEnv.connectors.oauth.google.clientId = value;
    },
  }),
  secretSpec({
    key: 'GOOGLE_OAUTH_CLIENT_SECRET',
    group: 'connectors',
    label: 'Google OAuth client secret',
    base: () => BASE.connectors.oauth.google.clientSecret,
    apply: (value) => {
      mutableEnv.connectors.oauth.google.clientSecret = value;
    },
  }),
  stringSpec({
    key: 'JIRA_OAUTH_CLIENT_ID',
    group: 'connectors',
    label: 'Jira OAuth client ID',
    base: () => BASE.connectors.oauth.jira.clientId,
    apply: (value) => {
      mutableEnv.connectors.oauth.jira.clientId = value;
    },
  }),
  secretSpec({
    key: 'JIRA_OAUTH_CLIENT_SECRET',
    group: 'connectors',
    label: 'Jira OAuth client secret',
    base: () => BASE.connectors.oauth.jira.clientSecret,
    apply: (value) => {
      mutableEnv.connectors.oauth.jira.clientSecret = value;
    },
  }),

  stringSpec({
    key: 'MCP_REGISTRY_URL',
    group: 'mcp',
    label: 'MCP registry URL',
    type: 'url',
    base: () => BASE.mcp.registryUrl,
    apply: (value) => {
      mutableEnv.mcp.registryUrl = value.replace(/\/+$/, '');
    },
  }),
  secretSpec({
    key: 'MCP_REGISTRY_API_KEY',
    group: 'mcp',
    label: 'MCP registry API key',
    base: () => BASE.mcp.registryApiKey,
    apply: (value) => {
      mutableEnv.mcp.registryApiKey = value;
    },
  }),
  boolSpec({
    key: 'MARKETPLACE_SYNC_ON_STARTUP',
    group: 'mcp',
    label: 'Sync marketplace on startup',
    restartRequired: true,
    base: () => BASE.mcp.syncOnStartup,
    apply: (value) => {
      mutableEnv.mcp.syncOnStartup = value;
    },
  }),
  numberSpec({
    key: 'MARKETPLACE_SYNC_INTERVAL_HOURS',
    group: 'mcp',
    label: 'Marketplace sync interval (hours)',
    description: '0 disables periodic sync; requires restart.',
    restartRequired: true,
    base: () => BASE.mcp.syncIntervalHours,
    min: 0,
    max: 168,
    apply: (value) => {
      mutableEnv.mcp.syncIntervalHours = value;
    },
  }),
  numberSpec({
    key: 'MCP_CONNECT_TIMEOUT_MS',
    group: 'mcp',
    label: 'MCP connect timeout (ms)',
    restartRequired: true,
    base: () => BASE.mcp.connectTimeoutMs,
    integer: true,
    min: 1000,
    apply: (value) => {
      mutableEnv.mcp.connectTimeoutMs = value;
    },
  }),
  numberSpec({
    key: 'MCP_TOOL_TIMEOUT_MS',
    group: 'mcp',
    label: 'MCP tool timeout (ms)',
    restartRequired: true,
    base: () => BASE.mcp.toolTimeoutMs,
    integer: true,
    min: 1000,
    apply: (value) => {
      mutableEnv.mcp.toolTimeoutMs = value;
    },
  }),
  numberSpec({
    key: 'MCP_MAX_OUTPUT_BYTES',
    group: 'mcp',
    label: 'MCP max output bytes',
    restartRequired: true,
    base: () => BASE.mcp.maxOutputBytes,
    integer: true,
    min: 1024,
    apply: (value) => {
      mutableEnv.mcp.maxOutputBytes = value;
    },
  }),
  numberSpec({
    key: 'MCP_SESSION_IDLE_TTL_MS',
    group: 'mcp',
    label: 'MCP session idle TTL (ms)',
    restartRequired: true,
    base: () => BASE.mcp.sessionIdleTtlMs,
    integer: true,
    min: 1000,
    apply: (value) => {
      mutableEnv.mcp.sessionIdleTtlMs = value;
    },
  }),
  boolSpec({
    key: 'MCP_ALLOW_PRIVATE_NETWORK',
    group: 'mcp',
    label: 'Allow private network MCP URLs',
    description: 'Required for localhost/LAN MCP servers; requires restart.',
    restartRequired: true,
    base: () => BASE.mcp.allowPrivateNetwork,
    apply: (value) => {
      mutableEnv.mcp.allowPrivateNetwork = value;
    },
  }),
  boolSpec({
    key: 'MCP_STDIO_ENABLED',
    group: 'mcp',
    label: 'Enable stdio MCP servers',
    base: () => BASE.mcp.stdio.enabled,
    apply: (value) => {
      mutableEnv.mcp.stdio.enabled = value;
    },
  }),
  listSpec({
    key: 'MCP_STDIO_ALLOWED_COMMANDS',
    group: 'mcp',
    label: 'Allowed stdio commands',
    description: 'Comma-separated allowlist (UI accepts comma-separated input).',
    base: () => [...BASE.mcp.stdio.allowedCommands],
    apply: (value) => {
      mutableEnv.mcp.stdio.allowedCommands = [...value];
    },
  }),
  numberSpec({
    key: 'MCP_STDIO_IDLE_TTL_MS',
    group: 'mcp',
    label: 'Stdio idle TTL (ms)',
    restartRequired: true,
    base: () => BASE.mcp.stdio.idleTtlMs,
    integer: true,
    min: 1000,
    apply: (value) => {
      mutableEnv.mcp.stdio.idleTtlMs = value;
    },
  }),
  numberSpec({
    key: 'MCP_STDIO_MAX_PROCESSES',
    group: 'mcp',
    label: 'Max stdio processes',
    restartRequired: true,
    base: () => BASE.mcp.stdio.maxProcesses,
    integer: true,
    min: 1,
    max: 32,
    apply: (value) => {
      mutableEnv.mcp.stdio.maxProcesses = value;
    },
  }),

  boolSpec({
    key: 'BUILTIN_FS_ENABLED',
    group: 'filesystem',
    label: 'Enable filesystem tools',
    base: () => BASE.filesystem.enabled,
    apply: (value) => {
      mutableEnv.filesystem.enabled = value;
    },
  }),
  stringSpec({
    key: 'WORKSPACE_ROOT',
    group: 'filesystem',
    label: 'Workspace root',
    description: 'Per-user sandbox directories are created below this path.',
    base: () => BASE.filesystem.workspaceRoot,
    apply: (value) => {
      mutableEnv.filesystem.workspaceRoot = value;
    },
  }),
  numberSpec({
    key: 'FS_MAX_READ_BYTES',
    group: 'filesystem',
    label: 'Max read bytes',
    base: () => BASE.filesystem.maxReadBytes,
    integer: true,
    min: 1024,
    apply: (value) => {
      mutableEnv.filesystem.maxReadBytes = value;
    },
  }),
  numberSpec({
    key: 'FS_MAX_WRITE_BYTES',
    group: 'filesystem',
    label: 'Max write bytes',
    base: () => BASE.filesystem.maxWriteBytes,
    integer: true,
    min: 1024,
    apply: (value) => {
      mutableEnv.filesystem.maxWriteBytes = value;
    },
  }),
  numberSpec({
    key: 'FS_MAX_GREP_MATCHES',
    group: 'filesystem',
    label: 'Max grep matches',
    base: () => BASE.filesystem.maxGrepMatches,
    integer: true,
    min: 1,
    apply: (value) => {
      mutableEnv.filesystem.maxGrepMatches = value;
    },
  }),
  numberSpec({
    key: 'FS_MAX_LIST_ENTRIES',
    group: 'filesystem',
    label: 'Max list entries',
    base: () => BASE.filesystem.maxListEntries,
    integer: true,
    min: 1,
    apply: (value) => {
      mutableEnv.filesystem.maxListEntries = value;
    },
  }),
  boolSpec({
    key: 'FS_WRITE_APPROVAL',
    group: 'filesystem',
    label: 'Require approval for file writes/deletes',
    base: () => BASE.filesystem.writeApproval,
    apply: (value) => {
      mutableEnv.filesystem.writeApproval = value;
    },
  }),

  boolSpec({
    key: 'R2_ENABLED',
    group: 'storage',
    label: 'Use R2 storage',
    restartRequired: true,
    base: () => BASE.r2.enabled,
    apply: (value) => {
      mutableEnv.r2.enabled = value;
    },
  }),
  stringSpec({
    key: 'R2_BUCKET_NAME',
    group: 'storage',
    label: 'Bucket name',
    restartRequired: true,
    base: () => BASE.r2.bucket,
    apply: (value) => {
      mutableEnv.r2.bucket = value;
    },
  }),
  stringSpec({
    key: 'R2_ENDPOINT_URL',
    group: 'storage',
    label: 'Endpoint URL',
    restartRequired: true,
    base: () => BASE.r2.endpoint,
    apply: (value) => {
      mutableEnv.r2.endpoint = value;
    },
  }),
  stringSpec({
    key: 'R2_ACCOUNT_ID',
    group: 'storage',
    label: 'Cloudflare account ID',
    restartRequired: true,
    base: () => BASE.r2.accountId,
    apply: (value) => {
      mutableEnv.r2.accountId = value;
    },
  }),
  secretSpec({
    key: 'R2_ACCESS_KEY_ID',
    group: 'storage',
    label: 'Access key ID',
    restartRequired: true,
    base: () => BASE.r2.accessKeyId,
    apply: (value) => {
      mutableEnv.r2.accessKeyId = value;
    },
  }),
  secretSpec({
    key: 'R2_SECRET_ACCESS_KEY',
    group: 'storage',
    label: 'Secret access key',
    restartRequired: true,
    base: () => BASE.r2.secretAccessKey,
    apply: (value) => {
      mutableEnv.r2.secretAccessKey = value;
    },
  }),
  stringSpec({
    key: 'R2_REGION',
    group: 'storage',
    label: 'Region',
    restartRequired: true,
    base: () => BASE.r2.region,
    apply: (value) => {
      mutableEnv.r2.region = value;
    },
  }),

  boolSpec({
    key: 'ENABLE_TELEMETRY',
    group: 'observability',
    label: 'Enable OTLP telemetry',
    restartRequired: true,
    base: () => BASE.observability.enabled,
    apply: (value) => {
      mutableEnv.observability.enabled = value;
    },
  }),
  stringSpec({
    key: 'OTEL_SERVICE_NAME',
    group: 'observability',
    label: 'Service name',
    restartRequired: true,
    base: () => BASE.observability.service.name,
    apply: (value) => {
      mutableEnv.observability.service.name = value;
    },
  }),
  stringSpec({
    key: 'OTEL_SERVICE_VERSION',
    group: 'observability',
    label: 'Service version',
    restartRequired: true,
    base: () => BASE.observability.service.version,
    apply: (value) => {
      mutableEnv.observability.service.version = value;
    },
  }),
  stringSpec({
    key: 'OTEL_TRACES_ENDPOINT',
    group: 'observability',
    label: 'Traces endpoint',
    type: 'url',
    restartRequired: true,
    base: () => BASE.observability.endpoints.traces,
    apply: (value) => {
      mutableEnv.observability.endpoints.traces = value;
    },
  }),
  stringSpec({
    key: 'OTEL_METRICS_ENDPOINT',
    group: 'observability',
    label: 'Metrics endpoint',
    type: 'url',
    restartRequired: true,
    base: () => BASE.observability.endpoints.metrics,
    apply: (value) => {
      mutableEnv.observability.endpoints.metrics = value;
    },
  }),
  stringSpec({
    key: 'OTEL_LOGS_ENDPOINT',
    group: 'observability',
    label: 'Logs endpoint',
    type: 'url',
    restartRequired: true,
    base: () => BASE.observability.endpoints.logs,
    apply: (value) => {
      mutableEnv.observability.endpoints.logs = value;
    },
  }),
  secretSpec({
    key: 'OTEL_HEADERS',
    group: 'observability',
    label: 'OTLP headers',
    description: 'key=value,key2=value2; stored encrypted.',
    restartRequired: true,
    base: () => headerText(BASE.observability.headers),
    apply: (value) => {
      mutableEnv.observability.headers = parseOtlpHeaders(value);
    },
  }),
  numberSpec({
    key: 'OTEL_TRACES_SAMPLE_RATE',
    group: 'observability',
    label: 'Traces sample ratio',
    restartRequired: true,
    base: () => BASE.observability.sampleRatio,
    min: 0,
    max: 1,
    apply: (value) => {
      mutableEnv.observability.sampleRatio = value;
    },
  }),
  boolSpec({
    key: 'OTEL_TRACES_ENABLED',
    group: 'observability',
    label: 'Export traces',
    restartRequired: true,
    base: () => BASE.observability.signals.traces,
    apply: (value) => {
      mutableEnv.observability.signals.traces = value;
    },
  }),
  boolSpec({
    key: 'OTEL_METRICS_ENABLED',
    group: 'observability',
    label: 'Export metrics',
    restartRequired: true,
    base: () => BASE.observability.signals.metrics,
    apply: (value) => {
      mutableEnv.observability.signals.metrics = value;
    },
  }),
  boolSpec({
    key: 'OTEL_LOGS_ENABLED',
    group: 'observability',
    label: 'Export logs',
    restartRequired: true,
    base: () => BASE.observability.signals.logs,
    apply: (value) => {
      mutableEnv.observability.signals.logs = value;
    },
  }),
];

const SETTINGS_BY_KEY = new Map(SETTINGS.map((spec) => [spec.key, spec]));

interface CacheEntry {
  value: unknown;
  updatedAt: string | null;
  updatedBy: string | null;
}

let cache = new Map<string, CacheEntry>();
let loaded = false;

function parseInput(spec: SettingSpec, input: unknown): unknown {
  switch (spec.type) {
    case 'string':
    case 'secret': {
      if (typeof input !== 'string') throw new Error('expected a string');
      return spec.type === 'secret' ? input : input.trim();
    }
    case 'url': {
      if (typeof input !== 'string') throw new Error('expected a URL string');
      const value = input.trim();
      let parsed: URL;
      try {
        parsed = new URL(value);
      } catch {
        throw new Error('expected a valid URL');
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('URL must use http or https');
      }
      return value.replace(/\/+$/, '') || value;
    }
    case 'enum': {
      if (typeof input !== 'string' || !(spec.options ?? []).includes(input)) {
        throw new Error(`expected one of: ${(spec.options ?? []).join(', ')}`);
      }
      return input;
    }
    case 'number': {
      if (typeof input !== 'number' || !Number.isFinite(input)) {
        throw new Error('expected a finite number');
      }
      if (spec.integer === true && !Number.isInteger(input)) {
        throw new Error('expected an integer');
      }
      if (spec.min !== undefined && input < spec.min) {
        throw new Error(`must be at least ${spec.min}`);
      }
      if (spec.max !== undefined && input > spec.max) {
        throw new Error(`must be at most ${spec.max}`);
      }
      return input;
    }
    case 'boolean': {
      if (typeof input !== 'boolean') throw new Error('expected true or false');
      return input;
    }
    case 'list': {
      if (!Array.isArray(input) || input.some((item) => typeof item !== 'string')) {
        throw new Error('expected a list of strings');
      }
      return input.map((item) => item.trim()).filter((item) => item.length > 0);
    }
  }
}

function parseStored(spec: SettingSpec, stored: string): unknown {
  if (spec.type === 'secret') return parseInput(spec, decryptSecret(stored));
  let raw: unknown;
  try {
    raw = JSON.parse(stored);
  } catch {
    raw = stored;
  }
  return parseInput(spec, raw);
}

function applyAllToEnv(): void {
  for (const spec of SETTINGS) {
    const entry = cache.get(spec.key);
    const value = entry === undefined ? spec.base() : entry.value;
    spec.apply(value);
  }
}

/** Loads database overrides and applies the effective configuration to `env`. */
export async function loadAdminSettings(db: Database): Promise<void> {
  const rows = await listSystemSettings(db);
  const next = new Map<string, CacheEntry>();
  for (const row of rows) {
    const spec = SETTINGS_BY_KEY.get(row.key);
    if (spec === undefined) continue;
    try {
      next.set(row.key, {
        value: parseStored(spec, row.value),
        updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : null,
        updatedBy: row.updatedBy ?? null,
      });
    } catch (error) {
      logger.warn(
        { key: row.key, err: error instanceof Error ? error.message : 'unknown' },
        'ignoring unreadable admin setting override',
      );
    }
  }
  cache = next;
  loaded = true;
  applyAllToEnv();
}

export async function ensureAdminSettingsLoaded(db: Database): Promise<void> {
  if (!loaded) await loadAdminSettings(db);
}

export function listAdminSettings(): AdminSettingsResult {
  const settings: AdminSettingView[] = SETTINGS.map((spec) => {
    const entry = cache.get(spec.key);
    const effective = entry === undefined ? spec.base() : entry.value;
    const secret = spec.type === 'secret';
    const hasValue = secret ? String(effective ?? '').length > 0 : true;
    return {
      key: spec.key,
      group: spec.group,
      label: spec.label,
      description: spec.description,
      type: spec.type,
      secret,
      restartRequired: spec.restartRequired,
      ...(spec.options === undefined ? {} : { options: spec.options }),
      ...(spec.min === undefined ? {} : { min: spec.min }),
      ...(spec.max === undefined ? {} : { max: spec.max }),
      ...(spec.integer === undefined ? {} : { integer: spec.integer }),
      value: secret ? null : effective,
      hasValue,
      ...(secret ? { maskedValue: hasValue ? '••••••••' : '' } : {}),
      source: entry === undefined ? 'env' : 'database',
      updatedAt: entry?.updatedAt ?? null,
      updatedBy: entry?.updatedBy ?? null,
    };
  });
  return { groups: ADMIN_SETTING_GROUPS, settings };
}

export interface UpdateAdminSettingsResult extends AdminSettingsResult {
  restartRequired: string[];
}

export async function updateAdminSettings(
  db: Database,
  userId: string,
  updates: Record<string, unknown>,
): Promise<UpdateAdminSettingsResult> {
  const entries = Object.entries(updates);
  if (entries.length === 0) throw new ApiError(422, 'No settings provided');

  const parsedUpdates: { spec: SettingSpec; value: unknown }[] = [];
  for (const [key, input] of entries) {
    const spec = SETTINGS_BY_KEY.get(key);
    if (spec === undefined) throw new ApiError(422, `Unknown setting: ${key}`);
    try {
      parsedUpdates.push({ spec, value: parseInput(spec, input) });
    } catch (error) {
      throw new ApiError(
        422,
        `Invalid value for ${key}: ${error instanceof Error ? error.message : 'invalid value'}`,
      );
    }
  }

  const restartRequired: string[] = [];
  for (const { spec, value } of parsedUpdates) {
    const previous = cache.get(spec.key);
    const previousValue = previous === undefined ? spec.base() : previous.value;
    if (spec.restartRequired && JSON.stringify(previousValue) !== JSON.stringify(value)) {
      restartRequired.push(spec.key);
    }
    const stored =
      spec.type === 'secret' ? encryptSecret(String(value)) : JSON.stringify(value);
    await upsertSystemSetting(db, {
      key: spec.key,
      value: stored,
      secret: spec.type === 'secret',
      updatedBy: userId,
    });
  }

  await loadAdminSettings(db);
  return { ...listAdminSettings(), restartRequired };
}

export async function resetAdminSettings(
  db: Database,
  keys: string[],
): Promise<UpdateAdminSettingsResult> {
  if (keys.length === 0) throw new ApiError(422, 'No settings provided');
  const restartRequired: string[] = [];
  for (const key of keys) {
    const spec = SETTINGS_BY_KEY.get(key);
    if (spec === undefined) throw new ApiError(422, `Unknown setting: ${key}`);
    if (spec.restartRequired && cache.has(key)) restartRequired.push(key);
  }
  await deleteSystemSettings(db, [...new Set(keys)]);
  await loadAdminSettings(db);
  return { ...listAdminSettings(), restartRequired };
}
