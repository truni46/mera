import { env, logger } from '@mera/config';
import { buildKnowledgeContext } from '@mera/context';
import { createChatModel } from '../../integrations/ai/model';
import { streamAgent, type AgentMessage } from '../agent/runtime';
import { retrieveKnowledge } from '../knowledge/retrieval';
import * as conversationRepository from '../conversation/repository';
import * as repository from './repository';
import type { Message } from './types';

/** Default title for a fresh conversation; replaced by the first message. */
const DEFAULT_TITLE = 'New Conversation';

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
}

function toHistory(messages: Message[]): AgentMessage[] {
  const history: AgentMessage[] = [];
  for (const message of messages) {
    if (message.content === null || message.role === null) continue;
    if (message.role !== 'user' && message.role !== 'assistant' && message.role !== 'system') {
      continue;
    }
    history.push({ role: message.role, content: message.content });
  }
  return history;
}

/** Retrieves attached documents' chunks and renders them for the system prompt. */
async function knowledgeFor(
  userId: string,
  query: string,
  documentIds?: string[],
): Promise<{ context?: string; sources: ChatSource[] }> {
  if (documentIds === undefined || documentIds.length === 0) return { sources: [] };

  const chunks = await retrieveKnowledge(userId, query, { documentIds });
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
  userId: string,
  request: ChatTurnInput,
): AsyncGenerator<ChatEvent> {
  const conversationId = request.conversationId;
  if (conversationId === null) throw new Error('A conversation id is required');

  const conversation = await conversationRepository.findById(conversationId, userId);
  if (conversation === null) throw new Error('Conversation not found');

  const history = await repository.listByConversation(conversationId);
  const userMessage = await repository.createMessage({
    userId,
    conversationId,
    role: 'user',
    content: request.input,
  });

  // The first turn names the conversation after the user's message.
  if (conversation.title === DEFAULT_TITLE || conversation.title.trim() === '') {
    const title = request.input.trim().slice(0, 60);
    if (title !== '') {
      await conversationRepository.update(conversationId, userId, { title });
      yield { title };
    }
  }

  const { context, sources } = await knowledgeFor(userId, request.input, request.documentIds);
  if (sources.length > 0) yield { sources };

  const model = createChatModel(env.llm.provider, env.llm.model);
  let content = '';
  let thinking = '';

  try {
    for await (const event of streamAgent(
      model,
      { knowledgeContext: context },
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

  await repository.createMessage({
    userId,
    conversationId,
    role: 'assistant',
    content,
    model: env.llm.model,
    parentId: userMessage.id,
    metadata: { sources, ...(thinking === '' ? {} : { thinking }) },
  });

  yield { done: true, fullResponse: content, sources };
}
