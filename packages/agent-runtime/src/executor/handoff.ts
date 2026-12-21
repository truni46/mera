import { toolResultMessage } from '../core/messages';
import type { ToolCallRecord } from '../core/message';
import type { Executor } from './types';
import { completedRecord, errorRecord, provisional } from './toolHelpers';

/**
 * Completes the transfer tool call without running it through the tool
 * transport, appends its result to the transcript and parks the state so the
 * group runtime can switch the active agent. Every other tool call in the same
 * assistant message becomes an error result to keep the tool-call sequence valid.
 */
export const handoff: Executor = async (task, ctx) => {
  if (task.type !== 'handoff') {
    throw new Error(`handoff received unexpected task "${task.type}"`);
  }

  const from = ctx.state.origin.agentId;
  const skippedReason = `skipped because the conversation was handed off to "${task.to}"`;
  const records: ToolCallRecord[] = task.calls.map((call) =>
    call.id === task.callId
      ? completedRecord(call, `Conversation handed off to "${task.to}".`)
      : errorRecord(call, skippedReason),
  );

  for (const call of task.calls) {
    await ctx.emit({ type: 'tool_call', call: provisional(call) });
    if (call.id !== task.callId) {
      await ctx.emit({
        type: 'tool_blocked',
        callId: call.id,
        name: call.name,
        reason: skippedReason,
      });
    }
  }
  for (const record of records) {
    await ctx.emit({ type: 'tool_result', call: record });
  }

  const event = {
    type: 'handoff' as const,
    ...(from === undefined ? {} : { from }),
    to: task.to,
    ...(task.reason === undefined ? {} : { reason: task.reason }),
  };
  await ctx.emit(event);

  const pendingHandoff = {
    ...(from === undefined ? {} : { from }),
    to: task.to,
    ...(task.reason === undefined ? {} : { reason: task.reason }),
  };

  return {
    state: {
      status: 'waiting_for_handoff',
      pendingHandoff,
      pendingHumanRequest: undefined,
      pendingToolsCalling: undefined,
      pendingToolBatch: undefined,
      messages: [
        ...ctx.state.messages,
        ...records.map((record) => toolResultMessage(record, record.output, record.error)),
      ],
      toolCalls: [...ctx.state.toolCalls, ...records],
    },
    result: {
      type: 'handoff',
      ...(from === undefined ? {} : { from }),
      to: task.to,
      ...(task.reason === undefined ? {} : { reason: task.reason }),
    },
  };
};
