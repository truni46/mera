import { env, logger } from '@mera/config';
import { buildKnowledgeContext } from '@mera/context';
import {
  findAgentById,
  findConversationById,
  insertMessage,
  listMessagesByConversation,
  updateConversationById,
  type Database,
  type MessageRow,
} from '@mera/db';
import { RuntimeError, RuntimeErrorType } from '@mera/model-runtime';
import { streamAgent } from '../../integrations/agent-runtime';
import type { AgentMessage } from '@mera/agent-runtime';
import type {
  AssistantActivity,
  CompactInfo,
  ReasoningEffort,
  ThoughtActivity,
} from '@mera/types';
import { retrieveKnowledge } from '../knowledge/retrieval';
import { maybeExtractMemory, memoryFor } from '../memory';
import { AssistantActivityCollector } from './activity';
import { compactTranscript, streamCompactConversation } from './compact';

/** Default title for a fresh conversation; replaced by the first message. */
const DEFAULT_TITLE = 'New Conversation';
const HISTORY_LIMIT = 100;
const COMPACT_HISTORY_LIMIT = 10_000;
const COMPACT_COMMAND = '/compact';

/** A citation shown to the client; `pageNumber` is 1-based when known. */
export interface ChatSource {
  filename: string;
  pageNumber?: number;
}

/** An SSE-ready event streamed back to the client for one chat turn. */
export type ChatEvent =
  | { chunk: string }
  | { thinking: string; activityId?: string }
  | { activity: AssistantActivity }
  | { compacted: CompactInfo }
  | { title: string }
  | { sources: ChatSource[] }
  | {
      done: true;
      fullResponse: string;
      sources: ChatSource[];
      activities: AssistantActivity[];
    }
  | {
      approval_required: {
        runId: string;
        calls: { id: string; name: string; args: Record<string, unknown> }[];
        reason?: string;
        expiresAt: string;
      };
    }
  | { error: string };

export interface ChatTurnInput {
  input: string;
  conversationId: string | null;
  documentIds?: string[];
  /** Selected in the composer; falls back to the deployment default. */
  model?: string;
  provider?: string;
  effort?: ReasoningEffort;
  /**
   * Agent picked in the composer. Sent on every turn, so switching the picker
   * rebinds the conversation; `null` means the plain assistant.
   */
  agentId?: string | null;
  /** Re-run the last user message after a failed turn without inserting it again. */
  retry?: boolean;
}

/** Maps provider/runtime failures to a message a user can act on. */
function chatErrorMessage(error: unknown): string {
  const cause =
    error instanceof Error && error.name === 'AgentStepError' && error.cause !== undefined
      ? error.cause
      : error;
  if (cause instanceof RuntimeError) {
    switch (cause.type) {
      case RuntimeErrorType.RateLimit:
        return 'The model provider is rate limiting requests. Please wait a moment and try again.';
      case RuntimeErrorType.ProviderUnavailable:
        return 'The model provider is temporarily unavailable. Please try again in a moment.';
      case RuntimeErrorType.InvalidApiKey:
        return 'The model provider rejected the API key. Check your provider settings.';
      case RuntimeErrorType.ContextWindowExceeded:
        return 'This conversation is too long for the selected model. Start a new conversation or shorten the message.';
      case RuntimeErrorType.UnknownProvider:
        return `No provider configuration was found for "${cause.provider}". Check your provider settings.`;
      default:
        return cause.message;
    }
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

function isCompactMetadata(metadata: unknown): boolean {
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) return false;
  const compact = (metadata as Record<string, unknown>).compact;
  return typeof compact === 'object' && compact !== null && !Array.isArray(compact);
}

/** After `/compact`, the model only needs the latest summary and the turns after it. */
export function contextRows(rows: readonly MessageRow[]): MessageRow[] {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row !== undefined && isCompactMetadata(row.metadata)) return rows.slice(index);
  }
  return [...rows];
}

function isCompactCommand(input: string): boolean {
  return input.trim().toLowerCase() === COMPACT_COMMAND;
}

