import type { AgentMessage, ToolCall, ToolCallRecord } from './message';
import type { AgentUsage } from './usage';
import { createUsageTotal } from './usage';
import { formatAgentMessages } from './messages';
import { buildSystemPrompt } from './prompt';

export type AgentStatus =
  | 'running'
  | 'waiting_for_human'
  | 'waiting_for_async_tool'
  | 'waiting_for_handoff'
  | 'interrupted'
  | 'done'
  | 'error';

export interface AgentOrigin {
  agentId?: string;
  agentName?: string;
  conversationId?: string;
  parentId?: string;
  threadId?: string;
  /** Sub-agent nesting level from the root turn (root agents omit or use 0). */
  depth?: number;
}

export interface HandoffRequest {
  from?: string;
  to: string;
  reason?: string;
}

export interface HumanApproveRequest {
  kind: 'approve';
  calls: ToolCall[];
  reason?: string;
}

export interface HumanPromptRequest {
  kind: 'prompt';
  prompt: string;
}

export interface HumanSelectRequest {
  kind: 'select';
  options: string[];
  prompt: string;
}

export type HumanRequest = HumanApproveRequest | HumanPromptRequest | HumanSelectRequest;

/**
 * A batch parked because at least one call returned "pending". Resolved calls
 * stay here until every pending call has resumed, so the transcript never has
 * a partial tool-result sequence.
 */
export interface PendingToolBatch {
  records: ToolCallRecord[];
  pending: ToolCall[];
}

/**
 * Serializable turn state. The host persists it between steps; the runtime
 * never holds state internally.
 */
export interface AgentState {
  status: AgentStatus;
  messages: AgentMessage[];
  cost: number;
  usage: AgentUsage;
  createdAt: number;
  lastModified: number;
  stepCount: number;
  toolCalls: ToolCallRecord[];
  /** Tools activated mid-turn via progressive disclosure (hidden until listed). */
  activatedTools?: string[];
  origin: AgentOrigin;
  compressionCount: number;
  pendingHumanRequest?: HumanRequest;
  pendingToolsCalling?: ToolCall[];
  pendingToolBatch?: PendingToolBatch;
  pendingHandoff?: HandoffRequest;
  interruptReason?: string;
}

export function createAgentState(input: Partial<AgentState> = {}): AgentState {
  const now = Date.now();
  return {
    status: 'running',
    messages: [],
    cost: 0,
    usage: createUsageTotal(),
    createdAt: now,
    lastModified: now,
    stepCount: 0,
    toolCalls: [],
    origin: {},
    compressionCount: 0,
    ...input,
  };
}

export interface CreateChatStateInput {
  input: string;
  history?: readonly AgentMessage[];
  instructions?: string | null;
  tools?: readonly { name: string }[];
  knowledgeContext?: string;
  memoryContext?: string;
  origin?: AgentOrigin;
}

export function createChatState(input: CreateChatStateInput): AgentState {
  const tools = input.tools ?? [];
  const systemPrompt = buildSystemPrompt(
    input.instructions,
    tools,
    input.knowledgeContext,
    input.memoryContext,
  );
  return createAgentState({
    origin: input.origin ?? {},
    messages: formatAgentMessages(systemPrompt, input.history ?? [], input.input),
  });
}

function cloneToolCall(call: ToolCall): ToolCall {
  return { ...call, args: { ...call.args } };
}

function cloneHumanRequest(request: HumanRequest): HumanRequest {
  if (request.kind === 'approve') {
    return { ...request, calls: request.calls.map(cloneToolCall) };
  }
  return { ...request };
}

export function cloneAgentState(state: AgentState): AgentState {
  return {
    ...state,
    messages: state.messages.map((message) => ({
      ...message,
      content: Array.isArray(message.content)
        ? message.content.map((part) => ({
            ...part,
            ...(part.type === 'tool_call' ? { args: { ...part.args } } : {}),
          }))
        : message.content,
    })),
    usage: { ...state.usage },
    toolCalls: state.toolCalls.map((call) => ({ ...call, args: { ...call.args } })),
    ...(state.activatedTools === undefined
      ? {}
      : { activatedTools: [...state.activatedTools] }),
    origin: { ...state.origin },
    ...(state.pendingHumanRequest === undefined
      ? {}
      : { pendingHumanRequest: cloneHumanRequest(state.pendingHumanRequest) }),
    ...(state.pendingToolsCalling === undefined
      ? {}
      : { pendingToolsCalling: state.pendingToolsCalling.map(cloneToolCall) }),
    ...(state.pendingToolBatch === undefined
      ? {}
      : {
          pendingToolBatch: {
            records: state.pendingToolBatch.records.map((record) => ({
              ...record,
              args: { ...record.args },
            })),
            pending: state.pendingToolBatch.pending.map(cloneToolCall),
          },
        }),
    ...(state.pendingHandoff === undefined ? {} : { pendingHandoff: { ...state.pendingHandoff } }),
  };
}
