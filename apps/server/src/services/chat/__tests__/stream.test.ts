import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  findConversationById: vi.fn(),
  listMessagesByConversation: vi.fn(),
  insertMessage: vi.fn(),
  updateConversationById: vi.fn(),
}));

vi.mock('../../../integrations/agent-runtime', () => ({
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
import { RuntimeError, RuntimeErrorType } from '@mera/model-runtime';
import * as runtime from '../../../integrations/agent-runtime';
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
    expect(events).toContainEqual({ thinking: 'thinking', activityId: 'thought-0-1' });
    expect(events).toContainEqual({ chunk: 'lo' });
    expect(mockedRuntime.streamAgent.mock.calls[0]?.[0]?.tools).toContain('calculator');
    const done = events.find((event) => 'done' in event);
    expect(done).toMatchObject({ done: true, fullResponse: 'Hello', sources: [] });
    expect(done && 'activities' in done ? done.activities : []).toEqual([
      expect.objectContaining({ kind: 'thought', text: 'thinking', status: 'success' }),
    ]);

    const inputs = vi.mocked(insertMessage).mock.calls.map((call) => call[1]);
    expect(inputs.map((input) => input.role)).toEqual(['user', 'assistant']);
    expect(inputs[1]).toMatchObject({ role: 'assistant', content: 'Hello', parentId: 'msg-1' });
    expect(inputs[1]?.metadata).toMatchObject({
      thinking: 'thinking',
      thinkingDuration: expect.any(Number),
    });
  });

  it('streams and persists normalized activity items for reasoning and tools', async () => {
    const call = {
      id: 'call-1',
      name: 'calculator',
      args: { input: '2+2' },
      output: '',
      error: false,
    };
    const result = { ...call, output: '4' };
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield { type: 'step', step: 1 };
      yield { type: 'reasoning', text: 'Need to add' };
      yield { type: 'tool_call', call };
      yield { type: 'tool_result', call: result };
      yield { type: 'text', text: 'The answer is 4.' };
      yield { type: 'done', content: 'The answer is 4.', steps: 2, toolCalls: [result] };
    });

    const events = await collect(streamChat(db, 'user-1', { input: '2+2', conversationId: 'conv-1' }));

    expect(events).toContainEqual({
      activity: expect.objectContaining({
        id: 'thought-1-1',
        kind: 'thought',
        status: 'running',
      }),
    });
    expect(events).toContainEqual({ thinking: 'Need to add', activityId: 'thought-1-1' });
    expect(events).toContainEqual({
      activity: expect.objectContaining({ kind: 'tool', callId: 'call-1', status: 'running' }),
    });
    expect(events).toContainEqual({
      activity: expect.objectContaining({
        kind: 'tool',
        callId: 'call-1',
        status: 'success',
        output: '4',
      }),
    });

    const done = events.find((event) => 'done' in event);
    const doneActivities = done && 'activities' in done ? done.activities : [];
    expect(doneActivities).toHaveLength(2);
    expect(doneActivities[0]).toMatchObject({ kind: 'thought', text: 'Need to add' });
    expect(doneActivities[1]).toMatchObject({
      kind: 'tool',
      callId: 'call-1',
      name: 'calculator',
      status: 'success',
      output: '4',
    });

    const assistant = vi.mocked(insertMessage).mock.calls[1]?.[1];
    expect(assistant?.metadata).toMatchObject({
      thinking: 'Need to add',
      thinkingDuration: expect.any(Number),
      activities: doneActivities,
    });
  });

  it('closes running activities as interrupted when the stream fails', async () => {
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield {
        type: 'tool_call',
        call: { id: 'call-1', name: 'calculator', args: { input: '2+2' }, output: '', error: false },
      };
      throw new Error('model unavailable');
    });

    const events = await collect(streamChat(db, 'user-1', { input: 'hello', conversationId: 'conv-1' }));

    expect(events).toContainEqual({
      activity: expect.objectContaining({ callId: 'call-1', status: 'interrupted' }),
    });
    expect(events).toContainEqual({ error: 'model unavailable' });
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
    const config = mockedRuntime.streamAgent.mock.calls[0]?.[0];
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

  it('forwards reasoning effort to non-OpenAI providers', async () => {
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield { type: 'done', content: '', steps: 1, toolCalls: [] };
    });

    await collect(
      streamChat(db, 'user-1', {
        input: 'hard question',
        conversationId: 'conv-1',
        provider: 'google',
        model: 'gemini-2.5-pro',
        effort: 'high',
      }),
    );

    expect(mockedRuntime.streamAgent.mock.calls[0]?.[0]?.modelParameters).toEqual({
      reasoningEffort: 'high',
    });
  });

  it('surfaces a model failure as an error event', async () => {
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      throw new Error('model unavailable');
    });

    const events = await collect(streamChat(db, 'user-1', { input: 'hello', conversationId: 'conv-1' }));

    expect(events).toContainEqual({ error: 'model unavailable' });
  });

  it('maps a provider outage to a readable error message', async () => {
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      throw RuntimeError.create(RuntimeErrorType.ProviderUnavailable, 'Provider "google" responded 503', {
        provider: 'google',
        status: 503,
      });
    });

    const events = await collect(streamChat(db, 'user-1', { input: 'hello', conversationId: 'conv-1' }));

    expect(events).toContainEqual({
      error: 'The model provider is temporarily unavailable. Please try again in a moment.',
    });
  });

  it('retries without inserting a second user message', async () => {
    const failedUserMessage = {
      id: 'msg-1',
      role: 'user',
      content: 'hello',
      createdAt: new Date('2026-12-03T00:00:00.000Z'),
    } as unknown as MessageRow;
    vi.mocked(listMessagesByConversation).mockResolvedValue([failedUserMessage]);
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield { type: 'text', text: 'Hi' };
      yield { type: 'done', content: 'Hi', steps: 1, toolCalls: [] };
    });

    const events = await collect(
      streamChat(db, 'user-1', { input: 'hello', conversationId: 'conv-1', retry: true }),
    );

    expect(events).toContainEqual({ done: true, fullResponse: 'Hi', sources: [], activities: [] });
    const inputs = vi.mocked(insertMessage).mock.calls.map((call) => call[1]);
    expect(inputs.map((input) => input.role)).toEqual(['assistant']);
    expect(inputs[0]).toMatchObject({ role: 'assistant', content: 'Hi', parentId: 'msg-1' });
    expect(mockedRuntime.streamAgent.mock.calls[0]?.[1]?.history).toEqual([]);
  });
});
