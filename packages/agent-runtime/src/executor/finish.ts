import { lastAssistantMessage, textFromMessage } from '../core/messages';
import type { Executor } from './types';

export const finish: Executor = async (task, ctx) => {
  if (task.type !== 'finish') {
    throw new Error(`finish received unexpected task "${task.type}"`);
  }
  const content = task.content ?? textFromMessage(lastAssistantMessage(ctx.state.messages));
  await ctx.emit({
    type: 'done',
    content,
    steps: ctx.state.stepCount,
    toolCalls: ctx.state.toolCalls,
    ...(task.reason === undefined ? {} : { reason: task.reason }),
  });
  return {
    state: { status: 'done' },
    result: {
      type: 'finish',
      content,
      ...(task.reason === undefined ? {} : { reason: task.reason }),
    },
  };
};
