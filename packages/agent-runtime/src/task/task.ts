import type { AgentMessage, BlockedToolCall, ToolCall, ToolCallRecord } from '../core/message';
import type { HumanRequest } from '../core/state';
import type { TokenUsage } from '../core/usage';

/**
 * A task is the unit of work the runtime executes. It replaces LobeHub's
 * instruction: the agent decides one task at a time from the previous result.
 */
export type ToolExecutionMode = 'parallel' | 'serial';

export interface HandleModelCallTask {
  type: 'handle_model_call';
}

export interface HandleToolCallTask {
  type: 'handle_tool_call';
  calls: ToolCall[];
  blocked?: BlockedToolCall[];
  mode?: ToolExecutionMode;
}

export interface HandleToolCallBatchTask {
  type: 'handle_tool_call_batch';
  calls: ToolCall[];
  blocked?: BlockedToolCall[];
  mode?: ToolExecutionMode;
}

export interface RequestApprovalTask {
  type: 'request_approval';
  calls: ToolCall[];
  blocked?: BlockedToolCall[];
  reason?: string;
}

export interface RequestPromptTask {
  type: 'request_prompt';
  prompt: string;
}

export interface RequestSelectTask {
  type: 'request_select';
  prompt: string;
  options: string[];
}

export interface FinishTask {
  type: 'finish';
  content?: string;
  reason?: string;
}

export interface HandoffTask {
  type: 'handoff';
  /** Target agent id inside the group. */
  to: string;
  /** Every tool call in the assistant message, in model order. */
  calls: ToolCall[];
  /** The transfer tool call that triggered the handoff. */
  callId: string;
  reason?: string;
}

export type AgentTask =
  | HandleModelCallTask
  | HandleToolCallTask
  | HandleToolCallBatchTask
  | RequestApprovalTask
  | RequestPromptTask
  | RequestSelectTask
  | FinishTask
  | HandoffTask;

export type AgentTaskType = AgentTask['type'];

/** The user's answer to a parked human request. */
export type HumanResponse =
  | { kind: 'approve'; approved: boolean; reason?: string }
  | { kind: 'prompt'; value: string }
  | { kind: 'select'; value: string };

export type AgentTaskResult =
  | {
      type: 'model_call';
      message: AgentMessage;
      usage?: TokenUsage;
      finishReason?: string | null;
    }
  | {
      type: 'tool_call';
      records: ToolCallRecord[];
      pending?: ToolCall[];
    }
  | { type: 'human_required'; request: HumanRequest }
  | { type: 'human_response'; response: HumanResponse }
  | { type: 'handoff'; from?: string; to: string; reason?: string }
  | { type: 'finish'; content: string; reason?: string }
  | { type: 'interrupted'; reason?: string };

export type AgentTaskResultType = AgentTaskResult['type'];
