import { logger, env } from '@mera/config';
import {
  claimConnectorRefreshLock,
  findConnectorByIdOnly,
  releaseConnectorRefreshLock,
  updateConnectorById,
  type ConnectorRow,
  type Database,
} from '@mera/db';
import {
  createSafeFetch,
  McpClientManager,
  refreshMcpAccessToken,
  type McpConnectionSpec,
} from '@mera/mcp';
import { ToolSourceError } from '@mera/tools';
import { decryptSecret, encryptSecret } from '../../common/crypto';
import { randomUUID } from 'node:crypto';

/** Credentials blob stored encrypted in `connectors.credentialsEncrypted` for MCP rows. */
export interface McpOAuthCredentials {
  accessToken?: string;
  refreshToken?: string;
  tokenType?: string;
  expiresAt?: number;
  clientSecret?: string;
}

export interface McpCredentials {
  kind: 'headers' | 'env' | 'oauth';
  headers?: Record<string, string>;
  env?: Record<string, string>;
  oauth?: McpOAuthCredentials;
}

export interface McpOAuthConfig {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  clientId: string;
  scheme?: string;
  scopes?: string[];
  resource?: string;
}

export function parseMcpCredentials(row: ConnectorRow): McpCredentials | null {
  if (row.credentialsEncrypted === null || row.credentialsEncrypted === '') return null;
  try {
    const parsed = JSON.parse(decryptSecret(row.credentialsEncrypted)) as unknown;
    if (parsed === null || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    if (record.kind === 'headers' || record.kind === 'env' || record.kind === 'oauth') {
      return record as unknown as McpCredentials;
    }
    return null;
  } catch (error) {
    logger.error({ err: error, connectorId: row.id }, 'failed to parse MCP connector credentials');
    return null;
  }
}

export function encryptMcpCredentials(credentials: McpCredentials): string {
  return encryptSecret(JSON.stringify(credentials));
}

export function readMcpOAuthConfig(row: ConnectorRow): McpOAuthConfig | null {
  const oauth = row.authConfig.oauth;
  if (oauth === null || typeof oauth !== 'object') return null;
  const record = oauth as Record<string, unknown>;
  if (
    typeof record.authorizationEndpoint !== 'string' ||
    typeof record.tokenEndpoint !== 'string' ||
    typeof record.clientId !== 'string'
  ) {
    return null;
  }
  return {
    authorizationEndpoint: record.authorizationEndpoint,
    tokenEndpoint: record.tokenEndpoint,
    clientId: record.clientId,
    ...(typeof record.scheme === 'string' ? { scheme: record.scheme } : {}),
    ...(Array.isArray(record.scopes)
      ? { scopes: record.scopes.filter((scope): scope is string => typeof scope === 'string') }
      : {}),
    ...(typeof record.resource === 'string' ? { resource: record.resource } : {}),
  };
}

const REFRESH_WINDOW_MS = 60_000;
const REFRESH_LOCK_TTL_MS = 30_000;

export const mcpManager = new McpClientManager({
  connectTimeoutMs: env.mcp.connectTimeoutMs,
  toolTimeoutMs: env.mcp.toolTimeoutMs,
  maxOutputBytes: env.mcp.maxOutputBytes,
  sessionIdleTtlMs: env.mcp.sessionIdleTtlMs,
  allowPrivateNetwork: env.mcp.allowPrivateNetwork,
  stdio: env.mcp.stdio,
});

/** SSRF-safe fetch for MCP OAuth discovery/token requests (injectable for tests). */
export function mcpSafeFetch(fetchImpl?: typeof fetch): typeof fetch {
  return createSafeFetch({
    allowPrivateNetwork: env.mcp.allowPrivateNetwork,
    ...(fetchImpl === undefined ? {} : { fetch: fetchImpl }),
  }) as typeof fetch;
}

function isFresh(credentials: McpOAuthCredentials, now = Date.now()): boolean {
  if (credentials.expiresAt === undefined) return true;
  return credentials.expiresAt - now > REFRESH_WINDOW_MS;
}

async function ensureMcpOAuthToken(
  db: Database,
  row: ConnectorRow,
  fetchImpl?: typeof fetch,
): Promise<string> {
  const credentials = parseMcpCredentials(row);
  const oauth = credentials?.oauth;
  if (oauth?.accessToken === undefined || oauth.accessToken === '') {
    throw new ToolSourceError(
      'authorization',
      'MCP connector is not authorized. Connect it in Settings.',
      { retryable: false },
    );
  }
  if (isFresh(oauth)) return oauth.accessToken;

  const owner = randomUUID();
  const claimed = await claimConnectorRefreshLock(db, row.id, owner, REFRESH_LOCK_TTL_MS);
  if (claimed === null) {
    // Another caller is refreshing; re-read shortly and reuse the fresh token.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const freshRow = await findConnectorByIdOnly(db, row.id);
      const fresh = freshRow === null ? null : parseMcpCredentials(freshRow)?.oauth;
      if (fresh?.accessToken !== undefined && isFresh(fresh)) return fresh.accessToken;
    }
    throw new ToolSourceError('connection', 'MCP token refresh is already in progress. Try again.');
  }
  try {
    const latestRow = claimed;
    const latest = parseMcpCredentials(latestRow)?.oauth;
    if (latest?.accessToken === undefined) {
      throw new ToolSourceError('authorization', 'MCP connector is not authorized.', {
        retryable: false,
      });
    }
    if (isFresh(latest)) return latest.accessToken;
    if (latest.refreshToken === undefined) {
      await updateConnectorById(db, row.id, row.userId, {
        status: 'error',
        lastError: 'MCP authorization expired. Reconnect the connector.',
      });
      throw new ToolSourceError(
        'authorization',
        'MCP authorization expired and cannot be refreshed. Reconnect it.',
        { retryable: false },
      );
    }
    const config = readMcpOAuthConfig(latestRow);
    if (config === null) {
      throw new ToolSourceError('authorization', 'MCP OAuth configuration is missing.', {
        retryable: false,
      });
    }
    try {
      const tokens = await refreshMcpAccessToken({
        tokenEndpoint: config.tokenEndpoint,
        clientId: config.clientId,
        ...(latest.clientSecret === undefined ? {} : { clientSecret: latest.clientSecret }),
        refreshToken: latest.refreshToken,
        ...(config.resource === undefined ? {} : { resource: config.resource }),
        fetch: mcpSafeFetch(fetchImpl),
      });
      const nextRefreshToken = tokens.refreshToken ?? latest.refreshToken;
      const nextOAuth: McpOAuthCredentials = {
        accessToken: tokens.accessToken,
        tokenType: tokens.tokenType,
        ...(nextRefreshToken === undefined ? {} : { refreshToken: nextRefreshToken }),
        ...(tokens.expiresAt === undefined ? {} : { expiresAt: tokens.expiresAt }),
        ...(latest.clientSecret === undefined ? {} : { clientSecret: latest.clientSecret }),
      };
      await updateConnectorById(db, row.id, row.userId, {
        credentialsEncrypted: encryptMcpCredentials({ kind: 'oauth', oauth: nextOAuth }),
        tokenExpiresAt: nextOAuth.expiresAt === undefined ? null : new Date(nextOAuth.expiresAt),
        refreshState: null,
        status: 'connected',
        lastError: null,
      });
      return tokens.accessToken;
    } catch (error) {
      if (error instanceof ToolSourceError && error.code === 'authorization') {
        await updateConnectorById(db, row.id, row.userId, {
          status: 'error',
          lastError: 'MCP authorization expired. Reconnect the connector.',
        });
      }
      throw error;
    }
  } finally {
    await releaseConnectorRefreshLock(db, row.id, owner);
  }
}

