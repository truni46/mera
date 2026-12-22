import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  upsertMarketplaceServers: vi.fn(),
  deleteMissingMarketplaceServers: vi.fn(),
  listMarketplaceServers: vi.fn(),
  findMarketplaceServer: vi.fn(),
}));

vi.mock('../../connector', () => ({
  installMcpConnector: vi.fn(),
  toSummary: vi.fn((row: { id: string; name: string }) => row),
}));

import {
  deleteMissingMarketplaceServers,
  findMarketplaceServer,
  listMarketplaceServers,
  upsertMarketplaceServers,
  type Database,
  type MarketplaceServerRow,
} from '@mera/db';
import { installMcpConnector } from '../../connector';
import {
  installMarketplaceServer,
  listMarketplaceServersForUser,
  OfficialMcpRegistrySource,
  syncMarketplace,
} from '../index';

const db = {} as Database;

function registryResponse(servers: unknown[], nextCursor?: string): Response {
  return new Response(
    JSON.stringify({
      servers,
      metadata: nextCursor === undefined ? {} : { nextCursor },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

const sampleEntry = {
  server: {
    name: 'io.example/demo',
    title: 'Demo Server',
    description: 'A demo MCP server',
    version: '1.2.3',
    websiteUrl: 'https://example.com',
    repository: { url: 'https://github.com/example/demo' },
    icons: [{ src: 'https://example.com/icon.png' }],
    remotes: [
      { type: 'streamable-http', url: 'https://mcp.example.com/mcp' },
      { type: 'stdio', url: 'https://ignored.example.com' },
    ],
    packages: [
      {
        registryType: 'npm',
        identifier: '@example/demo-mcp',
        version: '1.2.3',
        transport: { type: 'stdio' },
        environmentVariables: [
          { name: 'DEMO_KEY', description: 'API key', isRequired: true, isSecret: true },
        ],
      },
    ],
    categories: ['demo', 42],
  },
  _meta: {
    'io.modelcontextprotocol.registry/official': {
      status: 'active',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(upsertMarketplaceServers).mockResolvedValue([]);
  vi.mocked(deleteMissingMarketplaceServers).mockResolvedValue(0);
  vi.mocked(listMarketplaceServers).mockResolvedValue([]);
  vi.mocked(findMarketplaceServer).mockResolvedValue(null);
});

describe('OfficialMcpRegistrySource', () => {
  it('paginates and maps registry entries', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: unknown) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('cursor=page-2')) {
        return registryResponse([
          {
            server: { name: 'io.example/second', version: '2.0.0', description: 'Second' },
          },
        ]);
      }
      return registryResponse([sampleEntry], 'page-2');
    });
    const source = new OfficialMcpRegistrySource({
      registryUrl: 'https://registry.test/v0.1/',
      apiKey: '',
    });

    const entries = await source.fetchServers(fetchImpl as unknown as typeof fetch);

    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('https://registry.test/v0.1/servers');
    expect(calls[0]).toContain('version=latest');
    expect(calls[1]).toContain('cursor=page-2');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      name: 'io.example/demo',
      version: '1.2.3',
      title: 'Demo Server',
      description: 'A demo MCP server',
      iconUrl: 'https://example.com/icon.png',
      homepage: 'https://example.com',
      repoUrl: 'https://github.com/example/demo',
      categories: ['demo'],
      status: 'active',
    });
    expect(entries[0]?.remotes).toEqual([
      { type: 'streamable-http', url: 'https://mcp.example.com/mcp' },
    ]);
    expect(entries[0]?.packages).toEqual([
      expect.objectContaining({
        registryType: 'npm',
        identifier: '@example/demo-mcp',
        transportType: 'stdio',
        envVars: [
          {
            name: 'DEMO_KEY',
            description: 'API key',
            isRequired: true,
            isSecret: true,
          },
        ],
      }),
    ]);
  });

  it('throws a 502-style ApiError when the registry is unavailable', async () => {
    const source = new OfficialMcpRegistrySource({ registryUrl: 'https://registry.test/v0.1' });
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 503 }));
    await expect(
      source.fetchServers(fetchImpl as unknown as typeof fetch),
    ).rejects.toMatchObject({ status: 502 });
  });
});

