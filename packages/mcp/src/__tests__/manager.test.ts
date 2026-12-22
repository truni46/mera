import { describe, expect, it, vi } from 'vitest';
import { ToolSourceError } from '@mera/tools';
import type { ToolDescriptor } from '@mera/tools';
import {
  McpClientManager,
  createMcpToolSource,
  normalizeMcpCallResult,
  type ConnectedMcpClient,
  type McpConnectionSpec,
  type McpServerTool,
} from '../index';

function httpSpec(overrides: Record<string, unknown> = {}): McpConnectionSpec {
  return {
    transport: 'http',
    url: 'https://mcp.example.com/mcp',
    headers: { authorization: 'Bearer token-1' },
    ...overrides,
  } as McpConnectionSpec;
}

function fakeClient(options: {
  tools?: McpServerTool[];
  callTool?: ConnectedMcpClient['callTool'];
} = {}) {
  const tools: McpServerTool[] = options.tools ?? [
    {
      name: 'search',
      description: 'Search docs',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'delete_page',
      description: 'Delete a page',
      inputSchema: { type: 'object', properties: {} },
      annotations: { destructiveHint: true },
    },
  ];
  let toolsChanged: (() => void) | undefined;
  const client: ConnectedMcpClient = {
    listTools: vi.fn(async () => ({ tools: [...tools] })),
    callTool:
      options.callTool ??
      vi.fn(async () => ({ content: [{ type: 'text', text: 'ok' }] })),
    onToolsChanged: (handler) => {
      toolsChanged = handler;
    },
    close: vi.fn(async () => {}),
  };
  return { client, triggerToolsChanged: () => toolsChanged?.() };
}

describe('McpClientManager', () => {
  it('caches sessions by owner and auth fingerprint', async () => {
    let created = 0;
    const clients: ConnectedMcpClient[] = [];
    const connect = vi.fn(async () => {
      created += 1;
      const fake = fakeClient();
      clients.push(fake.client);
      return fake.client;
    });
    const manager = new McpClientManager({ connect });

    const first = await manager.listTools(httpSpec(), 'user-1');
    const second = await manager.listTools(httpSpec(), 'user-1');
    expect(first).toHaveLength(2);
    expect(second).toBe(first);
    expect(created).toBe(1);
    expect(connect).toHaveBeenCalledTimes(1);

    // Different owner -> separate session.
    await manager.listTools(httpSpec(), 'user-2');
    expect(created).toBe(2);

    // Different auth header -> new fingerprint -> new session.
    await manager.listTools(httpSpec({ headers: { authorization: 'Bearer token-2' } }), 'user-1');
    expect(created).toBe(3);
    expect(clients).toHaveLength(3);
    await manager.dispose();
  });

  it('invalidates the cached tool list when tools/list_changed fires', async () => {
    const fake = fakeClient();
    const onToolsChanged = vi.fn();
    const manager = new McpClientManager(
      { connect: async () => fake.client },
      { onToolsChanged },
    );
    const first = await manager.listTools(httpSpec(), 'user-1');
    expect(first).toHaveLength(2);
    expect(fake.client.listTools).toHaveBeenCalledTimes(1);

    fake.triggerToolsChanged();
    expect(onToolsChanged).toHaveBeenCalledTimes(1);

    const second = await manager.listTools(httpSpec(), 'user-1');
    expect(fake.client.listTools).toHaveBeenCalledTimes(2);
    expect(second).toHaveLength(2);
    await manager.dispose();
  });

  it('reconnects once on a stale session and retries the call', async () => {
    let attempt = 0;
    const staleError = Object.assign(new Error('Session not found'), { code: 404 });
    const connect = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        return fakeClient({
          callTool: vi.fn(async () => {
            throw staleError;
          }),
        }).client;
      }
      return fakeClient({
        callTool: vi.fn(async () => ({ content: [{ type: 'text', text: 'recovered' }] })),
      }).client;
    });
    const manager = new McpClientManager({ connect });

    const result = await manager.callTool(httpSpec(), 'user-1', 'search', { query: 'x' });
    expect(result.output).toBe('recovered');
    expect(connect).toHaveBeenCalledTimes(2);
    await manager.dispose();
  });

  it('does not retry authorization or validation errors', async () => {
    const connect = vi.fn(async () =>
      fakeClient({
        callTool: vi.fn(async () => {
          throw new ToolSourceError('authorization', 'MCP server rejected the authorization');
        }),
      }).client,
    );
    const manager = new McpClientManager({ connect });
    await expect(manager.callTool(httpSpec(), 'user-1', 'search', {})).rejects.toMatchObject({
      code: 'authorization',
    });
    expect(connect).toHaveBeenCalledTimes(1);
    await manager.dispose();
  });

  it('evicts idle sessions after the TTL', async () => {
    let now = 1_000;
    const fake = fakeClient();
    const connect = vi.fn(async () => fake.client);
    const manager = new McpClientManager({
      connect,
      sessionIdleTtlMs: 500,
      now: () => now,
    });
    await manager.listTools(httpSpec(), 'user-1');
    expect(manager.size).toBe(1);
    now = 2_000;
    expect(await manager.evictIdle()).toBe(1);
    expect(manager.size).toBe(0);
    expect(fake.client.close).toHaveBeenCalledTimes(1);

    await manager.listTools(httpSpec(), 'user-1');
    expect(connect).toHaveBeenCalledTimes(2);
    await manager.dispose();
  });

  it('refuses stdio when the stdio policy is disabled', async () => {
    const manager = new McpClientManager();
    const spec: McpConnectionSpec = { transport: 'stdio', command: 'npx', args: ['server'] };
    await expect(manager.listTools(spec, 'user-1')).rejects.toMatchObject({ code: 'disabled' });
    await manager.dispose();
  });

  it('normalizes text, artifacts and errors', () => {
    const normalized = normalizeMcpCallResult(
      {
        content: [
          { type: 'text', text: 'hello' },
          { type: 'image', mimeType: 'image/png', data: 'AAAA' },
        ],
      },
      { maxOutputBytes: 1024 },
    );
    expect(normalized.output).toBe('hello');
    expect(normalized.error).toBe(false);
    expect(normalized.artifacts).toEqual([
      { mimeType: 'image/png', url: 'data:image/png;base64,AAAA' },
    ]);

    const structured = normalizeMcpCallResult(
      { structuredContent: { answer: 42 }, isError: false },
      { maxOutputBytes: 1024 },
    );
    expect(structured.output).toBe('{"answer":42}');

    const failed = normalizeMcpCallResult(
      { content: [{ type: 'text', text: 'boom' }], isError: true },
      { maxOutputBytes: 1024 },
    );
    expect(failed).toMatchObject({ output: 'boom', error: true });

    const truncated = normalizeMcpCallResult(
      { content: [{ type: 'text', text: 'x'.repeat(50) }] },
      { maxOutputBytes: 10 },
    );
    expect(Buffer.byteLength(truncated.output, 'utf8')).toBeLessThanOrEqual(10);
  });
});

