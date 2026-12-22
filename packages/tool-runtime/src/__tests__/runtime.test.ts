import { describe, expect, it, vi } from 'vitest';
import { buildWireName, ToolSourceError } from '@mera/tools';
import type {
  ToolDefinition,
  ToolDescriptor,
  ToolExecuteContext,
  ToolExecuteResult,
  ToolRunResult,
  ToolSource,
  ToolSourceContext,
  ToolSourceKind,
} from '@mera/tools';
import { ToolRuntime } from '../index';
import type { ToolRuntimeHooks, ToolRuntimeLogger } from '../index';

type AfterInfo = Parameters<NonNullable<ToolRuntimeHooks['afterExecute']>>[0];

function makeDescriptor(
  sourceId: string,
  originalName: string,
  overrides: Partial<ToolDescriptor> = {},
): ToolDescriptor {
  return {
    name: buildWireName(sourceId, originalName),
    displayName: originalName,
    description: `${originalName} tool`,
    parameters: { type: 'object', properties: {} },
    source: 'builtin',
    sourceId,
    originalName,
    permission: 'auto',
    ...overrides,
  };
}

function makeSource(
  id: string,
  listTools: ToolSource['listTools'],
  execute: ToolSource['execute'] = async () => 'ok',
  kind: ToolSourceKind = 'builtin',
): ToolSource {
  return { kind, id, listTools, execute };
}

function makeLogger(): ToolRuntimeLogger & {
  warn: ReturnType<typeof vi.fn<(obj: unknown, msg?: string) => void>>;
  error: ReturnType<typeof vi.fn<(obj: unknown, msg?: string) => void>>;
} {
  return {
    warn: vi.fn<(obj: unknown, msg?: string) => void>(),
    error: vi.fn<(obj: unknown, msg?: string) => void>(),
  };
}

const baseCtx: ToolSourceContext = { userId: 'user-1' };

const callContext = (name: string) => ({
  call: { id: 'call-1', name, args: {} },
});

/** The gateway always resolves to a normalized result object, never a bare string. */
async function run(
  definition: ToolDefinition,
  args: Record<string, unknown> = {},
  context?: ToolExecuteContext,
): Promise<ToolRunResult> {
  const result = await definition.execute(args, context);
  if (typeof result === 'string') {
    throw new Error(`Expected normalized result, got string: ${result}`);
  }
  return result;
}

