import { randomBytes } from 'node:crypto';
import { env, logger } from '@mera/config';
import {
  consumeOAuthState,
  createConnector,
  createOAuthState,
  deleteConnectorById,
  findConnectorById,
  findConnectorByIdOnly,
  listConnectorTools,
  listConnectorToolsByIdentifier,
  listConnectorsByUser,
  updateConnectorById,
  updateToolPermission,
  type ConnectorRow,
  type ConnectorToolRow,
  type Database,
  type OAuthProvider,
  type TOOL_PERMISSIONS,
} from '@mera/db';
import {
  CONNECTOR_CATALOG,
  GOOGLE_SERVICES,
  buildAuthorizationUrl,
  createCodeChallenge,
  createCodeVerifier,
  exchangeAuthorizationCode,
  getAtlassianAccessibleResources,
  getConnectorCatalogEntry,
  getGoogleScopes,
  JIRA_SCOPES,
  type GoogleService,
} from '@mera/connectors';
import type { ToolCategory } from '@mera/tools';
import { ApiError } from '../../common/errors';
import { resolveOAuthClient, resolveOAuthClientById } from './clients';
import { handleMcpOAuthCallbackFromState } from './mcp';
import { mcpManager } from './mcpSpec';
import { syncConnectorToolRows } from './sync';
import {
  credentialsFromTokenSet,
  disconnectConnector,
  storeCredentials,
} from './tokens';

export * from './clients';
export { installMcpConnector, startMcpOAuth } from './mcp';
export type { InstallMcpConnectorInput, InstalledMcpConnector } from './mcp';
export { mcpManager } from './mcpSpec';
export * from './sources';
export * from './tokens';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_PROVIDERS: readonly OAuthProvider[] = ['google', 'atlassian'];

export interface ConnectorSummary {
  id: string;
  catalogId: string | null;
  identifier: string;
  name: string;
  kind: ConnectorRow['kind'];
  source: ConnectorRow['source'];
  config: Record<string, unknown>;
  authType: ConnectorRow['authType'];
  status: ConnectorRow['status'];
  enabled: boolean;
  lastError: string | null;
  lastSyncedAt: string | null;
  updatedAt: string;
}

export interface ConnectorToolSummary {
  toolName: string;
  displayName: string | null;
  description: string;
  inputSchema: unknown;
  outputSchema: unknown;
  category: ToolCategory;
  permission: (typeof TOOL_PERMISSIONS)[number];
  syncedAt: string;
}

