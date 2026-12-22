export type AssistantActivityStatus = 'running' | 'success' | 'error' | 'interrupted';

/** One reasoning segment grouped from `reasoning` deltas within a step. */
export interface ThoughtActivity {
  id: string;
  kind: 'thought';
  text: string;
  status: AssistantActivityStatus;
  startedAt: number;
  durationMs?: number;
}

/** One tool call, updated in place from `tool_call` to `tool_result`. */
export interface ToolActivity {
  id: string;
  kind: 'tool';
  callId: string;
  name: string;
  args: Record<string, unknown>;
  status: AssistantActivityStatus;
  output?: string;
  startedAt: number;
  durationMs?: number;
  attempts?: number;
}

export type AssistantActivity = ThoughtActivity | ToolActivity;

/** Token usage of one `/compact` summary call. */
export interface CompactInfo {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt?: string | null;
  /** Legacy fallback field some older messages use instead of createdAt. */
  timestamp?: string;
  model?: string | null;
  parentId?: string | null;
  metadata?: Record<string, unknown> | null;
  thinking?: string | null;
  thinkingDuration?: number | null;
  activities?: AssistantActivity[] | null;
}