describe('ToolRuntime.buildTurn', () => {
  it('filters disabled tools and resolves grants by wire or original name', async () => {
    const calc = makeDescriptor('builtin', 'calculator');
    const currentTime = makeDescriptor('builtin', 'current_time', { permission: 'needs_approval' });
    const secret = makeDescriptor('builtin', 'secret', { permission: 'disabled' });
    const other = makeDescriptor('builtin', 'other');
    const calendar = makeDescriptor('google-workspace', 'calendar_create_event', {
      source: 'connector',
    });
    const disabledGoogle = makeDescriptor('google-workspace', 'calendar_delete', {
      source: 'connector',
      permission: 'disabled',
    });
    const runtime = new ToolRuntime({
      sources: [
        makeSource('builtin', async () => [calc, currentTime, secret, other]),
        makeSource(
          'google-workspace',
          async () => [calendar, disabledGoogle],
          undefined,
          'connector',
        ),
      ],
      logger: makeLogger(),
    });

    const turn = await runtime.buildTurn(
      [
        {
          sourceId: 'builtin',
          toolNames: ['calculator', buildWireName('builtin', 'current_time'), 'secret'],
        },
        { sourceId: 'google-workspace' },
      ],
      baseCtx,
    );

    expect(turn.descriptors).toEqual([calc, currentTime, calendar]);
    expect(turn.definitions.map((definition) => definition.name)).toEqual([
      'builtin____calculator',
      'builtin____current_time',
      'google-workspace____calendar_create_event',
    ]);
    expect(turn.descriptorFor('builtin____calculator')).toBe(calc);
    expect(turn.descriptorFor('missing')).toBeUndefined();
    expect(turn.approvalPredicate({ name: 'builtin____current_time' })).toBe(true);
    expect(turn.approvalPredicate({ name: 'builtin____calculator' })).toBe(false);
    expect(turn.approvalPredicate({ name: 'google-workspace____calendar_create_event' })).toBe(
      false,
    );
    expect(turn.approvalPredicate({ name: 'missing' })).toBe(false);
  });

  it('lists granted sources sequentially', async () => {
    const order: string[] = [];
    const first = makeDescriptor('first', 'one');
    const second = makeDescriptor('second', 'two');
    const runtime = new ToolRuntime({
      sources: [
        makeSource('first', async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          order.push('first');
          return [first];
        }),
        makeSource('second', async () => {
          order.push('second');
          return [second];
        }),
      ],
    });

    const turn = await runtime.buildTurn([{ sourceId: 'first' }, { sourceId: 'second' }], baseCtx);

    expect(order).toEqual(['first', 'second']);
    expect(turn.descriptors).toEqual([first, second]);
  });

  it('skips missing sources and sources whose listTools fails', async () => {
    const calc = makeDescriptor('builtin', 'calculator');
    const logger = makeLogger();
    const runtime = new ToolRuntime({
      sources: [
        makeSource('builtin', async () => [calc]),
        makeSource('broken', async () => {
          throw new ToolSourceError('authorization', 'refresh token expired');
        }),
      ],
      logger,
    });

    const turn = await runtime.buildTurn(
      [{ sourceId: 'missing' }, { sourceId: 'broken' }, { sourceId: 'builtin' }],
      baseCtx,
    );

    expect(turn.descriptors).toEqual([calc]);
    expect(logger.warn).toHaveBeenCalledWith(
      { sourceId: 'missing' },
      expect.stringContaining('not found'),
    );
    expect(logger.error).toHaveBeenCalledWith(
      { sourceId: 'broken', code: 'authorization' },
      expect.any(String),
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('refresh token expired');
  });

  it('throws on duplicate wire names', async () => {
    const calc = makeDescriptor('builtin', 'calculator');
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [calc])],
      logger: makeLogger(),
    });

    await expect(
      runtime.buildTurn([{ sourceId: 'builtin' }, { sourceId: 'builtin' }], baseCtx),
    ).rejects.toThrow('Duplicate tool wire name: builtin____calculator');
  });
});

