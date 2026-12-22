import { randomUUID } from 'node:crypto';
import { logger } from '@mera/config';
import {
  claimConnectorRefreshLock,
  findConnectorById,
  findConnectorByIdOnly,
  releaseConnectorRefreshLock,
  updateConnectorById,
  type ConnectorRow,
  type Database,
  type OAuthProvider,
} from '@mera/db';
import { refreshAccessToken, revokeToken, type NormalizedTokenSet } from '@mera/connectors';
import { ToolSourceError } from '@mera/tools';
import { decryptSecret, encryptSecret } from '../../common/crypto';
import { resolveOAuthClientById } from './clients';
import { mcpManager } from './mcpSpec';

/** Plaintext credentials kept only encrypted in `connectors.credentialsEncrypted`. */
export interface NativeConnectorCredentials {
  provider: OAuthProvider;
  clientId: string;
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  scope?: string;
  expiresAt?: string;
}

const REFRESH_WINDOW_MS = 60_000;
const REFRESH_LOCK_TTL_MS = 30_000;
const REFRESH_WAIT_ATTEMPTS = 10;
const REFRESH_WAIT_MS = 200;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseCredentials(row: ConnectorRow): NativeConnectorCredentials | null {
  if (row.credentialsEncrypted === null || row.credentialsEncrypted === '') return null;
  try {
    const parsed = JSON.parse(decryptSecret(row.credentialsEncrypted)) as unknown;
    if (parsed === null || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.accessToken !== 'string' || record.accessToken === '') return null;
    if (record.provider !== 'google' && record.provider !== 'atlassian') return null;
    if (typeof record.clientId !== 'string' || record.clientId === '') return null;
    return {
      provider: record.provider,
      clientId: record.clientId,
      accessToken: record.accessToken,
      tokenType: typeof record.tokenType === 'string' ? record.tokenType : 'Bearer',
      ...(typeof record.refreshToken === 'string' && record.refreshToken !== ''
        ? { refreshToken: record.refreshToken }
        : {}),
      ...(typeof record.scope === 'string' && record.scope !== '' ? { scope: record.scope } : {}),
      ...(typeof record.expiresAt === 'string' && record.expiresAt !== ''
        ? { expiresAt: record.expiresAt }
        : {}),
    };
  } catch (error) {
    logger.error({ err: error }, 'failed to parse connector credentials');
    return null;
  }
}

export function credentialsFromTokenSet(
  provider: OAuthProvider,
  clientId: string,
  tokens: NormalizedTokenSet,
  previous?: NativeConnectorCredentials,
): NativeConnectorCredentials {
  const refreshToken = tokens.refreshToken ?? previous?.refreshToken;
  return {
    provider,
    clientId,
    accessToken: tokens.accessToken,
    tokenType: tokens.tokenType,
    expiresAt: tokens.expiresAt,
    ...(refreshToken === undefined ? {} : { refreshToken }),
    ...(tokens.scope === undefined ? {} : { scope: tokens.scope }),
  };
}

export function isAccessTokenFresh(
  credentials: NativeConnectorCredentials,
  now = Date.now(),
): boolean {
  if (credentials.expiresAt === undefined) return true;
  const expiresAt = Date.parse(credentials.expiresAt);
  if (Number.isNaN(expiresAt)) return false;
  return expiresAt - now > REFRESH_WINDOW_MS;
}

export async function storeCredentials(
  db: Database,
  connector: ConnectorRow,
  credentials: NativeConnectorCredentials,
  patch: { config?: Record<string, unknown> } = {},
): Promise<ConnectorRow | null> {
  const expiresAt = credentials.expiresAt === undefined ? null : new Date(credentials.expiresAt);
  return updateConnectorById(db, connector.id, connector.userId, {
    credentialsEncrypted: encryptSecret(JSON.stringify(credentials)),
    tokenExpiresAt: expiresAt,
    refreshState: null,
    status: 'connected',
    lastError: null,
    ...(patch.config === undefined ? {} : { config: patch.config }),
  });
}

async function markReconnectRequired(
  db: Database,
  connector: ConnectorRow,
  message: string,
): Promise<void> {
  await updateConnectorById(db, connector.id, connector.userId, {
    status: 'error',
    lastError: message,
    refreshState: null,
  });
}

export interface EnsureFreshTokenOptions {
  fetchImpl?: typeof fetch;
}

/**
 * Returns a usable access token, refreshing when it expires within 60s. The
 * refresh is guarded by a DB lock so rotating refresh tokens (Jira) are never
 * double-spent across concurrent callers or server instances.
 */