/** Builds the concrete MCP connection spec for a connector row, refreshing OAuth tokens lazily. */
export async function mcpSpecForConnector(
  db: Database,
  row: ConnectorRow,
  options: { fetch?: typeof fetch } = {},
): Promise<McpConnectionSpec> {
  const credentials = parseMcpCredentials(row);
  if (row.kind === 'mcp_stdio') {
    const command = typeof row.config.command === 'string' ? row.config.command : '';
    const args = Array.isArray(row.config.args)
      ? row.config.args.filter((arg): arg is string => typeof arg === 'string')
      : [];
    const cwd = typeof row.config.cwd === 'string' ? row.config.cwd : undefined;
    return {
      transport: 'stdio',
      command,
      args,
      ...(cwd === undefined ? {} : { cwd }),
      ...(credentials?.env === undefined ? {} : { env: credentials.env }),
    };
  }
  if (row.kind !== 'mcp_http') {
    throw new ToolSourceError('runtime_unavailable', 'Connector is not an MCP connector.', {
      retryable: false,
    });
  }
  const url = typeof row.config.url === 'string' ? row.config.url : '';
  let headers: Record<string, string> = { ...(credentials?.headers ?? {}) };
  if (row.authType === 'oauth2') {
    const latest = (await findConnectorByIdOnly(db, row.id)) ?? row;
    const accessToken = await ensureMcpOAuthToken(db, latest, options.fetch);
    headers = { ...headers, authorization: `Bearer ${accessToken}` };
  }
  return {
    transport: 'http',
    url,
    ...(Object.keys(headers).length === 0 ? {} : { headers }),
    allowPrivateNetwork: env.mcp.allowPrivateNetwork,
  };
}
