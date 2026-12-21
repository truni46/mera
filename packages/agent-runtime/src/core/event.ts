import type { AgentTaskResultType, AgentTaskType } from '../task';
import type { AgentMessage, ToolCall, ToolCallRecord } from './message';
import type { AgentOrigin } from './state';
import type { TokenUsage } from './usage';

export type AgentEvent =
  | { type: 'init'; origin: AgentOrigin }
  | { type: 'step'; step: number }
  | { type: 'task_start'; task: AgentTaskType; step: number }
  | { type: 'task_end'; task: AgentTaskType; step: number; result: AgentTaskResultType }
  | { type: 'llm_start'; step: number; model?: string; provider?: string }
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | {
      type: 'llm_result';
      message: AgentMessage;
      usage?: TokenUsage;
      finishReason?: string | null;
    }
  | { type: 'stream_retry'; attempt: number; maxAttempts: number }
  | { type: 'tool_call'; call: ToolCallRecord }
  | { type: 'tool_result'; call: ToolCallRecord }
  | { type: 'tool_retry'; callId: string; name: string; attempt: number; maxAttempts: number }
  | { type: 'tool_blocked'; callId: string; name: string; reason: string }
  | { type: 'tool_pending'; calls: ToolCall[] }
  | { type: 'handoff'; from?: string; to: string; reason?: string }
  | {
      type: 'agent_call';
      agentId: string;
      instruction?: string;
      parallel?: boolean;
      async?: boolean;
      title?: string;
    }
  | {
      type: 'agent_result';
      agentId: string;
      content?: string;
      error?: string;
      async?: boolean;
    }
  | { type: 'human_approve_required'; calls: ToolCall[]; reason?: string }
  | { type: 'human_prompt_required'; prompt: string }
  | { type: 'human_select_required'; prompt: string; options: string[] }
  | { type: 'interrupted'; reason?: string }
  | { type: 'resumed' }
  | { type: 'compression_complete'; messageCount: number }
  | { type: 'compression_error'; message: string }
  | {
      type: 'done';
      content: string;
      steps: number;
      toolCalls: ToolCallRecord[];
      reason?: string;
    }
  | { type: 'error'; message: string; code?: string };
