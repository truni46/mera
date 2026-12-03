import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./repository', () => ({
  listByUser: vi.fn(),
  listByParent: vi.fn(),
  findById: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../../integrations/storage', () => ({
  isR2Key: vi.fn(() => false),
  ocrPathFor: vi.fn((id: string) => `/uploads/ocr/${id}_ocr.txt`),
  removeLocalFile: vi.fn(),
  r2Storage: { enabled: false, deleteObject: vi.fn() },
}));

vi.mock('../../integrations/ai/vectors', () => ({
  forgetDocumentVectors: vi.fn(),
}));

vi.mock('../folder/service', () => ({
  getFolderById: vi.fn(),
}));

vi.mock('../auth/repository', () => ({
  findIdByEmail: vi.fn(),
  findByEmailWithHash: vi.fn(),
  findById: vi.fn(),
  insertUser: vi.fn(),
}));

import { buildApp } from '../../app';
import * as authRepository from '../auth/repository';
import * as folderService from '../folder/service';
import * as storage from '../../integrations/storage';
import * as vectors from '../../integrations/ai/vectors';
import * as repository from './repository';
import { createAccessToken } from '../auth/service';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(repository);
const mockedFolders = vi.mocked(folderService);
const mockedAuth = vi.mocked(authRepository);
const mockedStorage = vi.mocked(storage);
const mockedVectors = vi.mocked(vectors);

const AUTH_HEADER = `Bearer ${createAccessToken('user-1')}`;

const DOC = {
  id: 'doc-1',
  filename: 'Q3.pdf',
  fileType: 'application/pdf',
  fileSize: 240000,
  parentId: null,
  embeddingStatus: 'completed',
  scope: 'personal',
  ownerId: 'user-1',
  storedFilename: 'stored.pdf',
  chunkCount: 12,
  pageCount: 3,
  summary: null,
  summaryStatus: 'completed',
  tags: null,
  ocrStatus: null,
  isScanned: false,
  createdAt: '2026-12-03T00:00:00.000Z',
  updatedAt: '2026-12-03T00:00:00.000Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  mockedAuth.findById.mockResolvedValue({
    id: 'user-1',
    email: 'demo@mera.app',
    username: 'demo',
    fullName: 'Demo User',
    role: 'user',
    preferences: null,
  });
});

describe('GET /api/v1/knowledge/documents', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/knowledge/documents');
    expect(res.status).toBe(401);
  });

  it('lists the user documents', async () => {
    mocked.listByUser.mockResolvedValue([DOC]);

    const res = await request(app)
      .get('/api/v1/knowledge/documents')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([DOC]);
    expect(mocked.listByUser).toHaveBeenCalledWith('user-1', undefined);
  });

  it('passes the scope filter through', async () => {
    mocked.listByUser.mockResolvedValue([]);

    await request(app)
      .get('/api/v1/knowledge/documents?scope=personal')
      .set('Authorization', AUTH_HEADER);

    expect(mocked.listByUser).toHaveBeenCalledWith('user-1', 'personal');
  });

  it('lists by folder when parentId is given', async () => {
    mockedFolders.getFolderById.mockResolvedValue({
      id: 'folder-1',
      userId: 'user-1',
      name: 'Reports',
      createdAt: null,
    });
    mocked.listByParent.mockResolvedValue([DOC]);

    const res = await request(app)
      .get('/api/v1/knowledge/documents?parentId=folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(mocked.listByParent).toHaveBeenCalledWith('user-1', 'folder-1');
  });

  it('returns 404 when the folder is not owned', async () => {
    mockedFolders.getFolderById.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/v1/knowledge/documents?parentId=someone-elses')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Folder not found' });
    expect(mocked.listByParent).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/knowledge/documents/:id', () => {
  it('returns the document', async () => {
    mocked.findById.mockResolvedValue(DOC);

    const res = await request(app)
      .get('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe('doc-1');
  });

  it('hides a document owned by someone else', async () => {
    mocked.findById.mockResolvedValue({ ...DOC, ownerId: 'other-user' });

    const res = await request(app)
      .get('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
  });

  it('returns 404 for an unknown document', async () => {
    mocked.findById.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/v1/knowledge/documents/nope')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/v1/knowledge/documents/:id', () => {
  it('renames and keeps only the allowed fields', async () => {
    mocked.findById.mockResolvedValue(DOC);
    mocked.update.mockResolvedValue({ ...DOC, filename: 'renamed.pdf' });

    const res = await request(app)
      .patch('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER)
      .send({ filename: 'renamed.pdf', embeddingStatus: 'hacked', junk: 1 });

    expect(res.status).toBe(200);
    // embeddingStatus is not in the allowed set, so it never reaches the query.
    expect(mocked.update).toHaveBeenCalledWith('doc-1', 'user-1', { filename: 'renamed.pdf' });
  });

  it('does not run an update when nothing allowed was sent', async () => {
    mocked.findById.mockResolvedValue(DOC);

    const res = await request(app)
      .patch('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER)
      .send({});

    expect(res.status).toBe(200);
    expect(mocked.update).not.toHaveBeenCalled();
  });

  it('returns 404 when the document is not owned', async () => {
    mocked.findById.mockResolvedValue({ ...DOC, ownerId: 'other-user' });

    const res = await request(app)
      .patch('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER)
      .send({ filename: 'x' });

    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/v1/knowledge/documents/:id', () => {
  it('removes the row, the local files and the vectors', async () => {
    mocked.findById.mockResolvedValue(DOC);
    mocked.remove.mockResolvedValue({
      filePath: '/uploads/stored.pdf',
      ocrFilePath: '/uploads/ocr/doc-1_ocr.txt',
      ownerId: 'user-1',
    });

    const res = await request(app)
      .delete('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'success' });
    expect(mocked.remove).toHaveBeenCalledWith('doc-1', 'user-1');
    expect(mockedStorage.removeLocalFile).toHaveBeenCalledWith('/uploads/stored.pdf');
    expect(mockedStorage.removeLocalFile).toHaveBeenCalledWith('/uploads/ocr/doc-1_ocr.txt');
    // DOC.embeddingStatus is 'completed', so the vectors are cleaned up too.
    expect(mockedVectors.forgetDocumentVectors).toHaveBeenCalledWith(
      'doc-1',
      'user-1',
      expect.any(String),
    );
  });

  it('skips the vector cleanup for a document that was never indexed', async () => {
    mocked.findById.mockResolvedValue({ ...DOC, embeddingStatus: 'failed' });
    mocked.remove.mockResolvedValue({
      filePath: '/uploads/stored.pdf',
      ocrFilePath: null,
      ownerId: 'user-1',
    });

    await request(app)
      .delete('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER);

    expect(mockedVectors.forgetDocumentVectors).not.toHaveBeenCalled();
  });

  it('returns 404 for a document owned by someone else', async () => {
    mocked.remove.mockResolvedValue(null);

    const res = await request(app)
      .delete('/api/v1/knowledge/documents/doc-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(mockedStorage.removeLocalFile).not.toHaveBeenCalled();
  });
});
