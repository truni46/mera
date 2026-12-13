import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  findConversationById: vi.fn(),
  listMessagesByConversation: vi.fn(),
  insertMessage: vi.fn(),
  updateConversationById: vi.fn(),
}));

vi.mock('../../../integrations/ai/model', () => ({
  createChatModel: vi.fn(() => ({})),
}));

vi.mock('../../aiProvider', () => ({
  credentialFor: vi.fn(async () => null),
}));

vi.mock('../../../modules/agent-runtime', () => ({
  streamAgent: vi.fn(),
}));

vi.mock('../../knowledge/retrieval', () => ({
  retrieveKnowledge: vi.fn(),
}));

import {
  findConversationById,
  insertMessage,
  listMessagesByConversation,
  updateConversationById,
  type ConversationRow,
  type Database,
  type MessageRow,
} from '@mera/db';
import * as runtime from '../../../modules/agent-runtime';
import * as retrieval from '../../knowledge/retrieval';
import { streamChat, type ChatEvent } from '../stream';

const db = {} as Database;
const mockedRuntime = vi.mocked(runtime);
const mockedRetrieval = vi.mocked(retrieval);

const CONVERSATION = {
  id: 'conv-1',
  title: 'New Conversation',
  userId: 'user-1',
  createdAt: new Date('2026-12-03T00:00:00.000Z'),
  updatedAt: new Date('2026-12-03T00:00:00.000Z'),
  metadata: null,
} as unknown as ConversationRow;

const USER_MESSAGE = { id: 'msg-1' } as unknown as MessageRow;

async function collect(events: AsyncGenerator<ChatEvent>): Promise<ChatEvent[]> {
  const out: ChatEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(findConversationById).mockResolvedValue(CONVERSATION);
  vi.mocked(listMessagesByConversation).mockResolvedValue([]);
  vi.mocked(insertMessage).mockResolvedValue(USER_MESSAGE);
});

describe('streamChat', () => {
  it('persists both messages and streams the reply', async () => {
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield { type: 'text', text: 'Hel' };
      yield { type: 'reasoning', text: 'thinking' };
      yield { type: 'text', text: 'lo' };
      yield { type: 'done', content: 'Hello', steps: 1, toolCalls: [] };
    });

    const events = await collect(streamChat(db, 'user-1', { input: 'hello', conversationId: 'conv-1' }));

    expect(events).toContainEqual({ chunk: 'Hel' });
    expect(events).toContainEqual({ thinking: 'thinking' });
    expect(events).toContainEqual({ done: true, fullResponse: 'Hello', sources: [] });

    const inputs = vi.mocked(insertMessage).mock.calls.map((call) => call[1]);
    expect(inputs.map((input) => input.role)).toEqual(['user', 'assistant']);
    expect(inputs[1]).toMatchObject({ role: 'assistant', content: 'Hello', parentId: 'msg-1' });
  });

  it('retrieves attached documents and emits sources', async () => {
    mockedRetrieval.retrieveKnowledge.mockResolvedValue([
      { chunkId: 'c1', documentId: 'd1', filename: 'notes.md', pageIndex: 0, score: 0.8, text: 'alpha' },
    ]);
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield { type: 'done', content: 'Answer', steps: 1, toolCalls: [] };
    });

    const events = await collect(
      streamChat(db, 'user-1', { input: 'q', conversationId: 'conv-1', documentIds: ['d1'] }),
    );

    expect(mockedRetrieval.retrieveKnowledge).toHaveBeenCalledWith(db, 'user-1', 'q', {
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
      streamChat(db, 'user-1', { input: 'Plan my trip', conversationId: 'conv-1' }),
    );

    expect(events).toContainEqual({ title: 'Plan my trip' });
    expect(vi.mocked(updateConversationById)).toHaveBeenCalledWith(db, 'conv-1', 'user-1', {
      title: 'Plan my trip',
    });
  });

  it('surfaces a model failure as an error event', async () => {
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      throw new Error('model unavailable');
    });

    const events = await collect(streamChat(db, 'user-1', { input: 'hello', conversationId: 'conv-1' }));

    expect(events).toContainEqual({ error: 'model unavailable' });
  });
});
