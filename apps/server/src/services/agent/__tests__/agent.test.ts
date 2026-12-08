import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  createAgent: vi.fn(),
  deleteAgentById: vi.fn(),
  findAgentById: vi.fn(),
  listAgentsByAuthor: vi.fn(),
  updateAgentById: vi.fn(),
}));

vi.mock('../../../integrations/ai/model', () => ({
  createChatModel: vi.fn(() => ({})),
}));

vi.mock('../../../modules/agent-runtime', () => ({
  runAgent: vi.fn(),
  streamAgent: vi.fn(),
}));

vi.mock('../../knowledge/retrieval', () => ({
  retrieveKnowledge: vi.fn(),
}));

import * as repo from '@mera/db';
import * as runtime from '../../../modules/agent-runtime';
import * as retrieval from '../../knowledge/retrieval';
import {
  createAgent,
  deleteAgent,
  getAgent,
  listAgents,
  runTurn,
  streamTurn,
  updateAgent,
} from '../index';

const db = {} as never;

const AGENT = {
  id: 'agent-1',
  name: 'Researcher',
  description: 'Looks things up',
  instructions: 'Be precise.',
  provider: 'gemini',
  model: 'gemini-3.1-flash-lite-preview',
  modelParameters: {},
  tools: [],
  accessLevel: 0,
  recursionLimit: null,
  authorId: 'user-1',
  createdAt: '2026-12-03T00:00:00.000Z',
  updatedAt: '2026-12-03T00:00:00.000Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repo.findAgentById).mockResolvedValue(AGENT as never);
});

describe('agent configuration', () => {
  it('lists the author agents', async () => {
    vi.mocked(repo.listAgentsByAuthor).mockResolvedValue([AGENT] as never);

    const agents = await listAgents(db, 'user-1');

    expect(agents).toHaveLength(1);
    expect(repo.listAgentsByAuthor).toHaveBeenCalledWith(db, 'user-1');
  });

  it('creates an agent for the author', async () => {
    vi.mocked(repo.createAgent).mockResolvedValue(AGENT as never);

    await createAgent(db, 'user-1', {
      name: 'Researcher',
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite-preview',
    });

    expect(repo.createAgent).toHaveBeenCalledWith(db, 'user-1', {
      name: 'Researcher',
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite-preview',
    });
  });

  it('reads a single agent and returns null when it is not owned', async () => {
    vi.mocked(repo.findAgentById).mockResolvedValue(null);

    expect(await getAgent(db, 'agent-1', 'user-1')).toBeNull();
    expect(repo.findAgentById).toHaveBeenCalledWith(db, 'agent-1', 'user-1');
  });

  it('updates and deletes', async () => {
    vi.mocked(repo.updateAgentById).mockResolvedValue(AGENT as never);
    vi.mocked(repo.deleteAgentById).mockResolvedValue(true);

    await updateAgent(db, 'agent-1', 'user-1', { name: 'Renamed' });
    expect(repo.updateAgentById).toHaveBeenCalledWith(db, 'agent-1', 'user-1', { name: 'Renamed' });

    expect(await deleteAgent(db, 'agent-1', 'user-1')).toBe(true);
    expect(repo.deleteAgentById).toHaveBeenCalledWith(db, 'agent-1', 'user-1');
  });
});

describe('runTurn', () => {
  it('retrieves attached documents and injects them into the system prompt', async () => {
    vi.mocked(retrieval.retrieveKnowledge).mockResolvedValue([
      { chunkId: 'c1', documentId: 'd1', filename: 'notes.md', pageIndex: 0, score: 0.8, text: 'alpha' },
    ]);
    vi.mocked(runtime.runAgent).mockResolvedValue({ content: 'Answer', steps: 1, toolCalls: [] });

    const result = await runTurn(db, 'agent-1', 'user-1', {
      input: 'What is 2+2?',
      documentIds: ['d1'],
    });

    expect(retrieval.retrieveKnowledge).toHaveBeenCalledWith(db, 'user-1', 'What is 2+2?', {
      documentIds: ['d1'],
    });
    expect(result.sources).toEqual([{ filename: 'notes.md', pageIndex: 0, score: 0.8 }]);
    const config = vi.mocked(runtime.runAgent).mock.calls[0]?.[1];
    expect(config?.knowledgeContext).toContain('alpha');
  });

  it('rejects when the agent is not owned', async () => {
    vi.mocked(repo.findAgentById).mockResolvedValue(null);

    await expect(runTurn(db, 'agent-1', 'user-1', { input: 'x' })).rejects.toThrow('Agent not found');
  });
});

describe('streamTurn', () => {
  it('attaches the sources to the done event', async () => {
    vi.mocked(retrieval.retrieveKnowledge).mockResolvedValue([
      { chunkId: 'c1', documentId: 'd1', filename: 'notes.md', pageIndex: 0, score: 0.8, text: 'alpha' },
    ]);
    vi.mocked(runtime.streamAgent).mockImplementation(async function* () {
      yield { type: 'text', text: 'hi' };
      yield { type: 'done', content: 'hi', steps: 1, toolCalls: [] };
    });

    const events = [];
    for await (const event of streamTurn(db, 'agent-1', 'user-1', {
      input: 'q',
      documentIds: ['d1'],
    })) {
      events.push(event);
    }

    expect(events.at(-1)).toMatchObject({
      type: 'done',
      sources: [{ filename: 'notes.md', pageIndex: 0, score: 0.8 }],
    });
  });
});
