import { beforeEach, describe, expect, it, vi } from 'vitest';
import superjson from 'superjson';

vi.mock('../../../../services/knowledge', () => ({
  createFolder: vi.fn(),
  deleteDocument: vi.fn(),
  deleteFolder: vi.fn(),
  getContents: vi.fn(),
  getDocument: vi.fn(),
  getFolder: vi.fn(),
  listDocuments: vi.fn(),
  renameFolder: vi.fn(),
  updateDocument: vi.fn(),
}));

vi.mock('../../../../services/knowledge/retrieval', () => ({ retrieveKnowledge: vi.fn() }));
vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as knowledge from '../../../../services/knowledge';
import * as retrieval from '../../../../services/knowledge/retrieval';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mocked = vi.mocked(knowledge);
const mockedRetrieval = vi.mocked(retrieval);
const AUTH_HEADER = { authorization: 'Bearer test-session' };
const JSON_HEADER = { ...AUTH_HEADER, 'content-type': 'application/json' };

function get(path: string, input: unknown) {
  return app.request(`${path}?input=${encodeURIComponent(superjson.stringify(input))}`, {
    headers: AUTH_HEADER,
  });
}

function post(path: string, input: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: JSON_HEADER,
    body: superjson.stringify(input),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
  vi.mocked(knowledge.getContents).mockResolvedValue({ folders: [], documents: [] });
});

describe('knowledge.folderCreate', () => {
  it('passes the name and parent to the service', async () => {
    mocked.createFolder.mockResolvedValue({ id: 'folder-1', name: 'Reports' } as never);

    const res = await post('/trpc/knowledge.folderCreate', { name: 'Reports', parentId: null });

    expect(res.status).toBe(200);
    expect(mocked.createFolder).toHaveBeenCalledWith(expect.anything(), 'user-1', 'Reports', null);
  });
});

describe('knowledge.folderContents', () => {
  it('maps a missing folder to NOT_FOUND', async () => {
    mocked.getFolder.mockResolvedValue(null);

    const res = await get('/trpc/knowledge.folderContents', { parentId: 'folder-9' });

    expect(res.status).toBe(404);
    expect(mocked.getContents).not.toHaveBeenCalled();
  });

  it('returns the contents', async () => {
    mocked.getFolder.mockResolvedValue({ id: 'folder-1' } as never);
    mocked.getContents.mockResolvedValue({
      folders: [{ id: 'folder-2', name: 'Nested' }],
      documents: [],
    } as never);

    const res = await get('/trpc/knowledge.folderContents', { parentId: 'folder-1' });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: { folders: unknown[] } } } };
    expect(body.result.data.json.folders).toHaveLength(1);
  });
});

describe('knowledge.documentList', () => {
  it('requires authentication', async () => {
    mocked.listDocuments.mockResolvedValue([]);

    const res = await app.request('/trpc/knowledge.documentList?input=%7B%22json%22%3A%7B%7D%7D');

    expect(res.status).toBe(401);
  });

  it('lists the user documents', async () => {
    mocked.listDocuments.mockResolvedValue([{ id: 'doc-1' }] as never);

    const res = await get('/trpc/knowledge.documentList', {});

    expect(res.status).toBe(200);
    expect(mocked.listDocuments).toHaveBeenCalledWith(expect.anything(), 'user-1');
  });

  it('lists the documents inside a folder', async () => {
    mocked.getFolder.mockResolvedValue({ id: 'folder-1' } as never);
    mocked.getContents.mockResolvedValue({ folders: [], documents: [{ id: 'doc-1' }] } as never);

    const res = await get('/trpc/knowledge.documentList', { parentId: 'folder-1' });

    expect(res.status).toBe(200);
    expect(mocked.getContents).toHaveBeenCalledWith(expect.anything(), 'user-1', 'folder-1');
  });
});

describe('knowledge.documentGet', () => {
  it('maps a missing document to NOT_FOUND', async () => {
    mocked.getDocument.mockResolvedValue(null);

    const res = await get('/trpc/knowledge.documentGet', { documentId: 'doc-1' });

    expect(res.status).toBe(404);
  });
});

describe('knowledge.documentUpdate', () => {
  it('maps a missing document to NOT_FOUND', async () => {
    mocked.updateDocument.mockResolvedValue(null);

    const res = await post('/trpc/knowledge.documentUpdate', {
      documentId: 'doc-1',
      filename: 'renamed.txt',
    });

    expect(res.status).toBe(404);
  });

  it('passes the allowed fields through', async () => {
    mocked.updateDocument.mockResolvedValue({ id: 'doc-1', filename: 'renamed.txt' } as never);

    const res = await post('/trpc/knowledge.documentUpdate', {
      documentId: 'doc-1',
      filename: 'renamed.txt',
    });

    expect(res.status).toBe(200);
    expect(mocked.updateDocument).toHaveBeenCalledWith(expect.anything(), 'doc-1', 'user-1', {
      title: undefined,
      filename: 'renamed.txt',
      description: undefined,
    });
  });
});

describe('knowledge.documentDelete', () => {
  it('maps a missing document to NOT_FOUND', async () => {
    mocked.deleteDocument.mockResolvedValue(false);

    const res = await post('/trpc/knowledge.documentDelete', { documentId: 'doc-1' });

    expect(res.status).toBe(404);
  });
});

describe('knowledge.search', () => {
  it('scopes the search to the user and passes the options', async () => {
    mockedRetrieval.retrieveKnowledge.mockResolvedValue([
      { chunkId: 'c1', documentId: 'd1', filename: 'a.md', pageIndex: 0, score: 0.9, text: 'hi' },
    ]);

    const res = await get('/trpc/knowledge.search', {
      query: 'hello',
      documentIds: ['d1'],
      topK: 3,
    });

    expect(res.status).toBe(200);
    expect(mockedRetrieval.retrieveKnowledge).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      'hello',
      { documentIds: ['d1'], topK: 3, minScore: undefined },
    );
  });
});
