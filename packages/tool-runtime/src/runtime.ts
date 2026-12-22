import { logger as defaultLogger } from '@mera/config';
import { errorToToolResult, isToolSourceError, ToolSourceError } from '@mera/tools';
import type {
  ToolDefinition,
  ToolDescriptor,
  ToolExecuteContext,
  ToolExecuteResult,
  ToolRunResult,
  ToolSource,
  ToolSourceContext,
} from '@mera/tools';
import type {
  ToolGrant,
  ToolRuntimeHooks,
  ToolRuntimeLogger,
  ToolRuntimeOptions,
  TurnTools,
} from './types';

const DEFAULT_TIMEOUT_MS = 60_000;

function errorCode(error: unknown): string {
  return isToolSourceError(error) ? error.code : 'unknown';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function resolveTimeoutMs(
  descriptor: ToolDescriptor,
  defaultTimeoutMs: number | undefined,
): number {
  const configured = descriptor.metadata?.timeoutMs;
  if (typeof configured === 'number' && Number.isFinite(configured) && configured > 0) {
    return configured;
  }
  return defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
}

function normalizeResult(raw: ToolExecuteResult): ToolRunResult {
  if (typeof raw === 'string') {
    return { output: raw, error: false, status: 'completed' };
  }
  const result: ToolRunResult = {
    output: raw.output,
    error: raw.error === true,
    status: raw.status ?? 'completed',
  };
  if (typeof raw.retryable === 'boolean') result.retryable = raw.retryable;
  if (Array.isArray(raw.artifacts)) result.artifacts = raw.artifacts;
  return result;
}

function toErrorResult(error: unknown): ToolRunResult {
  return { ...errorToToolResult(error), status: 'completed' };
}

/**
 * Single execution gateway for builtin, connector and MCP tools. Sources are
 * injected by the host; policy, hooks, timeouts and error mapping live here.
 */
export class ToolRuntime {
  private readonly sources = new Map<string, ToolSource>();
  private readonly hooks: ToolRuntimeHooks | undefined;
  private readonly defaultTimeoutMs: number | undefined;
  private readonly logger: ToolRuntimeLogger;

  constructor(options: ToolRuntimeOptions) {
    for (const source of options.sources) {
      this.sources.set(source.id, source);
    }
    this.hooks = options.hooks;
    this.defaultTimeoutMs = options.defaultTimeoutMs;
    this.logger = options.logger ?? defaultLogger;
  }

  /** Resolves grants into the tools exposed for one turn. */
  async buildTurn(grants: readonly ToolGrant[], ctx: ToolSourceContext): Promise<TurnTools> {
    const descriptors: ToolDescriptor[] = [];
    const definitions: ToolDefinition[] = [];
    const byName = new Map<string, ToolDescriptor>();

    for (const grant of grants) {
      const source = this.sources.get(grant.sourceId);
      if (source === undefined) {
        this.logger.warn({ sourceId: grant.sourceId }, 'Tool source not found; skipping grant');
        continue;
      }

      let listed: ToolDescriptor[];
      try {
        listed = await source.listTools(ctx);
      } catch (error) {
        this.logger.error(
          { sourceId: grant.sourceId, code: errorCode(error) },
          'Tool source listTools failed; skipping source',
        );
        continue;
      }

      const allowedNames = grant.toolNames === undefined ? undefined : new Set(grant.toolNames);
      for (const descriptor of listed) {
        if (descriptor.permission === 'disabled') continue;
        if (
          allowedNames !== undefined &&
          !allowedNames.has(descriptor.name) &&
          !allowedNames.has(descriptor.originalName)
        ) {
          continue;
        }
        if (byName.has(descriptor.name)) {
          throw new Error(`Duplicate tool wire name: ${descriptor.name}`);
        }
        byName.set(descriptor.name, descriptor);
        descriptors.push(descriptor);
        definitions.push({
          name: descriptor.name,
          description: descriptor.description,
          parameters: descriptor.parameters,
          execute: (args, executeContext) =>
            this.executeTool(source, descriptor, args, executeContext, ctx),
        });
      }
    }

    return {
      descriptors,
      definitions,
      approvalPredicate: (call) => byName.get(call.name)?.permission === 'needs_approval',
      descriptorFor: (name) => byName.get(name),
    };
  }

  private async executeTool(
    source: ToolSource,
    descriptor: ToolDescriptor,
    args: Record<string, unknown>,
    executeContext: ToolExecuteContext | undefined,
    baseCtx: ToolSourceContext,
  ): Promise<ToolRunResult> {
    const startedAt = Date.now();
    const sourceId = descriptor.sourceId;
    const toolName = descriptor.name;
    let result: ToolRunResult;
    let failure: unknown;
    let afterCtx: ToolSourceContext = baseCtx;

    try {
      if (descriptor.permission === 'disabled') {
        throw new ToolSourceError('disabled', `Tool "${descriptor.name}" is disabled`);
      }
      if (!isPlainObject(args)) {
        throw new ToolSourceError('validation', 'Tool arguments must be a plain object');
      }

      const controller = new AbortController();
      const cleanups: Array<() => void> = [];
      const linkSignal = (signal: AbortSignal | undefined): void => {
        if (signal === undefined) return;
        if (signal.aborted) {
          if (!controller.signal.aborted) controller.abort(signal.reason);
          return;
        }
        const onAbort = (): void => {
          if (!controller.signal.aborted) controller.abort(signal.reason);
        };
        signal.addEventListener('abort', onAbort, { once: true });
        cleanups.push(() => signal.removeEventListener('abort', onAbort));
      };
      linkSignal(baseCtx.signal);
      linkSignal(executeContext?.signal);

      const ctxWithSignal: ToolSourceContext = { ...baseCtx, signal: controller.signal };
      afterCtx = ctxWithSignal;

      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await this.hooks?.beforeExecute?.(descriptor, ctxWithSignal);

        const timeoutMs = resolveTimeoutMs(descriptor, this.defaultTimeoutMs);
        const timeoutError = new ToolSourceError(
          'timeout',
          `Tool "${descriptor.name}" timed out after ${timeoutMs}ms`,
        );
        let timedOut = false;
        let rejectTimeout: (error: unknown) => void = () => {};
        const timeoutPromise = new Promise<never>((_, reject) => {
          rejectTimeout = reject;
        });
        timer = setTimeout(() => {
          timedOut = true;
          rejectTimeout(timeoutError);
          controller.abort(timeoutError);
        }, timeoutMs);

        let raw: ToolExecuteResult;
        try {
          raw = await Promise.race([
            source.execute(descriptor, args, ctxWithSignal),
            timeoutPromise,
          ]);
        } catch (error) {
          if (timedOut) throw timeoutError;
          throw error;
        }
        if (timedOut) throw timeoutError;
        result = normalizeResult(raw);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        for (const cleanup of cleanups) cleanup();
      }
    } catch (error) {
      failure = error;
      const meta = {
        sourceId,
        toolName,
        code: errorCode(error),
        durationMs: Date.now() - startedAt,
      };
      if (isToolSourceError(error)) {
        this.logger.warn(meta, 'Tool execution failed');
      } else {
        this.logger.error(meta, 'Tool execution failed with an unexpected error');
      }
      result = toErrorResult(error);
    }

    const durationMs = Date.now() - startedAt;
    try {
      await this.hooks?.afterExecute?.({
        descriptor,
        ctx: afterCtx,
        result,
        durationMs,
        ...(failure !== undefined ? { error: failure } : {}),
      });
    } catch (hookError) {
      this.logger.error(
        {
          sourceId,
          toolName,
          code: errorCode(hookError),
          durationMs: Date.now() - startedAt,
        },
        'Tool afterExecute hook failed',
      );
    }
    return result;
  }
}
