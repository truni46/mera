import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./repository', () => ({
  createFolder: vi.fn(),
  findFolder: vi.fn(),
  listChildren: vi.fn(),
  listDocuments: vi.fn(),
  findDocument: vi.fn(),
  renameFolder: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  getSubtreeIds: vi.fn(),
  deleteMany: vi.fn(),
  findAssets: vi.fn(),
  listChunkIds: vi.fn(),
  deleteChunks: vi.fn(),
  deleteFileRows: vi.fn(),
  countFilesByHash: vi.fn(),
  deleteGlobalFile: vi.fn(),
  findGlobalFile: vi.fn(),
  upsertGlobalFile: vi.fn(),
  createFile: vi.fn(),
  createDocument: vi.fn(),
  saveParsedContent: vi.fn(),
  mergeDocumentMetadata: vi.fn(),
  insertChunks: vi.fn(),
  listChunkTexts: vi.fn(),
  insertEmbeddings: vi.fn(),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  setFileTasks: vi.fn(),
}));

vi.mock('../../auth', () => ({
  auth: { api: { getSession: vi.fn() } },
}));

import { buildApp } from '../../app';
import * as repository from './repository';
import { mockSession } from '../../test/auth';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(repository);

const AUTH_HEADER = 'Bearer test-session';

const FOLDER = {
  id: 'folder-1',
  userId: 'user-1',
  parentId: null,
  name: 'Reports',
  createdAt: '2026-12-03T00:00:00.000Z',
  updatedAt: '2026-12-03T00:00:00.000Z',
};

const DOC = {
  id: 'doc-1',
  filename: 'Q3.pdf',
  fileType: 'application/pdf',
  parentId: null,
  description: null,
  createdAt: '2026-12-03T00:00:00.000Z',
  updatedAt: '2026-12-03T00:00:00.000Z',
  metadata: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
  mocked.listChildren.mockResolvedValue({ folders: [], documents: [] });
  // Delete paths gather assets/chunks before removing a row.
  mocked.findAssets.mockResolvedValue([]);
  mocked.listChunkIds.mockResolvedValue([]);
  mocked.countFilesByHash.mockResolvedValue(0);
});

describe('POST /api/v1/knowledge/folders', () => {
  it('creates a folder', async () => {
    mocked.createFolder.mockResolvedValue(FOLDER);

    const res = await request(app)
      .post('/api/v1/knowledge/folders')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Reports' });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe('folder-1');
    expect(mocked.createFolder).toHaveBeenCalledWith('user-1', 'Reports', null);
  });

  it('rejects a blank name with 400', async () => {
    const res = await request(app)
      .post('/api/v1/knowledge/folders')
      .set('Authorization', AUTH_HEADER)
      .send({ name: '   ' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: 'Folder name cannot be empty' });
  });

  it('rejects a duplicate name in the same parent, case-insensitively', async () => {
    mocked.listChildren.mockResolvedValue({
      folders: [{ ...FOLDER, name: 'reports' }],
      documents: [],
    });

    const res = await request(app)
      .post('/api/v1/knowledge/folders')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'REPORTS' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: 'A folder with this name already exists' });
  });

  it('rejects a parent folder owned by someone else', async () => {
    mocked.findFolder.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/v1/knowledge/folders')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Nested', parentId: 'folder-1' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: 'Parent folder not found' });
  });
});

describe('GET /api/v1/knowledge/folders/contents', () => {
  it('returns folders and documents for the root', async () => {
    mocked.listChildren.mockResolvedValue({ folders: [FOLDER], documents: [] });

    const res = await request(app)
      .get('/api/v1/knowledge/folders/contents')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body.folders).toHaveLength(1);
    expect(res.body.documents).toEqual([]);
    expect(mocked.listChildren).toHaveBeenCalledWith('user-1', null);
  });

  it('scopes to a folder when parentId is given', async () => {
    mocked.findFolder.mockResolvedValue(FOLDER);

    await request(app)
      .get('/api/v1/knowledge/folders/contents?parentId=folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(mocked.listChildren).toHaveBeenCalledWith('user-1', 'folder-1');
  });

  it('returns 404 for a folder that is not owned', async () => {
    mocked.findFolder.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/v1/knowledge/folders/contents?parentId=folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Folder not found' });
  });
});

