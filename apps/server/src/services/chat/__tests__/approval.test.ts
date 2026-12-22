import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  findAgentRunById: vi.fn(),
  updateAgentRunById: vi.fn(),
  insertMessage: vi.fn(),
}));

vi.mock('../../../integrations/agent-runtime', () => ({
  APPROVAL_RUN_TTL_MS: 600_000,
  pendingApproval: vi.fn(),
  resumeAgentTurn: vi.fn(),
}));

vi.mock('../../memory', () => ({
  maybeExtractMemory: vi.fn(),
}));

import {
  findAgentRunById,
  insertMessage,
  updateAgentRunById,
  type AgentRunRow,
  type Database,
} from '@mera/db';
import * as runtime from '../../../integrations/agent-runtime';
import { resolveApproval } from '../approval';

const db = {} as Database;

const envelope = {
  agentState: { status: 'waiting_for_human', messages: [] },
  turn: { provider: 'openai', model: 'gpt-test' },
  parentMessageId: 'msg-parent',
};

function runRow(over: Partial<AgentRunRow> = {}): AgentRunRow {
  return {
    id: 'run-1',
    userId: 'user-1',
    conversationId: 'conv-1',
    agentId: null,
    status: 'waiting_for_human',
    state: envelope,
    pendingRequest: { kind: 'approve', calls: [] },
    parentMessageId: 'msg-parent',
    error: null,
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  } as unknown as AgentRunRow;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(findAgentRunById).mockResolvedValue(runRow());
  vi.mocked(updateAgentRunById).mockResolvedValue(runRow());
  vi.mocked(insertMessage).mockResolvedValue({ id: 'msg-new' } as never);
});

describe('resolveApproval', () => {
  it('marks expired runs and rejects them with 409', async () => {
    vi.mocked(findAgentRunById).mockResolvedValue(
      runRow({ expiresAt: new Date(Date.now() - 1000) }),
    );
    await expect(
      resolveApproval(db, 'user-1', { runId: 'run-1', approved: true }),
    ).rejects.toMatchObject({ status: 409 });
    expect(updateAgentRunById).toHaveBeenCalledWith(db, 'run-1', 'user-1', {
      status: 'expired',
    });
    expect(runtime.resumeAgentTurn).not.toHaveBeenCalled();
  });

  it('resumes an approved run and persists the final assistant reply', async () => {
    vi.mocked(runtime.resumeAgentTurn).mockResolvedValue({
      result: {
        state: {
          status: 'done',
          messages: [{ role: 'assistant', content: 'All done.' }],
        },
        events: [{ type: 'text', text: 'All done.' }],
      } as never,
      state: {} as never,
    });
    vi.mocked(runtime.pendingApproval).mockReturnValue(null);

    const result = await resolveApproval(db, 'user-1', { runId: 'run-1', approved: true });

    expect(runtime.resumeAgentTurn).toHaveBeenCalledWith(
      db,
      'user-1',
      envelope.turn,
      envelope.agentState,
      { kind: 'approve', approved: true },
    );
    expect(result).toMatchObject({ status: 'completed', content: 'All done.' });
    expect(insertMessage).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        userId: 'user-1',
        conversationId: 'conv-1',
        role: 'assistant',
        content: 'All done.',
        model: 'gpt-test',
        parentId: 'msg-parent',
      }),
    );
    expect(updateAgentRunById).toHaveBeenCalledWith(
      db,
      'run-1',
      'user-1',
      expect.objectContaining({ status: 'completed', pendingRequest: null }),
    );
  });

  it('rejects a run with the user reason and feeds it back to the runtime', async () => {
    vi.mocked(runtime.resumeAgentTurn).mockResolvedValue({
      result: {
        state: { status: 'done', messages: [{ role: 'assistant', content: 'Okay.' }] },
        events: [],
      } as never,
      state: {} as never,
    });
    vi.mocked(runtime.pendingApproval).mockReturnValue(null);

    await resolveApproval(db, 'user-1', {
      runId: 'run-1',
      approved: false,
      reason: 'Not now',
    });

    expect(runtime.resumeAgentTurn).toHaveBeenCalledWith(
      db,
      'user-1',
      envelope.turn,
      envelope.agentState,
      { kind: 'approve', approved: false, reason: 'Not now' },
    );
  });

  it('persists a follow-up approval request when the model asks again', async () => {
    vi.mocked(runtime.resumeAgentTurn).mockResolvedValue({
      result: {
        state: { status: 'waiting_for_human', messages: [] } as never,
        events: [],
      } as never,
      state: {} as never,
    });
    vi.mocked(runtime.pendingApproval).mockReturnValue({
      kind: 'approve',
      calls: [{ id: 'c2', name: 'delete_file', args: { path: 'a.txt' } }],
      reason: 'Approval required for: delete_file',
    });

    const result = await resolveApproval(db, 'user-1', { runId: 'run-1', approved: true });

    expect(result).toMatchObject({
      status: 'approval_required',
      approval: {
        runId: 'run-1',
        calls: [{ id: 'c2', name: 'delete_file', args: { path: 'a.txt' } }],
      },
    });
    expect(updateAgentRunById).toHaveBeenCalledWith(
      db,
      'run-1',
      'user-1',
      expect.objectContaining({ status: 'waiting_for_human' }),
    );
    expect(insertMessage).not.toHaveBeenCalled();
  });

  it('marks the run failed when resume throws', async () => {
    vi.mocked(runtime.resumeAgentTurn).mockRejectedValue(new Error('boom'));
    await expect(
      resolveApproval(db, 'user-1', { runId: 'run-1', approved: true }),
    ).rejects.toThrow('boom');
    expect(updateAgentRunById).toHaveBeenCalledWith(db, 'run-1', 'user-1', { status: 'failed' });
  });

  it('rejects runs that are not pending', async () => {
    vi.mocked(findAgentRunById).mockResolvedValue(runRow({ status: 'completed' }));
    await expect(
      resolveApproval(db, 'user-1', { runId: 'run-1', approved: true }),
    ).rejects.toMatchObject({ status: 409 });
  });
});
