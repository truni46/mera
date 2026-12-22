import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../aiProvider', () => ({
  modelRuntimeFor: vi.fn(),
}));

import type { MessageRow } from '@mera/db';
import { COMPACT_SYSTEM_PROMPT } from '@mera/prompts';
import * as aiProvider from '../../aiProvider';
import {
  compactTranscript,
  streamCompactConversation,
  type CompactStreamEvent,
} from '../compact';

const db = {} as never;

const ROWS = [
  { role: 'user', content: 'Hi there' },
  { role: 'assistant', content: 'Hello!' },
  { role: 'assistant', content: '   ' },
] as unknown as MessageRow[];

async function collect(events: AsyncGenerator<CompactStreamEvent>): Promise<CompactStreamEvent[]> {
  const out: CompactStreamEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

const mockChat = (events: unknown[]) =>
  vi.fn(async () =>
    (async function* () {
      for (const event of events) yield event;
    })(),
  );

beforeEach(() => {
  vi.resetAllMocks();
});

describe('compactTranscript', () => {
  it('renders non-empty messages with role labels', () => {
    expect(compactTranscript(ROWS)).toBe('User:\nHi there\n\nAssistant:\nHello!');
  });
});

describe('streamCompactConversation', () => {
  it('streams the summary chunks and reports provider usage', async () => {
    const chat = mockChat([
      { type: 'reasoning', data: 'ignore me' },
      { type: 'text', data: 'Hello ' },
      { type: 'text', data: 'world' },
      { type: 'usage', data: { inputTokens: 120, outputTokens: 30, totalTokens: 150 } },
    ]);
    vi.mocked(aiProvider.modelRuntimeFor).mockResolvedValue({ chat } as never);

    const events = await collect(
      streamCompactConversation({
        db,
        userId: 'user-1',
        provider: 'openai',
        model: 'gpt-4o-mini',
        rows: ROWS,
      }),
    );

    expect(chat).toHaveBeenCalledWith({
      messages: [
        { role: 'system', content: COMPACT_SYSTEM_PROMPT },
        { role: 'user', content: 'User:\nHi there\n\nAssistant:\nHello!' },
      ],
      model: 'gpt-4o-mini',
    });
    expect(events).toEqual([
      { type: 'chunk', text: 'Hello ' },
      { type: 'chunk', text: 'world' },
      { type: 'done', summary: 'Hello world', inputTokens: 120, outputTokens: 30 },
    ]);
  });

  it('estimates tokens when the provider omits usage', async () => {
    const chat = mockChat([{ type: 'text', data: 'Short summary' }]);
    vi.mocked(aiProvider.modelRuntimeFor).mockResolvedValue({ chat } as never);

    const events = await collect(
      streamCompactConversation({
        db,
        userId: 'user-1',
        provider: 'openai',
        model: 'gpt-4o-mini',
        rows: ROWS,
      }),
    );

    const done = events.at(-1);
    expect(done).toMatchObject({ type: 'done', summary: 'Short summary' });
    if (done?.type !== 'done') throw new Error('missing done event');
    expect(done.inputTokens).toBe(
      Math.ceil((COMPACT_SYSTEM_PROMPT + 'User:\nHi there\n\nAssistant:\nHello!').length / 4),
    );
    expect(done.outputTokens).toBe(Math.ceil('Short summary'.length / 4));
  });

  it('fails when the model returns an empty summary', async () => {
    const chat = mockChat([{ type: 'reasoning', data: 'only thinking' }]);
    vi.mocked(aiProvider.modelRuntimeFor).mockResolvedValue({ chat } as never);

    await expect(
      collect(
        streamCompactConversation({
          db,
          userId: 'user-1',
          provider: 'openai',
          model: 'gpt-4o-mini',
          rows: ROWS,
        }),
      ),
    ).rejects.toThrow('The model returned an empty summary.');
  });
});