export async function ensureFreshToken(
  db: Database,
  connector: ConnectorRow,
  options: EnsureFreshTokenOptions = {},
): Promise<string> {
  const current = parseCredentials(connector);
  if (current === null) {
    throw new ToolSourceError(
      'authorization',
      'Connector is not connected. Reconnect it in Settings.',
      { retryable: false },
    );
  }
  if (isAccessTokenFresh(current)) return current.accessToken;

  const owner = randomUUID();
  let claimed: ConnectorRow | null;
  try {
    claimed = await claimConnectorRefreshLock(db, connector.id, owner, REFRESH_LOCK_TTL_MS);
  } catch (error) {
    logger.error({ err: error, connectorId: connector.id }, 'failed to claim token refresh lock');
    throw new ToolSourceError('connection', 'Could not lock the connector for token refresh.');
  }

  if (claimed === null) {
    for (let attempt = 0; attempt < REFRESH_WAIT_ATTEMPTS; attempt += 1) {
      await delay(REFRESH_WAIT_MS);
      const freshRow = await findConnectorByIdOnly(db, connector.id);
      const fresh = freshRow === null ? null : parseCredentials(freshRow);
      if (fresh !== null && isAccessTokenFresh(fresh)) return fresh.accessToken;
    }
    throw new ToolSourceError(
      'connection',
      'Connector token refresh is already in progress. Try again.',
    );
  }

  const latest = parseCredentials(claimed);
  if (latest === null) {
    await releaseConnectorRefreshLock(db, connector.id, owner);
    throw new ToolSourceError('authorization', 'Connector credentials are missing. Reconnect it.', {
      retryable: false,
    });
  }
  if (isAccessTokenFresh(latest)) {
    await releaseConnectorRefreshLock(db, connector.id, owner);
    return latest.accessToken;
  }
  if (latest.refreshToken === undefined) {
    await releaseConnectorRefreshLock(db, connector.id, owner);
    await markReconnectRequired(db, claimed, 'Token expired. Reconnect the connector.');
    throw new ToolSourceError(
      'authorization',
      'Connector token expired and cannot be refreshed. Reconnect it.',
      { retryable: false },
    );
  }

  try {
    const client = await resolveOAuthClientById(
      db,
      claimed.userId,
      latest.provider,
      latest.clientId,
    );
    if (client === null) {
      const message = 'OAuth client changed. Reconnect the connector.';
      await markReconnectRequired(db, claimed, message);
      throw new ToolSourceError('authorization', message, { retryable: false });
    }
    const tokens = await refreshAccessToken(latest.provider, {
      clientId: client.clientId,
      clientSecret: client.clientSecret,
      refreshToken: latest.refreshToken,
      ...(options.fetchImpl === undefined ? {} : { fetch: options.fetchImpl }),
    });
    const next = credentialsFromTokenSet(latest.provider, latest.clientId, tokens, latest);
    await storeCredentials(db, claimed, next);
    logger.info(
      { connectorId: claimed.id, provider: latest.provider },
      'connector access token refreshed',
    );
    return next.accessToken;
  } catch (error) {
    await releaseConnectorRefreshLock(db, connector.id, owner);
    if (error instanceof ToolSourceError && error.code === 'authorization') {
      await markReconnectRequired(db, claimed, error.message);
    }
    logger.warn(
      { connectorId: claimed.id, code: error instanceof ToolSourceError ? error.code : 'unknown' },
      'connector token refresh failed',
    );
    throw error;
  }
}

export async function disconnectConnector(
  db: Database,
  userId: string,
  connectorId: string,
  options: { fetchImpl?: typeof fetch } = {},
): Promise<boolean> {
  const connector = await findConnectorById(db, connectorId, userId);
  if (connector === null) return false;
  const credentials = connector.kind === 'native' ? parseCredentials(connector) : null;
  if (credentials !== null && credentials.provider === 'google') {
    try {
      await revokeToken(
        credentials.provider,
        credentials.refreshToken ?? credentials.accessToken,
        options.fetchImpl,
      );
    } catch (error) {
      logger.warn(
        { connectorId, code: error instanceof ToolSourceError ? error.code : 'unknown' },
        'failed to revoke connector token',
      );
    }
  }
  await updateConnectorById(db, connectorId, userId, {
    status: 'disconnected',
    credentialsEncrypted: null,
    tokenExpiresAt: null,
    refreshState: null,
    lastError: null,
  });
  await mcpManager.invalidate(userId);
  return true;
}