describe('createMcpToolSource', () => {
  it('maps descriptors with wire names and policies, and executes through the manager', async () => {
    const fake = fakeClient();
    const manager = new McpClientManager({ connect: async () => fake.client });
    const source = createMcpToolSource({
      id: 'connector-row-1',
      sourceId: 'mcp-docs',
      owner: 'user-1',
      spec: httpSpec(),
      manager,
    });
    expect(source.kind).toBe('mcp');
    expect(source.id).toBe('connector-row-1');

    const descriptors = await source.listTools({ userId: 'user-1' });
    const byName = new Map(descriptors.map((descriptor) => [descriptor.originalName, descriptor]));
    const search = byName.get('search');
    expect(search?.name).toBe('mcp-docs____search');
    expect(search?.permission).toBe('auto');
    expect(search?.metadata?.category).toBe('read');
    const deletePage = byName.get('delete_page');
    expect(deletePage?.permission).toBe('needs_approval');
    expect(deletePage?.metadata?.category).toBe('delete');

    const result = await source.execute(deletePage as ToolDescriptor, {}, { userId: 'user-1' });
    expect(result).toMatchObject({ output: 'ok', error: false });
    expect(fake.client.callTool).toHaveBeenCalledWith(
      { name: 'delete_page', arguments: {} },
      expect.anything(),
    );
    await manager.dispose();
  });

  it('resolves a dynamic spec per call', async () => {
    const connect = vi.fn(async () => fakeClient().client);
    const manager = new McpClientManager({ connect });
    const specFn = vi.fn(async () => httpSpec());
    const source = createMcpToolSource({
      id: 'row',
      sourceId: 'mcp-docs',
      owner: 'user-1',
      spec: specFn,
      manager,
    });
    await source.listTools({ userId: 'user-1' });
    expect(specFn).toHaveBeenCalledTimes(1);
    await manager.dispose();
  });
});
