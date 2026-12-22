import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  findOAuthClient: vi.fn(),
  listOAuthClientsByUser: vi.fn(),
  listConnectorsByUser: vi.fn(),
  upsertOAuthClient: vi.fn(),
  updateConnectorById: vi.fn(),
  deleteOAuthClient: vi.fn(),
  findConnectorByIdOnly: vi.fn(),
  claimConnectorRefreshLock: vi.fn(),
  releaseConnectorRefreshLock: vi.fn(),
}));

vi.mock('@mera/connectors', () => ({
  refreshAccessToken: vi.fn(),
  revokeToken: vi.fn(),
}));

import {
  deleteOAuthClient,
  findOAuthClient,
  listConnectorsByUser,
  listOAuthClientsByUser,
  updateConnectorById,
  upsertOAuthClient,
  type ConnectorRow,
  type Database,
  type OAuthClientRow,
} from '@mera/db';
import { encryptSecret } from '../../../common/crypto';
import {
  listOAuthClientSummaries,
  removeOAuthClient,
  resolveOAuthClient,
  saveOAuthClient,
} from '../clients';
import {
  encryptMcpCredentials,
  parseMcpCredentials,
  readMcpOAuthConfig,
} from '../mcpSpec';

const db = {} as Database;

function clientRow(over: Partial<OAuthClientRow> = {}): OAuthClientRow {
  return {
    id: 'oc-1',
    userId: 'user-1',
    provider: 'google',
    clientId: 'user-client-id',
    clientSecretEncrypted: encryptSecret('secret'),
    metadata: {},
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-02T00:00:00.000Z'),
    ...over,
  } as OAuthClientRow;
}

function connectorRow(over: Partial<ConnectorRow> = {}): ConnectorRow {
  return {
    id: 'conn-1',
    userId: 'user-1',
    kind: 'native',
    authConfig: { provider: 'google' },
    ...over,
  } as unknown as ConnectorRow;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listConnectorsByUser).mockResolvedValue([]);
  vi.mocked(updateConnectorById).mockResolvedValue(null);
});

describe('OAuth client resolution', () => {
  it('prefers the user override over the admin client', async () => {
    vi.mocked(findOAuthClient).mockResolvedValue(clientRow());
    const resolved = await resolveOAuthClient(db, 'user-1', 'google');
    expect(resolved).not.toBeNull();
    expect(resolved?.clientId).toBe('user-client-id');
    expect(resolved?.clientSecret).toBe('secret');
    expect(resolved?.source).toBe('user');
  });

  it('returns null when neither user nor admin client is configured', async () => {
    vi.mocked(findOAuthClient).mockResolvedValue(null);
    expect(await resolveOAuthClient(db, 'user-1', 'google')).toBeNull();
  });

  it('saves a user client encrypted and never exposes the secret', async () => {
    vi.mocked(findOAuthClient).mockResolvedValue(null);
    vi.mocked(upsertOAuthClient).mockResolvedValue(clientRow());
    vi.mocked(listOAuthClientsByUser).mockResolvedValue([clientRow()]);

    const summary = await saveOAuthClient(db, 'user-1', {
      provider: 'google',
      clientId: '  client-123 ',
      clientSecret: ' super-secret ',
    });

    const saved = vi.mocked(upsertOAuthClient).mock.calls[0]?.[1];
    expect(saved?.clientId).toBe('client-123');
    expect(saved?.clientSecretEncrypted).not.toBe('super-secret');
    expect(saved?.clientSecretEncrypted).not.toContain('super-secret');
    expect(summary).toMatchObject({ provider: 'google', source: 'user', clientId: 'user-client-id' });
    expect(JSON.stringify(summary)).not.toContain('super-secret');
  });

  it('invalidates native connectors when the client id changes', async () => {
    vi.mocked(findOAuthClient).mockResolvedValue(clientRow({ clientId: 'old-client' }));
    vi.mocked(upsertOAuthClient).mockResolvedValue(clientRow({ clientId: 'new-client' }));
    vi.mocked(listConnectorsByUser).mockResolvedValue([connectorRow()]);
    vi.mocked(listOAuthClientsByUser).mockResolvedValue([clientRow({ clientId: 'new-client' })]);

    await saveOAuthClient(db, 'user-1', {
      provider: 'google',
      clientId: 'new-client',
      clientSecret: 'secret',
    });

    expect(updateConnectorById).toHaveBeenCalledWith(db, 'conn-1', 'user-1', {
      credentialsEncrypted: null,
      tokenExpiresAt: null,
      refreshState: null,
      status: 'error',
      lastError: expect.stringContaining('Reconnect'),
    });
  });

  it('removes an override and invalidates that provider connectors', async () => {
    vi.mocked(deleteOAuthClient).mockResolvedValue(true);
    vi.mocked(listConnectorsByUser).mockResolvedValue([connectorRow()]);

    expect(await removeOAuthClient(db, 'user-1', 'google')).toBe(true);
    expect(updateConnectorById).toHaveBeenCalledTimes(1);

    vi.mocked(deleteOAuthClient).mockResolvedValue(false);
    vi.mocked(updateConnectorById).mockClear();
    expect(await removeOAuthClient(db, 'user-1', 'google')).toBe(false);
    expect(updateConnectorById).not.toHaveBeenCalled();
  });

  it('reports admin availability even when the user override is active', async () => {
    vi.mocked(listOAuthClientsByUser).mockResolvedValue([clientRow()]);
    const summaries = await listOAuthClientSummaries(db, 'user-1');
    expect(summaries.map((entry) => entry.provider)).toEqual(['google', 'atlassian']);
    expect(summaries[0]).toMatchObject({
      provider: 'google',
      configured: true,
      source: 'user',
      hasSecret: true,
    });
  });
});

describe('MCP credentials helpers', () => {
  it('round-trips encrypted headers credentials', () => {
    const encrypted = encryptMcpCredentials({
      kind: 'headers',
      headers: { Authorization: 'Bearer abc' },
    });
    expect(encrypted).not.toContain('Bearer abc');
    const parsed = parseMcpCredentials({
      id: 'conn-1',
      credentialsEncrypted: encrypted,
      authConfig: {},
      config: {},
    } as unknown as ConnectorRow);
    expect(parsed).toEqual({ kind: 'headers', headers: { Authorization: 'Bearer abc' } });
  });

  it('reads MCP OAuth config from authConfig', () => {
    const row = {
      authConfig: {
        provider: 'mcp',
        oauth: {
          authorizationEndpoint: 'https://auth.example.com/authorize',
          tokenEndpoint: 'https://auth.example.com/token',
          clientId: 'client-1',
          scheme: 'dcr',
          scopes: ['read', 5],
          resource: 'https://mcp.example.com/mcp',
        },
      },
    } as unknown as ConnectorRow;
    expect(readMcpOAuthConfig(row)).toEqual({
      authorizationEndpoint: 'https://auth.example.com/authorize',
      tokenEndpoint: 'https://auth.example.com/token',
      clientId: 'client-1',
      scheme: 'dcr',
      scopes: ['read'],
      resource: 'https://mcp.example.com/mcp',
    });
  });

  it('returns null for invalid OAuth config', () => {
    expect(readMcpOAuthConfig({ authConfig: { oauth: { clientId: 'x' } } } as unknown as ConnectorRow)).toBeNull();
  });
});