function toHistory(rows: MessageRow[]): AgentMessage[] {
  const history: AgentMessage[] = [];
  for (const row of rows) {
    if (row.content === null) continue;
    if (row.role !== 'user' && row.role !== 'assistant' && row.role !== 'system') continue;
    history.push({ role: row.role as AgentMessage['role'], content: row.content });
  }
  return history;
}

/** Retrieves attached documents' chunks and renders them for the system prompt. */
async function knowledgeFor(
  db: Database,
  userId: string,
  query: string,
  documentIds?: string[],
): Promise<{ context?: string; sources: ChatSource[] }> {
  if (documentIds === undefined || documentIds.length === 0) return { sources: [] };

  const chunks = await retrieveKnowledge(db, userId, query, { documentIds });
  if (chunks.length === 0) return { sources: [] };

  return {
    context: buildKnowledgeContext(chunks),
    sources: chunks.map((chunk) => ({
      filename: chunk.filename,
      ...(chunk.pageIndex === null ? {} : { pageNumber: chunk.pageIndex + 1 }),
    })),
  };
}

/**
 * Runs one chat turn end to end: resolves the conversation, persists the user
 * message, retrieves any attached documents, streams the model turn through
 * `@mera/agent-runtime`, and persists the assistant reply. Yields SSE-ready
 * events; the caller writes them to the response.
 */
export async function* streamChat(
  db: Database,
  userId: string,
  request: ChatTurnInput,
): AsyncGenerator<ChatEvent> {
  const conversationId = request.conversationId;
  if (conversationId === null) throw new Error('A conversation id is required');

  const conversation = await findConversationById(db, conversationId, userId);
  if (conversation === null) throw new Error('Conversation not found');

  if (isCompactCommand(request.input)) {
    yield* streamCompact(db, userId, conversationId, request);
    return;
  }

  const title = conversation.title ?? '';
  const rows = await listMessagesByConversation(db, conversationId, HISTORY_LIMIT, 0);
  let history = rows;
  let userMessageId: string | null = null;
  // A retry reuses the failed turn's user message instead of inserting a duplicate.
  if (request.retry === true) {
    const last = rows.at(-1);
    if (last !== undefined && last.role === 'user' && last.content === request.input) {
      userMessageId = last.id;
      history = rows.slice(0, -1);
    }
  }
  if (userMessageId === null) {
    const userMessage = await insertMessage(db, {
      userId,
      conversationId,
      role: 'user',
      content: request.input,
    });
    userMessageId = userMessage.id;

    // The first turn names the conversation after the user's message.
    if (title === DEFAULT_TITLE || title.trim() === '') {
      const nextTitle = request.input.trim().slice(0, 60);
      if (nextTitle !== '') {
        await updateConversationById(db, conversationId, userId, { title: nextTitle });
        yield { title: nextTitle };
      }
    }
  }

  const { context, sources } = await knowledgeFor(db, userId, request.input, request.documentIds);
  if (sources.length > 0) yield { sources };

  // Memory follows the conversation's agent when it has one, else the user setting.
  // The composer's picker binds the agent to the conversation for later turns.
  const agentId = (request.agentId === undefined ? conversation.agentId : request.agentId) ?? null;
  if (request.agentId !== undefined && request.agentId !== conversation.agentId) {
    await updateConversationById(db, conversationId, userId, { agentId: request.agentId });
  }

  let agentInstructions: string | undefined;
  let agentMemoryEnabled: boolean | null = null;
  let agentTools: readonly string[] = [];
  if (agentId !== null) {
    const agent = await findAgentById(db, agentId, userId);
    agentInstructions = agent?.instructions ?? undefined;
    agentMemoryEnabled = agent?.memoryEnabled ?? null;
    agentTools = agent?.tools ?? [];
  }
  // Built-ins are always available so every chat can exercise tool calling.
  const grantedTools = [...new Set(['calculator', ...agentTools])];
  const memoryContext = await memoryFor(db, userId, request.input, { agentMemoryEnabled });

  const provider = request.provider ?? env.llm.provider;
  const modelName = request.model ?? env.llm.model;
  const reasoningEffort = request.effort;
  let content = '';
  const collector = new AssistantActivityCollector();

  try {
    for await (const event of streamAgent(
      {
        db,
        userId,
        provider,
        model: modelName,
        ...(reasoningEffort === undefined ? {} : { modelParameters: { reasoningEffort } }),
        ...(agentInstructions === undefined ? {} : { instructions: agentInstructions }),
        knowledgeContext: context,
        memoryContext,
        ...(agentId === null ? {} : { agentId }),
        tools: grantedTools,
        conversationId,
        parentMessageId: userMessageId,
        ...(sources.length === 0 ? {} : { sources }),
      },
      { input: request.input, history: toHistory(contextRows(history)) },
    )) {
      if (event.type === 'approval_required') {
        yield {
          approval_required: {
            runId: event.runId,
            calls: event.calls,
            ...(event.reason === undefined ? {} : { reason: event.reason }),
            expiresAt: event.expiresAt,
          },
        };
        return;
      }
      for (const streamEvent of collector.handle(event)) {
        yield streamEvent;
      }
      if (event.type === 'text') {
        content += event.text;
        yield { chunk: event.text };
      }
    }
  } catch (error) {
    for (const activity of collector.interrupt()) {
      yield { activity };
    }
    logger.error({ err: error, conversationId }, 'chat turn failed');
    yield { error: chatErrorMessage(error) };
    return;
  }

  const activities = collector.snapshot();
  const thoughts = activities.filter(
    (activity): activity is ThoughtActivity => activity.kind === 'thought',
  );
  const thinking = thoughts.map((thought) => thought.text).join('');
  const thinkingDuration =
    thoughts.length === 0
      ? undefined
      : thoughts.reduce((total, thought) => total + (thought.durationMs ?? 0), 0);

  await insertMessage(db, {
    userId,
    conversationId,
    role: 'assistant',
    content,
    model: modelName,
    parentId: userMessageId,
    metadata: {
      sources,
      ...(thinking === '' ? {} : { thinking }),
      ...(thinkingDuration === undefined ? {} : { thinkingDuration }),
      ...(activities.length === 0 ? {} : { activities }),
    },
  });

  void maybeExtractMemory(db, userId, conversationId);
  yield { done: true, fullResponse: content, sources, activities };
}

