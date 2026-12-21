import type { Executor } from './types';
import { executeToolBatch } from './toolBatch';

/** Handles a single tool call (or a round with one resolved call). */
export const handleToolCall: Executor = async (task, ctx) => {
  if (task.type !== 'handle_tool_call') {
    throw new Error(`handleToolCall received unexpected task "${task.type}"`);
  }
  return executeToolBatch(task, ctx);
};
