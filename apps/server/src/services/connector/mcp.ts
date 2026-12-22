import { randomBytes } from 'node:crypto';
import { env, logger } from '@mera/config';
import {
  createConnector,
  createOAuthState,
  findConnectorById,
  findConnectorByIdOnly,
  listConnectorsByUser,
  updateConnectorById,
  type ConnectorRow,
  type Database,
  type OAuthStateRow,
} from '@mera/db';
import {
  assertSafeMcpUrlSyntax,
  assertStdioAllowed,
  buildMcpAuthorizationUrl,
  createPkcePair,
  discoverMcpOAuth,
  exchangeMcpAuthorizationCode,
  resolveMcpOAuthClient,
  type McpOAuthClientScheme,
} from '@mera/mcp';
import { ToolSourceError } from '@mera/tools';
import { ApiError } from '../../common/errors';
import {
  encryptMcpCredentials,
  mcpSafeFetch,
  parseMcpCredentials,
  readMcpOAuthConfig,
  type McpOAuthCredentials,
} from './mcpSpec';
import { syncConnectorToolRows } from './sync';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_RETURN_TO = '/settings?tab=connectors';

function safeReturnTo(value: string | undefined): string {
  if (value === undefined || value === '') return DEFAULT_RETURN_TO;
  if (!value.startsWith('/') || value.startsWith('//')) return DEFAULT_RETURN_TO;
  return value;
}

function mapToolSourceError(error: unknown): never {
  if (error instanceof ToolSourceError) {
    throw new ApiError(error.code === 'disabled' ? 403 : 422, error.message);
  }
  throw error;
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return slug === '' ? 'server' : slug;
}

function cleanHeaders(input: Record<string, string> | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  if (input === undefined) return headers;
  for (const [key, value] of Object.entries(input)) {
    const headerName = key.trim();
    if (headerName !== '' && typeof value === 'string' && value !== '') {
      headers[headerName] = value;
    }
  }
  return headers;
}

function cleanEnv(input: Record<string, string> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (input === undefined) return result;
  for (const [key, value] of Object.entries(input)) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && typeof value === 'string') {
      result[key] = value;
    }
  }
  return result;
}

export interface InstallMcpConnectorInput {
  name?: string;
  identifier?: string;
  transport: 'http' | 'stdio';
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  auth?: 'none' | 'oauth';
  marketplaceName?: string;
  returnTo?: string;
}

export interface InstalledMcpConnector {
  connector: ConnectorRow;
  authorizationUrl?: string;
}

/**
 * Creates or updates a custom/marketplace MCP connector and tries to sync its
 * tool manifest. Servers that demand OAuth finish in `pending_auth` and the
 * caller can invoke `startMcpOAuth` for the authorization URL.
 */
