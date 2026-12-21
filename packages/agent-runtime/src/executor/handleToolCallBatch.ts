import type { Executor } from './types';
import { executeToolBatch } from './toolBatch';

/**
 * Handles a batch of tool calls: multiple calls run through the scheduler
 * (parallel or serial) and async calls may park the batch for resume.
 */
export const handleToolCallBatch: Executor = async (task, ctx) => {
  if (task.type !== 'handle_tool_call_batch') {
    throw new Error(`handleToolCallBatch received unexpected task "${task.type}"`);
  }
  return executeToolBatch(task, ctx);
};
