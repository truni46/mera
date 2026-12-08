import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./repository', () => ({
  create: vi.fn(),
  listByAuthor: vi.fn(),
  findById: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../../integrations/ai/model', () => ({
  createChatModel: vi.fn(() => ({})),
  isSupportedProvider: vi.fn(() => true),
  SUPPORTED_PROVIDERS: ['openai', 'gemini', 'ollama', 'vllm'],
}));

vi.mock('./runtime/graph', () => ({
  runAgent: vi.fn(),
  streamAgent: vi.fn(),
}));

vi.mock('../../services/knowledge/retrieval', () => ({
  retrieveKnowledge: vi.fn(),
}));

vi.mock('../../auth', () => ({
  auth: { api: { getSession: vi.fn() } },
}));

import { buildApp } from '../../app';
import * as runtime from './runtime/graph';
import * as repository from './repository';
import * as retrieval from '../../services/knowledge/retrieval';
import { mockSession } from '../../test/auth';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(repository);
const mockedRuntime = vi.mocked(runtime);
const mockedRetrieval = vi.mocked(retrieval);

const AUTH_HEADER = 'Bearer test-session';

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
  mockSession();
});

describe('agent configuration', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/agents');
    expect(res.status).toBe(401);
  });

  it('lists the caller agents', async () => {
    mocked.listByAuthor.mockResolvedValue([AGENT]);

    const res = await request(app).get('/api/v1/agents').set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([AGENT]);
    expect(mocked.listByAuthor).toHaveBeenCalledWith('user-1');
  });

  it('creates an agent with 201', async () => {
    mocked.create.mockResolvedValue(AGENT);

    const res = await request(app)
      .post('/api/v1/agents')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Researcher', provider: 'gemini', model: 'gemini-3.1-flash-lite-preview' });

    expect(res.status).toBe(201);
    expect(mocked.create).toHaveBeenCalledWith('user-1', {
      name: 'Researcher',
      provider: 'gemini',
      model: 'gemini-3.1-flash-lite-preview',
    });
  });

  it('rejects a create without the required fields', async () => {
    const res = await request(app)
      .post('/api/v1/agents')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Incomplete' });

    expect(res.status).toBe(422);
    expect(mocked.create).not.toHaveBeenCalled();
  });

  it('returns 404 for an agent the caller does not own', async () => {
    mocked.findById.mockResolvedValue(null);

    const res = await request(app).get('/api/v1/agents/other').set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Agent not found' });
  });

  it('patches an agent', async () => {
    mocked.update.mockResolvedValue({ ...AGENT, name: 'Renamed' });

    const res = await request(app)
      .patch('/api/v1/agents/agent-1')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Renamed' });

    expect(res.status).toBe(200);
    expect(mocked.update).toHaveBeenCalledWith('agent-1', 'user-1', { name: 'Renamed' });
  });

  it('deletes an agent with 204', async () => {
    mocked.remove.mockResolvedValue(true);

    const res = await request(app)
      .delete('/api/v1/agents/agent-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(204);
  });

  it('returns 404 when deleting something not owned', async () => {
    mocked.remove.mockResolvedValue(false);

    const res = await request(app)
      .delete('/api/v1/agents/agent-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
  });
});

describe('agent run', () => {
  it('runs a turn and returns the answer', async () => {
    mocked.findById.mockResolvedValue(AGENT);
    mockedRuntime.runAgent.mockResolvedValue({ content: 'Answer', steps: 1, toolCalls: [] });

    const res = await request(app)
      .post('/api/v1/agents/agent-1/run')
      .set('Authorization', AUTH_HEADER)
      .send({ input: 'What is 2+2?' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ content: 'Answer', steps: 1, sources: [] });
    expect(mockedRuntime.runAgent).toHaveBeenCalledWith(
      expect.anything(),
      { instructions: 'Be precise.', tools: [], recursionLimit: undefined, knowledgeContext: undefined },
      { input: 'What is 2+2?', history: [] },
    );
  });

  it('retrieves attached documents and injects them into the system prompt', async () => {
    mocked.findById.mockResolvedValue(AGENT);
    mockedRuntime.runAgent.mockResolvedValue({ content: 'Answer', steps: 1, toolCalls: [] });
    mockedRetrieval.retrieveKnowledge.mockResolvedValue([
      { chunkId: 'c1', documentId: 'd1', filename: 'notes.md', pageIndex: 0, score: 0.8, text: 'alpha' },
    ]);

    const res = await request(app)
      .post('/api/v1/agents/agent-1/run')
      .set('Authorization', AUTH_HEADER)
      .send({ input: 'What is 2+2?', documentIds: ['d1'] });

    expect(res.status).toBe(200);
    expect(mockedRetrieval.retrieveKnowledge).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      'What is 2+2?',
      {
        documentIds: ['d1'],
      },
    );
    expect(res.body.sources).toEqual([{ filename: 'notes.md', pageIndex: 0, score: 0.8 }]);
    const config = mockedRuntime.runAgent.mock.calls[0]?.[1];
    expect(config?.knowledgeContext).toContain('notes.md');
    expect(config?.knowledgeContext).toContain('alpha');
  });

  it('forwards the conversation history', async () => {
    mocked.findById.mockResolvedValue(AGENT);
    mockedRuntime.runAgent.mockResolvedValue({ content: 'ok', steps: 1, toolCalls: [] });

    await request(app)
      .post('/api/v1/agents/agent-1/run')
      .set('Authorization', AUTH_HEADER)
      .send({ input: 'and then?', history: [{ role: 'user', content: 'hi' }] });

    expect(mockedRuntime.runAgent).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      input: 'and then?',
      history: [{ role: 'user', content: 'hi' }],
    });
  });

  it('returns 404 when the agent does not exist', async () => {
    mocked.findById.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/v1/agents/agent-1/run')
      .set('Authorization', AUTH_HEADER)
      .send({ input: 'hi' });

    expect(res.status).toBe(404);
    expect(mockedRuntime.runAgent).not.toHaveBeenCalled();
  });
});

describe('agent stream', () => {
  it('emits chunks and a terminal event as text/event-stream', async () => {
    mocked.findById.mockResolvedValue(AGENT);
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      yield { type: 'text', text: 'Hel' };
      yield { type: 'text', text: 'lo' };
      yield { type: 'done', content: 'Hello', steps: 1, toolCalls: [] };
    });

    const res = await request(app)
      .post('/api/v1/agents/agent-1/stream')
      .set('Authorization', AUTH_HEADER)
      .send({ input: 'hi' });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('data: {"chunk":"Hel"}');
    expect(res.text).toContain('data: {"chunk":"lo"}');
    expect(res.text).toContain('"done":true');
    expect(res.text).toContain('"fullResponse":"Hello"');
  });

  it('reports a model failure as an error event rather than a broken stream', async () => {
    mocked.findById.mockResolvedValue(AGENT);
    mockedRuntime.streamAgent.mockImplementation(async function* () {
      throw new Error('model unavailable');
    });

    const res = await request(app)
      .post('/api/v1/agents/agent-1/stream')
      .set('Authorization', AUTH_HEADER)
      .send({ input: 'hi' });

    expect(res.status).toBe(200);
    expect(res.text).toContain('"error":"model unavailable"');
  });
});
