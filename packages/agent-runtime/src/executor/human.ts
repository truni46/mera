import { toolResultMessage } from '../core/messages';
import type { HumanApproveRequest, HumanPromptRequest, HumanSelectRequest } from '../core/state';
import type { Executor } from './types';
import { errorRecord, provisional } from './toolHelpers';

/**
 * Parks the turn for an approval decision. Blocked calls are resolved right
 * away so the model receives their error results on the next model call.
 */
export const requestApproval: Executor = async (task, ctx) => {
  if (task.type !== 'request_approval') {
    throw new Error(`requestApproval received unexpected task "${task.type}"`);
  }

  const blocked = task.blocked ?? [];
  const blockedRecords = blocked.map(({ call, reason }) => errorRecord(call, reason));
  for (const entry of blocked) {
    await ctx.emit({ type: 'tool_call', call: provisional(entry.call) });
  }
  for (const record of blockedRecords) {
    await ctx.emit({ type: 'tool_result', call: record });
  }

  const request: HumanApproveRequest = {
    kind: 'approve',
    calls: task.calls,
    ...(task.reason === undefined ? {} : { reason: task.reason }),
  };
  await ctx.emit({
    type: 'human_approve_required',
    calls: task.calls,
    ...(task.reason === undefined ? {} : { reason: task.reason }),
  });

  return {
    state: {
      status: 'waiting_for_human',
      pendingHumanRequest: request,
      pendingToolsCalling: task.calls,
      ...(blockedRecords.length === 0
        ? {}
        : {
            messages: [
              ...ctx.state.messages,
              ...blockedRecords.map((record) =>
                toolResultMessage(record, record.output, record.error),
              ),
            ],
            toolCalls: [...ctx.state.toolCalls, ...blockedRecords],
          }),
    },
    result: { type: 'human_required', request },
  };
};

export const requestPrompt: Executor = async (task, ctx) => {
  if (task.type !== 'request_prompt') {
    throw new Error(`requestPrompt received unexpected task "${task.type}"`);
  }
  const request: HumanPromptRequest = { kind: 'prompt', prompt: task.prompt };
  await ctx.emit({ type: 'human_prompt_required', prompt: task.prompt });
  return {
    state: { status: 'waiting_for_human', pendingHumanRequest: request },
    result: { type: 'human_required', request },
  };
};

export const requestSelect: Executor = async (task, ctx) => {
  if (task.type !== 'request_select') {
    throw new Error(`requestSelect received unexpected task "${task.type}"`);
  }
  const request: HumanSelectRequest = {
    kind: 'select',
    options: task.options,
    prompt: task.prompt,
  };
  await ctx.emit({ type: 'human_select_required', prompt: task.prompt, options: task.options });
  return {
    state: { status: 'waiting_for_human', pendingHumanRequest: request },
    result: { type: 'human_required', request },
  };
};