describe('PATCH /api/v1/knowledge/folders/:id', () => {
  it('renames a folder', async () => {
    mocked.findFolder.mockResolvedValue(FOLDER);
    mocked.listChildren.mockResolvedValue({ folders: [FOLDER], documents: [] });
    mocked.renameFolder.mockResolvedValue({ ...FOLDER, name: 'Renamed' });

    const res = await request(app)
      .patch('/api/v1/knowledge/folders/folder-1')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Renamed' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Renamed');
  });

  it('rejects a clash with a sibling', async () => {
    mocked.findFolder.mockResolvedValue(FOLDER);
    mocked.listChildren.mockResolvedValue({
      folders: [FOLDER, { ...FOLDER, id: 'folder-2', name: 'Other' }],
      documents: [],
    });

    const res = await request(app)
      .patch('/api/v1/knowledge/folders/folder-1')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'other' });

    expect(res.status).toBe(400);
  });

  it('returns 404 when the folder is not owned', async () => {
    mocked.findFolder.mockResolvedValue(null);

    const res = await request(app)
      .patch('/api/v1/knowledge/folders/folder-1')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'x' });

    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/v1/knowledge/folders/:id', () => {
  it('deletes the whole subtree', async () => {
    mocked.findFolder.mockResolvedValue(FOLDER);
    mocked.getSubtreeIds.mockResolvedValue(['folder-1', 'folder-2', 'doc-1']);

    const res = await request(app)
      .delete('/api/v1/knowledge/folders/folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'success' });
    expect(mocked.deleteMany).toHaveBeenCalledWith(['folder-1', 'folder-2', 'doc-1'], 'user-1');
  });

  it('returns 404 when the folder is not owned', async () => {
    mocked.findFolder.mockResolvedValue(null);

    const res = await request(app)
      .delete('/api/v1/knowledge/folders/folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(mocked.deleteMany).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/knowledge/documents', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/knowledge/documents');
    expect(res.status).toBe(401);
  });

  it('lists the user documents', async () => {
    mocked.listDocuments.mockResolvedValue([DOC]);

    const res = await request(app)
      .get('/api/v1/knowledge/documents')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([DOC]);
    expect(mocked.listDocuments).toHaveBeenCalledWith('user-1');
  });

  it('lists the documents inside a folder', async () => {
    mocked.findFolder.mockResolvedValue(FOLDER);
    mocked.listChildren.mockResolvedValue({ folders: [], documents: [DOC] });

    const res = await request(app)
      .get('/api/v1/knowledge/documents?parentId=folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([DOC]);
    expect(mocked.listChildren).toHaveBeenCalledWith('user-1', 'folder-1');
  });

  it('returns 404 when the folder is not owned', async () => {
    mocked.findFolder.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/v1/knowledge/documents?parentId=someone-elses')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Folder not found' });
    expect(mocked.listDocuments).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/knowledge/documents/:id', () => {
  it('returns the document', async () => {
    mocked.findDocument.mockResolvedValue(DOC);

    const res = await request(app)
      .get('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe('doc-1');
  });

  it('returns 404 for a document owned by someone else', async () => {
    mocked.findDocument.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/v1/knowledge/documents/:id', () => {
  it('renames and keeps only the allowed fields', async () => {
    mocked.findDocument.mockResolvedValue(DOC);
    mocked.update.mockResolvedValue({ ...DOC, filename: 'renamed.pdf' });

    const res = await request(app)
      .patch('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER)
      .send({ filename: 'renamed.pdf', fileType: 'hacked', junk: 1 });

    expect(res.status).toBe(200);
    // fileType is not in the allowed set, so it never reaches the query.
    expect(mocked.update).toHaveBeenCalledWith('doc-1', 'user-1', { filename: 'renamed.pdf' });
  });

  it('does not run an update when nothing allowed was sent', async () => {
    mocked.findDocument.mockResolvedValue(DOC);

    const res = await request(app)
      .patch('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER)
      .send({});

    expect(res.status).toBe(200);
    expect(mocked.update).not.toHaveBeenCalled();
  });

  it('returns 404 when the document is not owned', async () => {
    mocked.findDocument.mockResolvedValue(null);

    const res = await request(app)
      .patch('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER)
      .send({ filename: 'x' });

    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/v1/knowledge/documents/:id', () => {
  it('removes the row', async () => {
    mocked.remove.mockResolvedValue(true);

    const res = await request(app)
      .delete('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'success' });
    expect(mocked.remove).toHaveBeenCalledWith('doc-1', 'user-1');
  });

  it('returns 404 for a document owned by someone else', async () => {
    mocked.remove.mockResolvedValue(false);

    const res = await request(app)
      .delete('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
  });
});