export async function installMcpConnector(
  db: Database,
  userId: string,
  input: InstallMcpConnectorInput,
): Promise<InstalledMcpConnector> {
  const headers = cleanHeaders(input.headers);
  const environment = cleanEnv(input.env);
  let row: ConnectorRow;

  if (input.transport === 'http') {
    const rawUrl = input.url?.trim() ?? '';
    if (rawUrl === '') throw new ApiError(422, 'MCP server URL is required');
    try {
      assertSafeMcpUrlSyntax(rawUrl, { allowPrivateNetwork: env.mcp.allowPrivateNetwork });
    } catch (error) {
      mapToolSourceError(error);
    }
    const useOAuth = input.auth === 'oauth';
    const name = input.name?.trim() || new URL(rawUrl).hostname;
    const identifier = input.identifier?.trim() || `mcp-${slugify(name)}`;
    const authType = useOAuth ? 'oauth2' : Object.keys(headers).length > 0 ? 'headers' : 'none';
    const credentials =
      useOAuth
        ? encryptMcpCredentials({ kind: 'oauth', oauth: {} })
        : Object.keys(headers).length > 0
          ? encryptMcpCredentials({ kind: 'headers', headers })
          : null;
    const existing = (await listConnectorsByUser(db, userId)).find(
      (connector) => connector.identifier === identifier,
    );
    const config = { transport: 'http' as const, url: rawUrl };
    const authConfig = useOAuth ? { provider: 'mcp' } : {};
    if (existing === undefined) {
      row = await createConnector(db, {
        userId,
        catalogId: input.marketplaceName === undefined ? null : `registry:${input.marketplaceName}`,
        identifier,
        name,
        kind: 'mcp_http',
        source: input.marketplaceName === undefined ? 'custom' : 'catalog',
        config,
        authType,
        authConfig,
        credentialsEncrypted: credentials,
        status: 'pending_auth',
        enabled: true,
      });
    } else {
      const updated = await updateConnectorById(db, existing.id, userId, {
        name,
        kind: 'mcp_http',
        catalogId: input.marketplaceName === undefined ? null : `registry:${input.marketplaceName}`,
        config,
        authType,
        authConfig,
        credentialsEncrypted: credentials,
        tokenExpiresAt: null,
        refreshState: null,
        status: 'pending_auth',
        enabled: true,
        lastError: null,
      });
      if (updated === null) throw new ApiError(404, 'Connector not found');
      row = updated;
    }
  } else {
    const command = input.command?.trim() ?? '';
    if (command === '') throw new ApiError(422, 'MCP stdio command is required');
    const args = (input.args ?? []).filter((arg): arg is string => typeof arg === 'string');
    const cwd = input.cwd?.trim();
    try {
      assertStdioAllowed(
        { transport: 'stdio', command, args, ...(cwd === undefined ? {} : { cwd }) },
        env.mcp.stdio,
      );
    } catch (error) {
      mapToolSourceError(error);
    }
    const name = input.name?.trim() || command;
    const identifier = input.identifier?.trim() || `mcp-${slugify(name)}`;
    const credentials =
      Object.keys(environment).length > 0
        ? encryptMcpCredentials({ kind: 'env', env: environment })
        : null;
    const existing = (await listConnectorsByUser(db, userId)).find(
      (connector) => connector.identifier === identifier,
    );
    const config = {
      transport: 'stdio' as const,
      command,
      args,
      ...(cwd === undefined || cwd === '' ? {} : { cwd }),
    };
    if (existing === undefined) {
      row = await createConnector(db, {
        userId,
        catalogId: input.marketplaceName === undefined ? null : `registry:${input.marketplaceName}`,
        identifier,
        name,
        kind: 'mcp_stdio',
        source: input.marketplaceName === undefined ? 'custom' : 'catalog',
        config,
        authType: 'none',
        authConfig: {},
        credentialsEncrypted: credentials,
        status: 'pending_auth',
        enabled: true,
      });
    } else {
      const updated = await updateConnectorById(db, existing.id, userId, {
        name,
        kind: 'mcp_stdio',
        catalogId: input.marketplaceName === undefined ? null : `registry:${input.marketplaceName}`,
        config,
        authType: 'none',
        authConfig: {},
        credentialsEncrypted: credentials,
        tokenExpiresAt: null,
        refreshState: null,
        status: 'pending_auth',
        enabled: true,
        lastError: null,
      });
      if (updated === null) throw new ApiError(404, 'Connector not found');
      row = updated;
    }
  }

  if (input.auth === 'oauth' && input.transport === 'http') {
    return startMcpOAuth(db, userId, row.id, input.returnTo);
  }

  try {
    await syncConnectorToolRows(db, row.id);
    const connected = await updateConnectorById(db, row.id, userId, {
      status: 'connected',
      lastError: null,
    });
    return { connector: connected ?? row };
  } catch (error) {
    if (error instanceof ToolSourceError && error.code === 'authorization') {
      const pending = await updateConnectorById(db, row.id, userId, {
        status: 'pending_auth',
        lastError: 'Authorization required. Connect with OAuth.',
      });
      return { connector: pending ?? row };
    }
    const message = error instanceof Error ? error.message : 'Failed to connect to MCP server';
    const failed = await updateConnectorById(db, row.id, userId, {
      status: 'error',
      lastError: message,
    });
    logger.warn({ connectorId: row.id, err: message }, 'MCP connector install sync failed');
    return { connector: failed ?? row };
  }
}

