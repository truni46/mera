import { env, logger } from '@mera/config';
import {
  deleteOAuthClient,
  findOAuthClient,
  listConnectorsByUser,
  listOAuthClientsByUser,
  upsertOAuthClient,
  updateConnectorById,
  type Database,
  type OAuthClientRow,
  type OAuthProvider,
} from '@mera/db';
import { decryptSecret, encryptSecret } from '../../common/crypto';
import { ApiError } from '../../common/errors';

const PROVIDERS: readonly OAuthProvider[] = ['google', 'atlassian'];

export interface OAuthClientSummary {
  provider: OAuthProvider;
  configured: boolean;
  source: 'user' | 'admin' | null;
  clientId: string | null;
  hasSecret: boolean;
  updatedAt: string | null;
  adminAvailable: boolean;
}

export interface ResolvedOAuthClient {
  clientId: string;
  clientSecret: string;
  source: 'user' | 'admin';
}

export interface SaveOAuthClientInput {
  provider: OAuthProvider;
  clientId: string;
  clientSecret: string;
}

function adminClient(provider: OAuthProvider): ResolvedOAuthClient | null {
  const config = provider === 'google' ? env.connectors.oauth.google : env.connectors.oauth.jira;
  if (config.clientId === '' || config.clientSecret === '') return null;
  return { clientId: config.clientId, clientSecret: config.clientSecret, source: 'admin' };
}

function userClient(row: OAuthClientRow): ResolvedOAuthClient {
  return {
    clientId: row.clientId,
    clientSecret: decryptSecret(row.clientSecretEncrypted),
    source: 'user',
  };
}

export async function listOAuthClientSummaries(
  db: Database,
  userId: string,
): Promise<OAuthClientSummary[]> {
  const rows = await listOAuthClientsByUser(db, userId);
  const byProvider = new Map(rows.map((row) => [row.provider, row]));
  return PROVIDERS.map((provider) => {
    const row = byProvider.get(provider);
    const admin = adminClient(provider);
    if (row !== undefined) {
      return {
        provider,
        configured: true,
        source: 'user',
        clientId: row.clientId,
        hasSecret: row.clientSecretEncrypted !== '',
        updatedAt: row.updatedAt.toISOString(),
        adminAvailable: admin !== null,
      };
    }
    return {
      provider,
      configured: admin !== null,
      source: admin === null ? null : 'admin',
      clientId: admin?.clientId ?? null,
      hasSecret: admin !== null,
      updatedAt: null,
      adminAvailable: admin !== null,
    };
  });
}

/**
 * Resolution order for a new authorization: the user's own client, then the
 * deployment admin client. Returns null when neither is configured.
 */
export async function resolveOAuthClient(
  db: Database,
  userId: string,
  provider: OAuthProvider,
): Promise<ResolvedOAuthClient | null> {
  const row = await findOAuthClient(db, userId, provider);
  if (row !== null) return userClient(row);
  return adminClient(provider);
}

/**
 * Resolves the client bound to tokens already issued with `clientId`. Never
 * silently switches to a different client: a missing match means reconnect.
 */
export async function resolveOAuthClientById(
  db: Database,
  userId: string,
  provider: OAuthProvider,
  clientId: string,
): Promise<ResolvedOAuthClient | null> {
  const row = await findOAuthClient(db, userId, provider);
  if (row !== null && row.clientId === clientId) return userClient(row);
  const admin = adminClient(provider);
  if (admin !== null && admin.clientId === clientId) return admin;
  return null;
}

async function invalidateProviderConnectors(
  db: Database,
  userId: string,
  provider: OAuthProvider,
  reason: string,
): Promise<void> {
  const connectors = await listConnectorsByUser(db, userId);
  for (const connector of connectors) {
    if (connector.kind !== 'native') continue;
    if (connector.authConfig.provider !== provider) continue;
    await updateConnectorById(db, connector.id, userId, {
      credentialsEncrypted: null,
      tokenExpiresAt: null,
      refreshState: null,
      status: 'error',
      lastError: reason,
    });
  }
}

export async function saveOAuthClient(
  db: Database,
  userId: string,
  input: SaveOAuthClientInput,
): Promise<OAuthClientSummary> {
  const clientId = input.clientId.trim();
  const clientSecret = input.clientSecret.trim();
  if (clientId === '' || clientSecret === '') {
    throw new ApiError(422, 'Client ID and client secret are required');
  }
  const previous = await findOAuthClient(db, userId, input.provider);
  await upsertOAuthClient(db, {
    userId,
    provider: input.provider,
    clientId,
    clientSecretEncrypted: encryptSecret(clientSecret),
    metadata: {},
  });
  if (previous !== null && previous.clientId !== clientId) {
    await invalidateProviderConnectors(
      db,
      userId,
      input.provider,
      'OAuth client changed. Reconnect the connector.',
    );
  }
  logger.info({ provider: input.provider, userId }, 'saved user OAuth client');
  const summaries = await listOAuthClientSummaries(db, userId);
  const summary = summaries.find((entry) => entry.provider === input.provider);
  if (summary === undefined) throw new Error('OAuth client summary missing after save');
  return summary;
}

export async function removeOAuthClient(
  db: Database,
  userId: string,
  provider: OAuthProvider,
): Promise<boolean> {
  const removed = await deleteOAuthClient(db, userId, provider);
  if (removed) {
    await invalidateProviderConnectors(
      db,
      userId,
      provider,
      'OAuth client removed. Reconnect the connector.',
    );
    logger.info({ provider, userId }, 'removed user OAuth client');
  }
  return removed;
}
