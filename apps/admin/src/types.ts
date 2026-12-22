export interface AdminSettingView {
  key: string;
  group: string;
  label: string;
  description: string;
  type: 'string' | 'url' | 'enum' | 'number' | 'boolean' | 'list' | 'secret';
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

export interface AdminSettingGroup {
  id: string;
  label: string;
  description: string;
}

export interface AdminSettingsResponse {
  groups: AdminSettingGroup[];
  settings: AdminSettingView[];
  restartRequired?: string[];
}

export interface AdminOverviewData {
  generatedAt: string;
  users: { total: number; last7Days: number };
  conversations: { total: number; totalTokens: number; totalCost: number };
  messages: {
    total: number;
    byRole: { role: string; count: number }[];
  };
  documents: { total: number; files: number; knowledgeBases: number };
  agents: number;
  connectors: {
    total: number;
    tools: number;
    byStatus: { status: string; count: number }[];
  };
  agentRuns: {
    total: number;
    byStatus: { status: string; count: number }[];
  };
  marketplace: { total: number };
  dailyMessages: { day: string; count: number }[];
}

export interface AdminAgentToolOption {
  key: string;
  label: string;
  description: string;
  category?: string;
  permission?: string;
}

export interface AdminAgentToolGroup {
  id: string;
  label: string;
  kind: 'builtin' | 'connector';
  tools: AdminAgentToolOption[];
}

export interface AdminAgentToolCatalog {
  groups: AdminAgentToolGroup[];
}

export interface AdminAgent {
  id: string;
  name: string;
  description: string | null;
  instructions: string | null;
  tools: string[];
  provider: string;
  model: string;
  authorId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface BackgroundJobStatus {
  name: string;
  label: string;
  running: boolean;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastSummary: string | null;
  durationMs: number | null;
}

export interface AdminObservabilityData {
  generatedAt: string;
  process: {
    pid: number;
    nodeVersion: string;
    platform: string;
    arch: string;
    uptimeSeconds: number;
    startedAt: string;
    memory: { rss: number; heapTotal: number; heapUsed: number; external: number };
    cpu: { userMs: number; systemMs: number };
  };
  runtime: {
    appEnv: string;
    host: string;
    port: number;
    adminEmailsConfigured: number;
  };
  database: {
    status: 'ok' | 'error';
    latencyMs: number;
    error: string | null;
  };
  requests: {
    startedAt: string;
    totalRequests: number;
    totalErrors: number;
    routes: {
      method: string;
      route: string;
      count: number;
      errors: number;
      totalDurationMs: number;
      maxDurationMs: number;
      avgDurationMs: number;
    }[];
  };
  jobs: BackgroundJobStatus[];
  telemetry: {
    enabled: boolean;
    service: { name: string; version: string; environment: string };
    signals: { traces: boolean; metrics: boolean; logs: boolean };
    endpoints: { traces: string; metrics: string; logs: string };
    sampleRatio: number;
    headersConfigured: boolean;
  };
}