describe('syncMarketplace', () => {
  it('upserts entries and removes missing servers', async () => {
    const fetchImpl = vi.fn(async () => registryResponse([sampleEntry]));
    vi.mocked(deleteMissingMarketplaceServers).mockResolvedValue(3);

    const result = await syncMarketplace(db, {
      source: new OfficialMcpRegistrySource({ registryUrl: 'https://registry.test/v0.1' }),
      fetch: fetchImpl as unknown as typeof fetch,
    });

    expect(result.synced).toBe(1);
    expect(result.removed).toBe(3);
    expect(upsertMarketplaceServers).toHaveBeenCalledWith(
      db,
      [expect.objectContaining({ name: 'io.example/demo', version: '1.2.3' })],
    );
    expect(deleteMissingMarketplaceServers).toHaveBeenCalledWith(db, ['io.example/demo']);
  });
});

describe('listMarketplaceServersForUser', () => {
  it('lists curated entries first and skips duplicate registry rows', async () => {
    const rows: MarketplaceServerRow[] = [
      {
        name: 'context7',
        version: '1.0.0',
        title: 'Context7 Registry',
        description: 'Duplicate',
        iconUrl: null,
        homepage: null,
        repoUrl: null,
        remotes: [],
        packages: [],
        categories: [],
        status: 'active',
        registryUpdatedAt: null,
        syncedAt: new Date('2026-12-01T00:00:00.000Z'),
      } as unknown as MarketplaceServerRow,
      {
        name: 'io.example/demo',
        version: '1.2.3',
        title: 'Demo Server',
        description: 'A demo MCP server',
        iconUrl: null,
        homepage: null,
        repoUrl: null,
        remotes: [{ type: 'streamable-http', url: 'https://mcp.example.com/mcp' }],
        packages: [],
        categories: [],
        status: 'active',
        registryUpdatedAt: null,
        syncedAt: new Date('2026-12-01T00:00:00.000Z'),
      } as unknown as MarketplaceServerRow,
    ];
    vi.mocked(listMarketplaceServers).mockImplementation(async (_db, options) => {
      if (options?.query !== undefined) {
        const needle = options.query.toLowerCase();
        return rows.filter((row) => row.name.toLowerCase().includes(needle));
      }
      return rows;
    });

    const all = await listMarketplaceServersForUser(db, { limit: 50 });
    expect(all.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['context7', 'linear', 'notion', 'io.example/demo']),
    );
    expect(all.find((entry) => entry.name === 'context7')?.curated).toBe(true);
    expect(all.find((entry) => entry.name === 'context7')?.title).toBe('Context7');
    expect(all.filter((entry) => entry.name === 'context7')).toHaveLength(1);

    const filtered = await listMarketplaceServersForUser(db, { query: 'context' });
    expect(filtered.map((entry) => entry.name)).toEqual(['context7']);
  });
});

describe('installMarketplaceServer', () => {
  it('installs a curated remote server as an HTTP MCP connector', async () => {
    vi.mocked(installMcpConnector).mockResolvedValue({
      connector: { id: 'conn-1', name: 'Context7' } as never,
    });

    const result = await installMarketplaceServer(db, 'user-1', { name: 'context7' });

    expect(installMcpConnector).toHaveBeenCalledWith(
      db,
      'user-1',
      expect.objectContaining({
        transport: 'http',
        url: 'https://mcp.context7.com/mcp',
        marketplaceName: 'context7',
        name: 'Context7',
      }),
    );
    expect(result.connector).toMatchObject({ id: 'conn-1' });
  });

  it('derives an npx stdio command for registry packages', async () => {
    vi.mocked(findMarketplaceServer).mockResolvedValue({
      name: 'io.example/stdio-only',
      version: '1.0.0',
      title: 'Stdio Only',
      description: 'Package server',
      iconUrl: null,
      homepage: null,
      repoUrl: null,
      remotes: [],
      packages: [
        {
          registryType: 'npm',
          identifier: '@example/stdio-mcp',
          transportType: 'stdio',
          envVars: [],
        },
      ],
      categories: [],
      status: 'active',
      registryUpdatedAt: null,
      syncedAt: new Date(),
    } as unknown as MarketplaceServerRow);
    vi.mocked(installMcpConnector).mockResolvedValue({
      connector: { id: 'conn-2', name: 'Stdio Only' } as never,
    });

    await installMarketplaceServer(db, 'user-1', {
      name: 'io.example/stdio-only',
      env: { TOKEN: 'secret' },
    });

    expect(installMcpConnector).toHaveBeenCalledWith(
      db,
      'user-1',
      expect.objectContaining({
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@example/stdio-mcp'],
        env: { TOKEN: 'secret' },
      }),
    );
  });

  it('rejects unknown marketplace servers', async () => {
    await expect(
      installMarketplaceServer(db, 'user-1', { name: 'does-not-exist' }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