describe('ToolRuntime execute wrappers', () => {
  it('normalizes string and object results and preserves artifacts', async () => {
    const tool = makeDescriptor('builtin', 'echo');
    const execute = vi.fn(
      async (
        _descriptor: ToolDescriptor,
        args: Record<string, unknown>,
      ): Promise<ToolExecuteResult> => {
        if (args.mode === 'string') return 'hello';
        if (args.mode === 'object') return { output: 'done', error: false };
        if (args.mode === 'pending') return { output: 'later', error: false, status: 'pending' };
        return {
          output: 'file',
          error: false,
          retryable: true,
          artifacts: [{ mimeType: 'text/plain', text: 'contents' }],
        };
      },
    );
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);
    const definition = turn.definitions[0]!;

    await expect(definition.execute({ mode: 'string' })).resolves.toEqual({
      output: 'hello',
      error: false,
      status: 'completed',
    });
    await expect(definition.execute({ mode: 'object' })).resolves.toEqual({
      output: 'done',
      error: false,
      status: 'completed',
    });
    await expect(definition.execute({ mode: 'pending' })).resolves.toEqual({
      output: 'later',
      error: false,
      status: 'pending',
    });
    await expect(definition.execute({ mode: 'artifacts' })).resolves.toEqual({
      output: 'file',
      error: false,
      retryable: true,
      status: 'completed',
      artifacts: [{ mimeType: 'text/plain', text: 'contents' }],
    });
  });

  it('runs beforeExecute and afterExecute hooks around execution', async () => {
    const order: string[] = [];
    const tool = makeDescriptor('builtin', 'echo');
    let hookCtx: ToolSourceContext | undefined;
    let afterInfo: AfterInfo | undefined;
    const hooks: ToolRuntimeHooks = {
      beforeExecute: vi.fn(async (_descriptor, ctx) => {
        order.push('before');
        hookCtx = ctx;
      }),
      afterExecute: vi.fn(async (info) => {
        order.push('after');
        afterInfo = info;
      }),
    };
    const execute = vi.fn(async (): Promise<ToolExecuteResult> => {
      order.push('execute');
      return 'result';
    });
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      hooks,
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);
    const definition = turn.definitions[0]!;

    const result = await definition.execute({ x: 1 }, callContext(definition.name));

    expect(order).toEqual(['before', 'execute', 'after']);
    expect(execute).toHaveBeenCalledWith(
      tool,
      { x: 1 },
      expect.objectContaining({ userId: 'user-1' }),
    );
    expect(hookCtx?.userId).toBe('user-1');
    expect(hookCtx?.signal).toBeInstanceOf(AbortSignal);
    expect(result).toEqual({ output: 'result', error: false, status: 'completed' });
    expect(afterInfo?.descriptor).toBe(tool);
    expect(afterInfo?.result).toEqual(result);
    expect(afterInfo?.durationMs).toBeGreaterThanOrEqual(0);
    expect(afterInfo?.error).toBeUndefined();
  });

  it('enforces descriptor timeout and aborts the source signal', async () => {
    const tool = makeDescriptor('builtin', 'slow', { metadata: { timeoutMs: 30 } });
    let aborted = false;
    let sourceCtx: ToolSourceContext | undefined;
    let afterInfo: AfterInfo | undefined;
    const execute = vi.fn(
      (
        _descriptor: ToolDescriptor,
        _args: Record<string, unknown>,
        ctx: ToolSourceContext,
      ): Promise<ToolExecuteResult> => {
        sourceCtx = ctx;
        return new Promise<ToolExecuteResult>((_resolve, reject) => {
          ctx.signal?.addEventListener(
            'abort',
            () => {
              aborted = true;
              reject(new Error('source aborted'));
            },
            { once: true },
          );
        });
      },
    );
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      hooks: {
        afterExecute: (info) => {
          afterInfo = info;
        },
      },
      defaultTimeoutMs: 5_000,
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);
    const definition = turn.definitions[0]!;

    const result = await run(definition, {}, callContext(definition.name));

    expect(result).toMatchObject({
      error: true,
      retryable: true,
      status: 'completed',
    });
    expect(result.output).toContain('timed out');
    expect(aborted).toBe(true);
    expect(sourceCtx?.signal?.aborted).toBe(true);
    expect(afterInfo?.error).toBeInstanceOf(ToolSourceError);
    expect((afterInfo?.error as ToolSourceError).code).toBe('timeout');
  });

  it('uses defaultTimeoutMs when metadata timeout is not positive', async () => {
    const tool = makeDescriptor('builtin', 'slow', { metadata: { timeoutMs: -1 } });
    let aborted = false;
    const execute = vi.fn(
      (
        _descriptor: ToolDescriptor,
        _args: Record<string, unknown>,
        ctx: ToolSourceContext,
      ): Promise<ToolExecuteResult> => {
        return new Promise<ToolExecuteResult>((_resolve, reject) => {
          ctx.signal?.addEventListener(
            'abort',
            () => {
              aborted = true;
              reject(new Error('source aborted'));
            },
            { once: true },
          );
        });
      },
    );
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      defaultTimeoutMs: 25,
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);

    const result = await run(turn.definitions[0]!);

    expect(result).toMatchObject({ error: true, retryable: true, status: 'completed' });
    expect(result.output).toContain('timed out after 25ms');
    expect(aborted).toBe(true);
  });

  it('returns the timeout result even if the source resolves while aborting', async () => {
    const tool = makeDescriptor('builtin', 'late', { metadata: { timeoutMs: 25 } });
    let aborted = false;
    const execute = vi.fn(
      (
        _descriptor: ToolDescriptor,
        _args: Record<string, unknown>,
        ctx: ToolSourceContext,
      ): Promise<ToolExecuteResult> => {
        return new Promise<ToolExecuteResult>((resolve) => {
          ctx.signal?.addEventListener(
            'abort',
            () => {
              aborted = true;
              resolve('late result');
            },
            { once: true },
          );
        });
      },
    );
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);

    const result = await run(turn.definitions[0]!);

    expect(aborted).toBe(true);
    expect(result).toMatchObject({ error: true, status: 'completed' });
    expect(result.output).toContain('timed out');
    expect(result.output).not.toContain('late result');
  });

  it('merges the turn context signal into the source signal', async () => {
    const controller = new AbortController();
    const tool = makeDescriptor('builtin', 'waiter');
    let aborted = false;
    const execute = vi.fn(
      (
        _descriptor: ToolDescriptor,
        _args: Record<string, unknown>,
        ctx: ToolSourceContext,
      ): Promise<ToolExecuteResult> => {
        return new Promise<ToolExecuteResult>((resolve) => {
          ctx.signal?.addEventListener(
            'abort',
            () => {
              aborted = true;
              resolve('stopped');
            },
            { once: true },
          );
        });
      },
    );
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      defaultTimeoutMs: 5_000,
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], {
      userId: 'user-1',
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 10);

    const result = await turn.definitions[0]!.execute({});

    expect(aborted).toBe(true);
    expect(result).toEqual({ output: 'stopped', error: false, status: 'completed' });
  });

  it('merges the execute context signal into the source signal', async () => {
    const controller = new AbortController();
    const tool = makeDescriptor('builtin', 'waiter');
    let aborted = false;
    const execute = vi.fn(
      (
        _descriptor: ToolDescriptor,
        _args: Record<string, unknown>,
        ctx: ToolSourceContext,
      ): Promise<ToolExecuteResult> => {
        return new Promise<ToolExecuteResult>((resolve) => {
          ctx.signal?.addEventListener(
            'abort',
            () => {
              aborted = true;
              resolve('stopped');
            },
            { once: true },
          );
        });
      },
    );
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      defaultTimeoutMs: 5_000,
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);
    setTimeout(() => controller.abort(), 10);

    const result = await turn.definitions[0]!.execute(
      {},
      { call: { id: 'call-1', name: tool.name, args: {} }, signal: controller.signal },
    );

    expect(aborted).toBe(true);
    expect(result).toEqual({ output: 'stopped', error: false, status: 'completed' });
  });

  it('maps typed ToolSourceError and calls afterExecute with the error', async () => {
    const tool = makeDescriptor('builtin', 'limited');
    const sourceError = new ToolSourceError('rate_limit', 'slow down', { retryable: false });
    const logger = makeLogger();
    let afterInfo: AfterInfo | undefined;
    const runtime = new ToolRuntime({
      sources: [
        makeSource(
          'builtin',
          async () => [tool],
          async () => {
            throw sourceError;
          },
        ),
      ],
      hooks: {
        afterExecute: (info) => {
          afterInfo = info;
        },
      },
      logger,
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);
    const definition = turn.definitions[0]!;

    const result = await definition.execute({}, callContext(definition.name));

    expect(result).toEqual({
      output: 'Error (rate_limit): slow down',
      error: true,
      retryable: false,
      status: 'completed',
    });
    expect(afterInfo?.error).toBe(sourceError);
    expect(afterInfo?.result).toEqual(result);
    expect(logger.warn).toHaveBeenCalledWith(
      {
        sourceId: 'builtin',
        toolName: definition.name,
        code: 'rate_limit',
        durationMs: expect.any(Number),
      },
      expect.any(String),
    );
  });

  it('maps unknown errors and logs metadata only', async () => {
    const tool = makeDescriptor('builtin', 'broken');
    const logger = makeLogger();
    let afterInfo: AfterInfo | undefined;
    const runtime = new ToolRuntime({
      sources: [
        makeSource(
          'builtin',
          async () => [tool],
          async () => {
            throw new Error('boom secret-token');
          },
        ),
      ],
      hooks: {
        afterExecute: (info) => {
          afterInfo = info;
        },
      },
      logger,
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);
    const definition = turn.definitions[0]!;

    const result = await definition.execute(
      { apiKey: 'super-secret-arg' },
      callContext(definition.name),
    );

    expect(result).toEqual({
      output: 'Error: boom secret-token',
      error: true,
      retryable: false,
      status: 'completed',
    });
    expect(afterInfo?.error).toBeInstanceOf(Error);
    expect(logger.error).toHaveBeenCalledWith(
      {
        sourceId: 'builtin',
        toolName: definition.name,
        code: 'unknown',
        durationMs: expect.any(Number),
      },
      expect.any(String),
    );
    const logged = JSON.stringify([...logger.warn.mock.calls, ...logger.error.mock.calls]);
    expect(logged).not.toContain('secret-token');
    expect(logged).not.toContain('super-secret-arg');
    expect(logged).not.toContain('Error: boom');
  });

  it('rejects non-plain-object arguments before calling the source', async () => {
    const tool = makeDescriptor('builtin', 'echo');
    const execute = vi.fn(async (): Promise<ToolExecuteResult> => 'ok');
    let afterInfo: AfterInfo | undefined;
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      hooks: {
        afterExecute: (info) => {
          afterInfo = info;
        },
      },
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);
    const definition = turn.definitions[0]!;

    const arrayResult = await run(definition, ['not', 'plain'] as unknown as Record<
      string,
      unknown
    >);
    const nullResult = await run(definition, null as unknown as Record<string, unknown>);

    expect(execute).not.toHaveBeenCalled();
    expect(arrayResult).toMatchObject({ error: true, retryable: false, status: 'completed' });
    expect(arrayResult.output).toContain('plain object');
    expect(nullResult).toMatchObject({ error: true, retryable: false, status: 'completed' });
    expect(afterInfo?.result).toEqual(nullResult);
  });

  it('rejects a descriptor that became disabled after buildTurn', async () => {
    const tool = makeDescriptor('builtin', 'echo');
    const execute = vi.fn(async (): Promise<ToolExecuteResult> => 'ok');
    let afterInfo: AfterInfo | undefined;
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      hooks: {
        afterExecute: (info) => {
          afterInfo = info;
        },
      },
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);
    const definition = turn.definitions[0]!;
    tool.permission = 'disabled';

    const result = await run(definition);

    expect(execute).not.toHaveBeenCalled();
    expect(result).toMatchObject({ error: true, retryable: false, status: 'completed' });
    expect(result.output).toContain('disabled');
    expect(afterInfo?.result).toEqual(result);
    expect(afterInfo?.error).toBeInstanceOf(ToolSourceError);
  });

  it('maps beforeExecute failures and still calls afterExecute', async () => {
    const tool = makeDescriptor('builtin', 'echo');
    const execute = vi.fn(async (): Promise<ToolExecuteResult> => 'ok');
    const hookError = new ToolSourceError('authorization', 'refresh failed');
    let afterInfo: AfterInfo | undefined;
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool], execute)],
      hooks: {
        beforeExecute: () => {
          throw hookError;
        },
        afterExecute: (info) => {
          afterInfo = info;
        },
      },
      logger: makeLogger(),
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);
    const definition = turn.definitions[0]!;

    const result = await run(definition);

    expect(execute).not.toHaveBeenCalled();
    expect(result).toEqual({
      output: 'Error (authorization): refresh failed',
      error: true,
      retryable: false,
      status: 'completed',
    });
    expect(afterInfo?.error).toBe(hookError);
    expect(afterInfo?.result).toEqual(result);
  });

  it('keeps the tool result when afterExecute throws', async () => {
    const tool = makeDescriptor('builtin', 'echo');
    const logger = makeLogger();
    const runtime = new ToolRuntime({
      sources: [makeSource('builtin', async () => [tool])],
      hooks: {
        afterExecute: () => {
          throw new Error('hook failed');
        },
      },
      logger,
    });
    const turn = await runtime.buildTurn([{ sourceId: 'builtin' }], baseCtx);

    const result = await run(turn.definitions[0]!);

    expect(result).toEqual({ output: 'ok', error: false, status: 'completed' });
    expect(logger.error).toHaveBeenCalledWith(
      {
        sourceId: 'builtin',
        toolName: tool.name,
        code: 'unknown',
        durationMs: expect.any(Number),
      },
      expect.any(String),
    );
  });
});
