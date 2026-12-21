import type { ExecutorMap } from './types';
import { finish } from './finish';
import { handleModelCall } from './handleModelCall';
import { handleToolCall } from './handleToolCall';
import { handleToolCallBatch } from './handleToolCallBatch';
import { handoff } from './handoff';
import { requestApproval, requestPrompt, requestSelect } from './human';

export const builtInExecutors: ExecutorMap = {
  handle_model_call: handleModelCall,
  handle_tool_call: handleToolCall,
  handle_tool_call_batch: handleToolCallBatch,
  handoff,
  request_approval: requestApproval,
  request_prompt: requestPrompt,
  request_select: requestSelect,
  finish,
};

export {
  finish,
  handoff,
  handleModelCall,
  handleToolCall,
  handleToolCallBatch,
  requestApproval,
  requestPrompt,
  requestSelect,
};
export * from './types';
