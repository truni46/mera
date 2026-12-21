import type { ToolCall, ToolCallRecord } from '../core/message';
import type { ToolRunContext, ToolRunResult } from '../core/ports';
import type { ExecutorContext } from './types';
import { completedRecord, errorRecord } from './toolHelpers';

export type ToolRunOutcome =
  { status: 'pending'; call: ToolCall } | { status: 'completed'; record: ToolCallRecord };

type ToolFailure = { output: string } | { error: unknown };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function abortReason(ctx: ExecutorContext): string | undefined {
  const signal = ctx.stepContext.signal;
  if (signal?.aborted !== true) return undefined;
  return typeof signal.reason === 'string' ? signal.reason : 'aborted';
}

function runContext(ctx: ExecutorContext): ToolRunContext {
  const conversationId = ctx.host.operation.conversationId ?? ctx.state.origin.conversationId;
  return {
    operationId: ctx.host.operation.operationId,
    ...(conversationId === undefined ? {} : { conversationId }),
    state: ctx.state,
    stepContext: ctx.stepContext,
    ...(ctx.stepContext.signal === undefined ? {} : { signal: ctx.stepContext.signal }),
  };
}

async function canRetry(
  ctx: ExecutorContext,
  failure: unknown,
  attempt: number,
  call: ToolCall,
): Promise<boolean> {
  if (abortReason(ctx) !== undefined) return false;
  const transport = ctx.host.transports.tools;
  const policy = transport?.retryPolicy;
  if (policy?.shouldRetry === undefined) return true;
  return policy.shouldRetry(failure, attempt, call);
}

async function waitForRetry(
  ctx: ExecutorContext,
  failure: unknown,
  attempt: number,
  call: ToolCall,
): Promise<void> {
  await ctx.host.transports.tools?.retryPolicy?.waitForRetry?.(attempt, failure, call);
}

/**
 * Runs one tool call through the transport with the configured retry policy.
 * Transport throws and error results are retried until the policy says stop;
 * a pending result parks the batch instead of producing a tool record.
 */
export async function runToolCall(call: ToolCall, ctx: ExecutorContext): Promise<ToolRunOutcome> {
  const abortedBeforeStart = abortReason(ctx);
  if (abortedBeforeStart !== undefined) {
    return { status: 'completed', record: errorRecord(call, abortedBeforeStart) };
  }

  const transport = ctx.host.transports.tools;
  if (transport === undefined) {
    return {
      status: 'completed',
      record: errorRecord(call, 'Tool transport is not configured'),
    };
  }

  const policy = transport.retryPolicy;
  const maxAttempts = Math.max(1, policy?.maxAttempts ?? 1);
  let attempts = 0;
  let failure: ToolFailure | undefined;

  while (attempts < maxAttempts) {
    if (attempts > 0) {
      await ctx.emit({
        type: 'tool_retry',
        callId: call.id,
        name: call.name,
        attempt: attempts + 1,
        maxAttempts,
      });
    }
    attempts += 1;

    let result: ToolRunResult;
    try {
      result = await transport.run(call, runContext(ctx));
    } catch (error) {
      failure = { error };
      if (attempts >= maxAttempts) break;
      if (!(await canRetry(ctx, error, attempts, call))) break;
      await waitForRetry(ctx, error, attempts, call);
      continue;
    }

    if (result.status === 'pending' && !result.error) {
      return { status: 'pending', call };
    }
    if (!result.error) {
      return {
        status: 'completed',
        record: completedRecord(call, result.output, attempts),
      };
    }

    failure = { output: result.output };
    if (result.retryable === false || attempts >= maxAttempts) break;
    const retryError = new Error(result.output);
    if (!(await canRetry(ctx, retryError, attempts, call))) break;
    await waitForRetry(ctx, retryError, attempts, call);
  }

  const reason =
    failure === undefined
      ? 'Tool call failed'
      : 'error' in failure
        ? errorMessage(failure.error)
        : failure.output;
  return { status: 'completed', record: errorRecord(call, reason, attempts) };
}