/** Discovers OAuth metadata and returns the provider authorization URL. */
export async function startMcpOAuth(
  db: Database,
  userId: string,
  connectorId: string,
  returnTo?: string,
  options: { fetch?: typeof fetch } = {},
): Promise<InstalledMcpConnector & { authorizationUrl: string }> {
  const row = await findConnectorById(db, connectorId, userId);
  if (row === null) throw new ApiError(404, 'Connector not found');
  if (row.kind !== 'mcp_http') throw new ApiError(400, 'OAuth is only supported for HTTP MCP servers');
  const url = typeof row.config.url === 'string' ? row.config.url : '';
  if (url === '') throw new ApiError(422, 'MCP connector has no server URL');

  const safeFetch = mcpSafeFetch(options.fetch);
  const metadata = await discoverMcpOAuth(url, { fetch: safeFetch });
  if (metadata === null) {
    throw new ApiError(400, 'Could not discover OAuth metadata for this MCP server');
  }
  const existingConfig = readMcpOAuthConfig(row);
  const existingCredentials = parseMcpCredentials(row);
  let client;
  try {
    client = await resolveMcpOAuthClient(metadata, {
      appUrl: env.connectors.appUrl,
      ...(existingConfig === null
        ? {}
        : {
            existingClientId: existingConfig.clientId,
            ...(existingConfig.scheme === undefined
              ? {}
              : { scheme: existingConfig.scheme as McpOAuthClientScheme }),
          }),
      ...(existingCredentials?.oauth?.clientSecret === undefined
        ? {}
        : { existingClientSecret: existingCredentials.oauth.clientSecret }),
      fetch: safeFetch,
    });
  } catch (error) {
    mapToolSourceError(error);
  }

  const state = randomBytes(24).toString('base64url');
  const pkce = createPkcePair();
  await createOAuthState(db, {
    state,
    userId,
    connectorId: row.id,
    flow: 'mcp',
    codeVerifier: pkce.codeVerifier,
    returnTo: safeReturnTo(returnTo),
    expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
  });

  const authConfig: Record<string, unknown> = {
    provider: 'mcp',
    oauth: {
      authorizationEndpoint: metadata.authorizationEndpoint,
      tokenEndpoint: metadata.tokenEndpoint,
      clientId: client.clientId,
      scheme: client.scheme,
      ...(metadata.scopesSupported === undefined ? {} : { scopes: metadata.scopesSupported }),
      resource: url,
    },
  };
  const nextOAuth: McpOAuthCredentials =
    client.clientSecret === undefined ? {} : { clientSecret: client.clientSecret };
  const updated = await updateConnectorById(db, row.id, userId, {
    authType: 'oauth2',
    authConfig,
    credentialsEncrypted: encryptMcpCredentials({ kind: 'oauth', oauth: nextOAuth }),
    status: 'pending_auth',
    lastError: null,
    tokenExpiresAt: null,
    refreshState: null,
  });
  const authorizationUrl = buildMcpAuthorizationUrl({
    authorizationEndpoint: metadata.authorizationEndpoint,
    clientId: client.clientId,
    redirectUri: env.connectors.redirectUri,
    state,
    codeVerifier: pkce.codeVerifier,
    ...(metadata.scopesSupported === undefined ? {} : { scope: metadata.scopesSupported }),
    resource: url,
  });
  logger.info({ connectorId: row.id, userId }, 'started MCP OAuth authorization');
  return { connector: updated ?? row, authorizationUrl };
}

export interface McpCallbackInput {
  code: string;
  fetch?: typeof fetch;
}

/**
 * Completes an MCP OAuth flow after the callback route verified and consumed
 * the one-time state. Tokens are encrypted and the tool manifest is synced.
 */
export async function handleMcpOAuthCallbackFromState(
  db: Database,
  consumed: OAuthStateRow,
  input: McpCallbackInput,
): Promise<{ connector: ConnectorRow }> {
  if (consumed.connectorId == null) throw new ApiError(400, 'OAuth state has no connector');
  const connector = await findConnectorByIdOnly(db, consumed.connectorId);
  if (connector === null || connector.userId !== consumed.userId) {
    throw new ApiError(404, 'Connector not found');
  }
  if (consumed.codeVerifier === null) {
    throw new ApiError(400, 'OAuth state is missing the PKCE verifier');
  }
  const config = readMcpOAuthConfig(connector);
  if (config === null) {
    throw new ApiError(400, 'MCP OAuth configuration is missing. Restart the connection.');
  }
  const clientSecret = parseMcpCredentials(connector)?.oauth?.clientSecret;

  let tokens;
  try {
    tokens = await exchangeMcpAuthorizationCode({
      tokenEndpoint: config.tokenEndpoint,
      clientId: config.clientId,
      ...(clientSecret === undefined ? {} : { clientSecret }),
      code: input.code,
      codeVerifier: consumed.codeVerifier,
      redirectUri: env.connectors.redirectUri,
      ...(config.resource === undefined ? {} : { resource: config.resource }),
      fetch: mcpSafeFetch(input.fetch),
    });
  } catch (error) {
    const message =
      error instanceof ToolSourceError ? error.message : 'MCP token exchange failed';
    await updateConnectorById(db, connector.id, connector.userId, {
      status: 'error',
      lastError: message,
    });
    throw new ApiError(400, message);
  }

  const oauth: McpOAuthCredentials = {
    accessToken: tokens.accessToken,
    tokenType: tokens.tokenType,
    ...(tokens.refreshToken === undefined ? {} : { refreshToken: tokens.refreshToken }),
    ...(tokens.expiresAt === undefined ? {} : { expiresAt: tokens.expiresAt }),
    ...(clientSecret === undefined ? {} : { clientSecret }),
  };
  const stored = await updateConnectorById(db, connector.id, connector.userId, {
    credentialsEncrypted: encryptMcpCredentials({ kind: 'oauth', oauth }),
    tokenExpiresAt: tokens.expiresAt === undefined ? null : new Date(tokens.expiresAt),
    status: 'connected',
    lastError: null,
    refreshState: null,
  });
  if (stored === null) throw new ApiError(404, 'Connector not found');

  try {
    await syncConnectorToolRows(db, connector.id, input);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'MCP tool sync failed';
    await updateConnectorById(db, connector.id, connector.userId, {
      status: 'error',
      lastError: message,
    });
    throw new ApiError(400, message);
  }
  const latest = await findConnectorByIdOnly(db, connector.id);
  logger.info({ connectorId: connector.id, userId: connector.userId }, 'MCP connector connected');
  return { connector: latest ?? stored };
}