export function toSummary(row: ConnectorRow): ConnectorSummary {
  return {
    id: row.id,
    catalogId: row.catalogId,
    identifier: row.identifier,
    name: row.name,
    kind: row.kind,
    source: row.source,
    config: row.config,
    authType: row.authType,
    status: row.status,
    enabled: row.enabled,
    lastError: row.lastError,
    lastSyncedAt: row.lastSyncedAt === null ? null : row.lastSyncedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toToolSummary(row: ConnectorToolRow): ConnectorToolSummary {
  return {
    toolName: row.toolName,
    displayName: row.displayName,
    description: row.description,
    inputSchema: row.inputSchema,
    outputSchema: row.outputSchema,
    category: row.category,
    permission: row.permission,
    syncedAt: row.syncedAt.toISOString(),
  };
}

function safeReturnTo(value: string | undefined): string {
  if (value === undefined || value === '') return '/settings?tab=connectors';
  if (!value.startsWith('/') || value.startsWith('//')) return '/settings?tab=connectors';
  return value;
}

function isGoogleService(value: unknown): value is GoogleService {
  return typeof value === 'string' && (GOOGLE_SERVICES as readonly string[]).includes(value);
}

export function listConnectorCatalog(): typeof CONNECTOR_CATALOG {
  return CONNECTOR_CATALOG;
}

/** Distinct synced tools per connector identifier, used by admin agent config. */
export async function listConnectorToolCatalog(db: Database) {
  return listConnectorToolsByIdentifier(db);
}

export async function listConnectors(db: Database, userId: string): Promise<ConnectorSummary[]> {
  const rows = await listConnectorsByUser(db, userId);
  return rows.map(toSummary);
}

export interface StartConnectorAuthInput {
  catalogId: string;
  services?: string[];
  returnTo?: string;
}

export interface StartConnectorAuthResult {
  connector: ConnectorSummary;
  authorizationUrl: string;
}

/**
 * Creates (or reuses) a native connector row and returns the provider
 * authorization URL. Connector tool permissions survive re-authorization.
 */
export async function startNativeConnectorAuth(
  db: Database,
  userId: string,
  input: StartConnectorAuthInput,
): Promise<StartConnectorAuthResult> {
  const entry = getConnectorCatalogEntry(input.catalogId);
  if (entry === undefined) throw new ApiError(404, 'Connector not found in catalog');

  const existing = (await listConnectorsByUser(db, userId)).find(
    (row) => row.identifier === entry.id,
  );

  const provider = entry.provider;
  const client = await resolveOAuthClient(db, userId, provider);
  if (client === null) {
    throw new ApiError(
      400,
      'OAuth client not configured. Configure an OAuth client in Settings or ask the administrator.',
    );
  }

  let services: GoogleService[] | undefined;
  if (provider === 'google') {
    if (input.services !== undefined) {
      const invalid = input.services.filter((service) => !isGoogleService(service));
      if (invalid.length > 0) throw new ApiError(422, 'Unknown Google service in request');
      services = [...new Set(input.services.filter(isGoogleService))];
      if (services.length === 0) throw new ApiError(422, 'Select at least one Google service');
    } else {
      const existingServices = existing?.config.services;
      services = Array.isArray(existingServices)
        ? existingServices.filter(isGoogleService)
        : [...GOOGLE_SERVICES];
      if (services.length === 0) services = [...GOOGLE_SERVICES];
    }
  }

  const scopes =
    provider === 'google'
      ? getGoogleScopes(services ?? GOOGLE_SERVICES, { includeIdentity: true })
      : [...JIRA_SCOPES];

  const authConfig: Record<string, unknown> = {
    provider,
    scopes,
    oauthClientId: client.clientId,
    ...(services === undefined ? {} : { pendingServices: services }),
  };

  let row: ConnectorRow;
  if (existing === undefined) {
    row = await createConnector(db, {
      userId,
      catalogId: entry.id,
      identifier: entry.id,
      name: entry.title,
      kind: 'native',
      source: 'catalog',
      config: { ...(services === undefined ? {} : { services }) },
      authType: 'oauth2',
      authConfig,
      status: 'pending_auth',
      enabled: true,
    });
  } else {
    const updated = await updateConnectorById(db, existing.id, userId, {
      authConfig,
      status: 'pending_auth',
      lastError: null,
      credentialsEncrypted: null,
      tokenExpiresAt: null,
      refreshState: null,
    });
    if (updated === null) throw new ApiError(404, 'Connector not found');
    row = updated;
  }

  const state = randomBytes(24).toString('base64url');
  const codeVerifier = createCodeVerifier();
  await createOAuthState(db, {
    state,
    userId,
    connectorId: row.id,
    flow: 'native',
    codeVerifier,
    returnTo: safeReturnTo(input.returnTo),
    expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
  });

  const authorizationUrl = buildAuthorizationUrl(provider, {
    clientId: client.clientId,
    redirectUri: env.connectors.redirectUri,
    state,
    scopes,
    codeChallenge: createCodeChallenge(codeVerifier),
  });

  return { connector: toSummary(row), authorizationUrl };
}

export interface OAuthCallbackInput {
  state?: string;
  code?: string;
  error?: string;
}

export interface OAuthCallbackResult {
  connectorId: string;
  identifier: string;
  returnTo: string;
  connector: ConnectorSummary;
}

export interface OAuthCallbackOptions {
  fetch?: typeof fetch;
}

/** Handles a native OAuth callback: exchange, store tokens, sync the manifest. */
export async function handleNativeOAuthCallback(
  db: Database,
  input: OAuthCallbackInput,
  options: OAuthCallbackOptions = {},
): Promise<OAuthCallbackResult> {
  if (input.state === undefined || input.state === '') {
    throw new ApiError(400, 'Missing OAuth state');
  }
  if (input.error !== undefined && input.error !== '') {
    const consumed = await consumeOAuthState(db, input.state);
    if (consumed?.connectorId != null) {
      const connector = await findConnectorByIdOnly(db, consumed.connectorId);
      if (connector !== null && connector.userId === consumed.userId) {
        await updateConnectorById(db, connector.id, connector.userId, {
          status: 'error',
          lastError: `Authorization failed (${input.error.slice(0, 64)})`,
        });
      }
    }
    throw new ApiError(400, `OAuth authorization failed: ${input.error.slice(0, 64)}`);
  }
  if (input.code === undefined || input.code === '') {
    throw new ApiError(400, 'Missing authorization code');
  }

  const consumed = await consumeOAuthState(db, input.state);
  if (consumed === null) throw new ApiError(400, 'OAuth state is invalid or expired');
  if (consumed.flow === 'mcp') {
    if (consumed.connectorId == null) throw new ApiError(400, 'OAuth state has no connector');
    const result = await handleMcpOAuthCallbackFromState(db, consumed, {
      code: input.code,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
    return {
      connectorId: result.connector.id,
      identifier: result.connector.identifier,
      returnTo: consumed.returnTo ?? safeReturnTo(undefined),
      connector: toSummary(result.connector),
    };
  }
  if (consumed.flow !== 'native' || consumed.connectorId == null) {
    throw new ApiError(400, 'OAuth state does not belong to a native connector');
  }
  const connector = await findConnectorByIdOnly(db, consumed.connectorId);
  if (connector === null || connector.userId !== consumed.userId) {
    throw new ApiError(404, 'Connector not found');
  }
  const providerValue = connector.authConfig.provider;
  if (typeof providerValue !== 'string' || !(OAUTH_PROVIDERS as readonly string[]).includes(providerValue)) {
    throw new ApiError(400, 'Connector has no OAuth provider');
  }
  const provider = providerValue as OAuthProvider;
  const clientIdValue = connector.authConfig.oauthClientId;
  if (typeof clientIdValue !== 'string' || clientIdValue === '') {
    throw new ApiError(400, 'OAuth client is no longer configured. Restart the connection.');
  }
  const client = await resolveOAuthClientById(db, consumed.userId, provider, clientIdValue);
  if (client === null) {
    await updateConnectorById(db, connector.id, connector.userId, {
      status: 'error',
      lastError: 'OAuth client changed. Reconnect the connector.',
    });
    throw new ApiError(400, 'OAuth client is no longer configured. Restart the connection.');
  }

  const tokens = await exchangeAuthorizationCode(provider, {
    clientId: client.clientId,
    clientSecret: client.clientSecret,
    code: input.code,
    redirectUri: env.connectors.redirectUri,
    ...(consumed.codeVerifier === null ? {} : { codeVerifier: consumed.codeVerifier }),
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
  const credentials = credentialsFromTokenSet(provider, client.clientId, tokens);

  let config = { ...connector.config };
  if (provider === 'google') {
    const pending = connector.authConfig.pendingServices;
    if (Array.isArray(pending)) {
      const services = pending.filter(isGoogleService);
      if (services.length > 0) config = { ...config, services };
    }
  } else {
    const resources = await getAtlassianAccessibleResources(tokens.accessToken, options.fetch);
    const site = resources[0];
    if (site === undefined) {
      await updateConnectorById(db, connector.id, connector.userId, {
        status: 'error',
        lastError: 'No accessible Jira site was found for this account.',
      });
      throw new ApiError(400, 'No accessible Jira site was found for this account');
    }
    config = { ...config, cloudId: site.id, siteUrl: site.url, siteName: site.name };
  }

  const connected = await storeCredentials(db, connector, credentials, { config });
  if (connected === null) throw new ApiError(404, 'Connector not found');

  await syncConnectorTools(db, connected.id, options);
  const synced = await findConnectorByIdOnly(db, connected.id);
  logger.info(
    { connectorId: connected.id, provider, userId: connected.userId },
    'connector connected',
  );
  return {
    connectorId: connected.id,
    identifier: connected.identifier,
    returnTo: consumed.returnTo ?? safeReturnTo(undefined),
    connector: toSummary(synced ?? connected),
  };
}

/** Refreshes `connectorTools` from the adapter manifest without touching permissions. */
export async function syncConnectorTools(
  db: Database,
  connectorId: string,
  options: OAuthCallbackOptions = {},
): Promise<ConnectorToolSummary[]> {
  const rows = await syncConnectorToolRows(db, connectorId, options);
  return rows.map(toToolSummary);
}

export async function listConnectorToolsForConnector(
  db: Database,
  userId: string,
  connectorId: string,
): Promise<ConnectorToolSummary[]> {
  const connector = await findConnectorById(db, connectorId, userId);
  if (connector === null) throw new ApiError(404, 'Connector not found');
  const rows = await listConnectorTools(db, connectorId);
  return rows.map(toToolSummary);
}

export async function updateConnectorToolPermission(
  db: Database,
  userId: string,
  connectorId: string,
  toolName: string,
  permission: (typeof TOOL_PERMISSIONS)[number],
): Promise<ConnectorToolSummary | null> {
  const connector = await findConnectorById(db, connectorId, userId);
  if (connector === null) return null;
  const updated = await updateToolPermission(db, connectorId, toolName, permission);
  return updated === null ? null : toToolSummary(updated);
}

export async function setConnectorEnabled(
  db: Database,
  userId: string,
  connectorId: string,
  enabled: boolean,
): Promise<ConnectorSummary | null> {
  const updated = await updateConnectorById(db, connectorId, userId, { enabled });
  return updated === null ? null : toSummary(updated);
}

export async function removeConnector(
  db: Database,
  userId: string,
  connectorId: string,
  options: OAuthCallbackOptions = {},
): Promise<boolean> {
  const connector = await findConnectorById(db, connectorId, userId);
  if (connector === null) return false;
  if (connector.kind === 'native') {
    await disconnectConnector(
      db,
      userId,
      connectorId,
      options.fetch === undefined ? {} : { fetchImpl: options.fetch },
    );
  }
  const removed = await deleteConnectorById(db, connectorId, userId);
  if (removed && connector.kind !== 'native') await mcpManager.invalidate(userId);
  return removed;
}
