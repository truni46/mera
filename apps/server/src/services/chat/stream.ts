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
import { createChatModel } from '../../integrations/ai/model';
import { supportsReasoningEffort } from '../../integrations/ai/models';
import { streamAgent, type AgentMessage } from '../../modules/agent-runtime';
import { credentialFor } from '../aiProvider';
import { retrieveKnowledge } from '../knowledge/retrieval';
import { maybeExtractMemory, memoryFor } from '../memory';

/** Default title for a fresh conversation; replaced by the first message. */
const DEFAULT_TITLE = 'New Conversation';
const HISTORY_LIMIT = 100;

/** A citation shown to the client; `pageNumber` is 1-based when known. */
export interface ChatSource {
  filename: string;
  pageNumber?: number;
}

/** An SSE-ready event streamed back to the client for one chat turn. */
export type ChatEvent =
  | { chunk: string }
  | { thinking: string }
  | { title: string }
  | { sources: ChatSource[] }
  | { done: true; fullResponse: string; sources: ChatSource[] }
  | { error: string };

export interface ChatTurnInput {
  input: string;
  conversationId: string | null;
  documentIds?: string[];
  /** Selected in the composer; falls back to the deployment default. */
  model?: string;
  provider?: string;
  effort?: 'high' | 'low' | 'medium';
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

  const title = conversation.title ?? '';
  const history = await listMessagesByConversation(db, conversationId, HISTORY_LIMIT, 0);
  const userMessage = await insertMessage(db, {
    userId,
    conversationId,
    role: 'user',
    content: request.input,
  });

  // The first turn names the conversation after the user's message.
  if (title === DEFAULT_TITLE || title.trim() === '') {
    const nextTitle = request.input.trim().slice(0, 60);
    if (nextTitle !== '') {
      await updateConversationById(db, conversationId, userId, { title: nextTitle });
      yield { title: nextTitle };
    }
  }

  const { context, sources } = await knowledgeFor(db, userId, request.input, request.documentIds);
  if (sources.length > 0) yield { sources };

  // Memory follows the conversation's agent when it has one, else the user setting.
  let agentMemoryEnabled: boolean | null = null;
  if (conversation.agentId) {
    const agent = await findAgentById(db, conversation.agentId, userId);
    agentMemoryEnabled = agent?.memoryEnabled ?? null;
  }
  const memoryContext = await memoryFor(db, userId, request.input, { agentMemoryEnabled });

  const provider = request.provider ?? env.llm.provider;
  const modelName = request.model ?? env.llm.model;
  const credential = await credentialFor(db, userId, provider);
  const model = createChatModel(provider, modelName, {
    ...(credential === null
      ? {}
      : {
          apiKey: credential.apiKey,
          ...(credential.baseUrl === undefined ? {} : { baseUrl: credential.baseUrl }),
        }),
    ...(request.effort === undefined || !supportsReasoningEffort(provider, modelName)
      ? {}
      : { reasoningEffort: request.effort }),
  });
  let content = '';
  let thinking = '';

  try {
    for await (const event of streamAgent(
      model,
      { knowledgeContext: context, memoryContext },
      { input: request.input, history: toHistory(history) },
    )) {
      if (event.type === 'text') {
        content += event.text;
        yield { chunk: event.text };
      } else if (event.type === 'reasoning') {
        thinking += event.text;
        yield { thinking: event.text };
      }
    }
  } catch (error) {
    logger.error({ err: error, conversationId }, 'chat turn failed');
    yield { error: error instanceof Error ? error.message : String(error) };
    return;
  }

  await insertMessage(db, {
    userId,
    conversationId,
    role: 'assistant',
    content,
    model: modelName,
    parentId: userMessage.id,
    metadata: { sources, ...(thinking === '' ? {} : { thinking }) },
  });

  void maybeExtractMemory(db, userId, conversationId);
  yield { done: true, fullResponse: content, sources };
}
