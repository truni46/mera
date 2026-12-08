import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../integrations/ai/model', () => ({
  createChatModel: vi.fn(() => ({})),
}));

vi.mock('../agent/runtime', () => ({
  streamAgent: vi.fn(),
}));

vi.mock('../knowledge/retrieval', () => ({
  retrieveKnowledge: vi.fn(),
}));

vi.mock('../conversation/repository', () => ({
  findById: vi.fn(),
  update: vi.fn(),
}));

vi.mock('./repository', () => ({
  listByConversation: vi.fn(),
  createMessage: vi.fn(),
}));

import * as runtime from '../agent/runtime';
import * as retrieval from '../knowledge/retrieval';
import * as conversationRepository from '../conversation/repository';
import * as repository from './repository';
import { streamChat } from './chat';
import type { ChatEvent } from './chat';

const mockedRuntime = vi.mocked(runtime);
const mockedRetrieval = vi.mocked(retrieval);
const mockedConversations = vi.mocked(conversationRepository);
const mocked = vi.mocked(repository);

const CONVERSATION = {
  id: 'conv-1',
  title: 'New Conversation',
  userId: 'user-1',
  createdAt: '2026-12-03T00:00:00.000Z',
  updatedAt: '2026-12-03T00:00:00.000Z',
  metadata: null,
};

async function collect(events: AsyncGenerator<ChatEvent>): Promise<ChatEvent[]> {
  const out: ChatEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

beforeEach(() => {
  vi.resetAllMocks();
  mockedConversations.findById.mockResolvedValue(CONVERSATION);
  mocked.listByConversation.mockResolvedValue([]);
  mocked.createMessage.mockResolvedValue({
    id: 'msg-1',
    conversationId: 'conv-1',
    role: 'user',
    content: 'hello',
    model: null,
    parentId: null,
    createdAt: '2026-12-03T00:00:00.000Z',
    metadata: null,
  });
});

describe('streamChat', () => {
  it('persists both messages and streams the reply', async () => {
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield { type: 'text', text: 'Hel' };
      yield { type: 'reasoning', text: 'thinking' };
      yield { type: 'text', text: 'lo' };
      yield { type: 'done', content: 'Hello', steps: 1, toolCalls: [] };
    });

    const events = await collect(
      streamChat('user-1', { input: 'hello', conversationId: 'conv-1' }),
    );

    expect(events).toContainEqual({ chunk: 'Hel' });
    expect(events).toContainEqual({ thinking: 'thinking' });
    expect(events).toContainEqual({ done: true, fullResponse: 'Hello', sources: [] });

    const roles = mocked.createMessage.mock.calls.map((call) => call[0].role);
    expect(roles).toEqual(['user', 'assistant']);
    expect(mocked.createMessage.mock.calls[1]?.[0]).toMatchObject({
      role: 'assistant',
      content: 'Hello',
      parentId: 'msg-1',
    });
  });

  it('retrieves attached documents and emits sources', async () => {
    mockedRetrieval.retrieveKnowledge.mockResolvedValue([
      { chunkId: 'c1', documentId: 'd1', filename: 'notes.md', pageIndex: 0, score: 0.8, text: 'alpha' },
    ]);
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield { type: 'done', content: 'Answer', steps: 1, toolCalls: [] };
    });

    const events = await collect(
      streamChat('user-1', { input: 'q', conversationId: 'conv-1', documentIds: ['d1'] }),
    );

    expect(mockedRetrieval.retrieveKnowledge).toHaveBeenCalledWith('user-1', 'q', {
      documentIds: ['d1'],
    });
    expect(events).toContainEqual({ sources: [{ filename: 'notes.md', pageNumber: 1 }] });
    const config = mockedRuntime.streamAgent.mock.calls[0]?.[1];
    expect(config?.knowledgeContext).toContain('alpha');
  });

  it('names a fresh conversation from the first message', async () => {
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield { type: 'done', content: '', steps: 1, toolCalls: [] };
    });

    const events = await collect(
      streamChat('user-1', { input: 'Plan my trip', conversationId: 'conv-1' }),
    );

    expect(events).toContainEqual({ title: 'Plan my trip' });
    expect(mockedConversations.update).toHaveBeenCalledWith('conv-1', 'user-1', {
      title: 'Plan my trip',
    });
  });

  it('surfaces a model failure as an error event', async () => {
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      throw new Error('model unavailable');
    });

    const events = await collect(
      streamChat('user-1', { input: 'hello', conversationId: 'conv-1' }),
    );

    expect(events).toContainEqual({ error: 'model unavailable' });
  });
});
