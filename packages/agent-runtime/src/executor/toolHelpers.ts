import { getToolCalls, lastAssistantMessage, toolResultMessage } from '../core/messages';
import type { ToolCall, ToolCallRecord } from '../core/message';
import type { AgentState } from '../core/state';

export function provisional(call: ToolCall): ToolCallRecord {
  return { ...call, output: '', error: false };
}

export function errorRecord(call: ToolCall, reason: string, attempts?: number): ToolCallRecord {
  const output = reason.startsWith('Error:') ? reason : `Error: ${reason}`;
  return {
    ...call,
    output,
    error: true,
    ...(attempts !== undefined && attempts > 1 ? { attempts } : {}),
  };
}

export function completedRecord(call: ToolCall, output: string, attempts?: number): ToolCallRecord {
  return {
    ...call,
    output,
    error: false,
    ...(attempts !== undefined && attempts > 1 ? { attempts } : {}),
  };
}

/**
 * Appends tool results to the transcript and clears the parked approval and
 * async-batch fields. Tool messages are ordered like the assistant's tool
 * calls so providers see a valid sequence even when blocked, executed and async
 * calls are mixed.
 */
export function patchWithToolRecords(
  state: AgentState,
  records: readonly ToolCallRecord[],
): Partial<AgentState> {
  return {
    messages: [
      ...state.messages,
      ...records.map((record) => toolResultMessage(record, record.output, record.error)),
    ],
    toolCalls: [...state.toolCalls, ...records],
    pendingHumanRequest: undefined,
    pendingToolsCalling: undefined,
    pendingToolBatch: undefined,
  };
}

/** Orders records by the tool calls of the latest assistant message. */
export function orderByModelCall(
  records: readonly ToolCallRecord[],
  state: AgentState,
): ToolCallRecord[] {
  const order = new Map(
    getToolCalls(lastAssistantMessage(state.messages)).map((call, index) => [call.id, index]),
  );
  return [...records].sort((left, right) => {
    const leftIndex = order.get(left.id) ?? Number.MAX_SAFE_INTEGER;
    const rightIndex = order.get(right.id) ?? Number.MAX_SAFE_INTEGER;
    return leftIndex - rightIndex;
  });
}