async function* streamCompact(
  db: Database,
  userId: string,
  conversationId: string,
  request: ChatTurnInput,
): AsyncGenerator<ChatEvent> {
  const rows = await listMessagesByConversation(db, conversationId, COMPACT_HISTORY_LIMIT, 0);
  const rowsToCompact = contextRows(rows);
  if (compactTranscript(rowsToCompact) === '') {
    yield { error: 'There is no conversation history to compact yet.' };
    return;
  }

  const provider = request.provider ?? env.llm.provider;
  const model = request.model ?? env.llm.model;
  let summary = '';
  let info: CompactInfo | undefined;
  try {
    for await (const event of streamCompactConversation({
      db,
      userId,
      provider,
      model,
      rows: rowsToCompact,
    })) {
      if (event.type === 'chunk') {
        yield { chunk: event.text };
      } else {
        summary = event.summary;
        info = { inputTokens: event.inputTokens, outputTokens: event.outputTokens };
      }
    }
  } catch (error) {
    logger.error({ err: error, conversationId }, 'conversation compact failed');
    yield { error: chatErrorMessage(error) };
    return;
  }

  if (info === undefined) {
    yield { error: 'The conversation could not be compacted.' };
    return;
  }

  await insertMessage(db, {
    userId,
    conversationId,
    role: 'assistant',
    content: summary,
    model,
    metadata: { compact: info },
  });
  await updateConversationById(db, conversationId, userId, { historySummary: summary });
  logger.info(
    { conversationId, inputTokens: info.inputTokens, outputTokens: info.outputTokens },
    'conversation compacted',
  );
  yield { compacted: info };
  yield { done: true, fullResponse: summary, sources: [], activities: [] };
}
