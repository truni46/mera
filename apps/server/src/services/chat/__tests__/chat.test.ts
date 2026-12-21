import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  insertConversation: vi.fn(),
  listConversationsByUser: vi.fn(),
  findConversationById: vi.fn(),
  updateConversationById: vi.fn(),
  deleteConversationById: vi.fn(),
  listMessagesByConversation: vi.fn(),
}));

import {
  deleteConversationById,
  findConversationById,
  insertConversation,
  listConversationsByUser,
  listMessagesByConversation,
  updateConversationById,
  type ConversationRow,
  type Database,
  type MessageRow,
} from '@mera/db';
import {
  createConversation,
  deleteConversation,
  getConversation,
  getHistory,
  listConversations,
  updateConversation,
} from '../index';

const db = {} as Database;

function conversationRow(over: Partial<ConversationRow> = {}): ConversationRow {
  return {
    id: 'conv-1',
    title: 'New Conversation',
    userId: 'user-1',
    createdAt: new Date('2026-12-03T00:00:00.000Z'),
    updatedAt: new Date('2026-12-03T00:00:00.000Z'),
    metadata: {},
    ...over,
  } as unknown as ConversationRow;
}

function messageRow(over: Partial<MessageRow> = {}): MessageRow {
  return {
    id: 'msg-1',
    conversationId: 'conv-1',
    role: 'user',
    content: 'hello',
    model: null,
    parentId: null,
    createdAt: new Date('2026-12-03T00:00:00.000Z'),
    metadata: null,
    ...over,
  } as unknown as MessageRow;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('listConversations', () => {
  it('maps rows to the wire shape', async () => {
    vi.mocked(listConversationsByUser).mockResolvedValue([conversationRow()]);

    expect(await listConversations(db, 'user-1')).toEqual([
      {
        id: 'conv-1',
        title: 'New Conversation',
        userId: 'user-1',
        createdAt: '2026-12-03T00:00:00.000Z',
        updatedAt: '2026-12-03T00:00:00.000Z',
        metadata: {},
      },
    ]);
  });
});

describe('getConversation', () => {
  it('returns null when the conversation is not the caller\'s', async () => {
    vi.mocked(findConversationById).mockResolvedValue(null);

    expect(await getConversation(db, 'conv-1', 'user-1')).toBeNull();
  });
});

describe('createConversation', () => {
  it('inserts and echoes the new conversation', async () => {
    vi.mocked(insertConversation).mockResolvedValue(conversationRow({ title: 'Trip' }));

    const created = await createConversation(db, 'user-1', 'Trip');

    expect(insertConversation).toHaveBeenCalledWith(db, 'user-1', 'Trip');
    expect(created).toMatchObject({ id: 'conv-1', title: 'Trip' });
  });
});

describe('updateConversation', () => {
  it('skips the write when no title is given', async () => {
    vi.mocked(findConversationById).mockResolvedValue(conversationRow());

    const updated = await updateConversation(db, 'conv-1', 'user-1', undefined);

    expect(updated).toMatchObject({ id: 'conv-1' });
    expect(updateConversationById).not.toHaveBeenCalled();
  });

  it('delegates to the model when a title is given', async () => {
    vi.mocked(updateConversationById).mockResolvedValue(conversationRow({ title: 'Renamed' }));

    const updated = await updateConversation(db, 'conv-1', 'user-1', 'Renamed');

    expect(updateConversationById).toHaveBeenCalledWith(db, 'conv-1', 'user-1', { title: 'Renamed' });
    expect(updated).toMatchObject({ title: 'Renamed' });
  });
});

describe('deleteConversation', () => {
  it('returns the model result', async () => {
    vi.mocked(deleteConversationById).mockResolvedValue(true);

    expect(await deleteConversation(db, 'conv-1', 'user-1')).toBe(true);
  });
});

describe('getHistory', () => {
  it('returns null when the conversation is not the caller\'s', async () => {
    vi.mocked(findConversationById).mockResolvedValue(null);

    expect(await getHistory(db, 'conv-1', 'user-1')).toBeNull();
    expect(listMessagesByConversation).not.toHaveBeenCalled();
  });

  it('hydrates thinking and activities from message metadata', async () => {
    const activities = [
      {
        id: 'thought-1-1',
        kind: 'thought',
        text: 'Plan',
        status: 'success',
        startedAt: 1_000,
        durationMs: 500,
      },
      {
        id: 'call-1',
        kind: 'tool',
        callId: 'call-1',
        name: 'calculator',
        args: { input: '2+2' },
        status: 'success',
        output: '4',
        startedAt: 1_500,
        durationMs: 100,
      },
    ];
    vi.mocked(findConversationById).mockResolvedValue(conversationRow());
    vi.mocked(listMessagesByConversation).mockResolvedValue([
      messageRow({
        id: 'msg-2',
        role: 'assistant',
        content: '4',
        metadata: { thinking: 'Plan', thinkingDuration: 500, activities },
      }),
    ]);

    expect(await getHistory(db, 'conv-1', 'user-1')).toEqual([
      {
        id: 'msg-2',
        role: 'assistant',
        content: '4',
        createdAt: '2026-12-03T00:00:00.000Z',
        model: null,
        parentId: null,
        metadata: { thinking: 'Plan', thinkingDuration: 500, activities },
        thinking: 'Plan',
        thinkingDuration: 500,
        activities,
      },
    ]);
  });

  it('maps stored messages, coercing unknown roles', async () => {
    vi.mocked(findConversationById).mockResolvedValue(conversationRow());
    vi.mocked(listMessagesByConversation).mockResolvedValue([
      messageRow(),
      messageRow({ id: 'msg-2', role: 'tool', content: null }),
    ]);

    expect(await getHistory(db, 'conv-1', 'user-1')).toEqual([
      {
        id: 'msg-1',
        role: 'user',
        content: 'hello',
        createdAt: '2026-12-03T00:00:00.000Z',
        model: null,
        parentId: null,
        metadata: null,
      },
      {
        id: 'msg-2',
        role: 'assistant',
        content: '',
        createdAt: '2026-12-03T00:00:00.000Z',
        model: null,
        parentId: null,
        metadata: null,
      },
    ]);
  });
});
