import type { HandleToolCallBatchTask, HandleToolCallTask } from '../task';
import type { ExecutorContext, TaskExecutionResult } from './types';
import { errorRecord, orderByModelCall, patchWithToolRecords, provisional } from './toolHelpers';
import { runToolCall, type ToolRunOutcome } from './toolRunner';

export type ToolBatchTask = HandleToolCallTask | HandleToolCallBatchTask;

/**
 * Executes one round of tool calls for both single and batch tasks.
 * Blocked calls become error results without reaching the transport; allowed
 * calls run through the scheduler with retry policy support, so a subagent
 * tool and a normal tool follow the same path. If any tool returns "pending",
 * resolved records are parked in state until resumeAsyncTool completes the
 * batch.
 */
export async function executeToolBatch(
  task: ToolBatchTask,
  ctx: ExecutorContext,
): Promise<TaskExecutionResult> {
  const blocked = task.blocked ?? [];
  for (const entry of blocked) {
    await ctx.emit({ type: 'tool_call', call: provisional(entry.call) });
  }
  for (const call of task.calls) {
    await ctx.emit({ type: 'tool_call', call: provisional(call) });
  }
  for (const entry of blocked) {
    await ctx.emit({
      type: 'tool_blocked',
      callId: entry.call.id,
      name: entry.call.name,
      reason: entry.reason,
    });
  }

  const blockedRecords = blocked.map(({ call, reason }) => errorRecord(call, reason));

  const settled = await ctx.scheduler.schedule(
    task.calls.map((call) => ({
      id: call.id,
      run: () => runToolCall(call, ctx),
    })),
    { mode: task.mode ?? 'parallel' },
  );

  const outcomes: ToolRunOutcome[] = task.calls.map((call, index) => {
    const outcome = settled[index];
    if (outcome?.value !== undefined) return outcome.value;
    const message =
      outcome?.error instanceof Error
        ? outcome.error.message
        : String(outcome?.error ?? 'Tool call failed');
    return { status: 'completed', record: errorRecord(call, message) };
  });

  const pending = outcomes
    .filter(
      (outcome): outcome is Extract<ToolRunOutcome, { status: 'pending' }> =>
        outcome.status === 'pending',
    )
    .map((outcome) => outcome.call);
  const executedRecords = outcomes
    .filter(
      (outcome): outcome is Extract<ToolRunOutcome, { status: 'completed' }> =>
        outcome.status === 'completed',
    )
    .map((outcome) => outcome.record);
  const resolved = [...blockedRecords, ...executedRecords];

  if (pending.length > 0) {
    const orderedResolved = orderByModelCall(resolved, ctx.state);
    for (const record of orderedResolved) {
      await ctx.emit({ type: 'tool_result', call: record });
    }
    await ctx.emit({ type: 'tool_pending', calls: pending });
    return {
      state: {
        status: 'waiting_for_async_tool',
        pendingToolBatch: { records: orderedResolved, pending },
        pendingHumanRequest: undefined,
        pendingToolsCalling: undefined,
      },
      result: { type: 'tool_call', records: orderedResolved, pending },
    };
  }

  const ordered = orderByModelCall(resolved, ctx.state);
  for (const record of ordered) {
    await ctx.emit({ type: 'tool_result', call: record });
  }
  return {
    state: patchWithToolRecords(ctx.state, ordered),
    result: { type: 'tool_call', records: ordered },
  };
}
