import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./repository', () => ({
  create: vi.fn(),
  findById: vi.fn(),
  listByParent: vi.fn(),
  rename: vi.fn(),
  getAllDescendants: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock('../document/service', () => ({
  listDocuments: vi.fn(),
  deleteDocument: vi.fn(),
}));

vi.mock('../auth/repository', () => ({
  findIdByEmail: vi.fn(),
  findByEmailWithHash: vi.fn(),
  findById: vi.fn(),
  insertUser: vi.fn(),
}));

import { buildApp } from '../../app';
import * as authRepository from '../auth/repository';
import * as documentService from '../document/service';
import * as repository from './repository';
import { createAccessToken } from '../auth/service';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(repository);
const mockedDocuments = vi.mocked(documentService);
const mockedAuth = vi.mocked(authRepository);

const AUTH_HEADER = `Bearer ${createAccessToken('user-1')}`;

const FOLDER = {
  id: 'folder-1',
  userId: 'user-1',
  parentId: null,
  name: 'Reports',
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
  mockedDocuments.listDocuments.mockResolvedValue([]);
});

describe('POST /api/v1/folders', () => {
  it('creates a folder', async () => {
    mocked.listByParent.mockResolvedValue([]);
    mocked.create.mockResolvedValue(FOLDER);

    const res = await request(app)
      .post('/api/v1/folders')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Reports' });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe('folder-1');
    expect(mocked.create).toHaveBeenCalledWith('user-1', 'Reports', null);
  });

  it('rejects a blank name with 400', async () => {
    const res = await request(app)
      .post('/api/v1/folders')
      .set('Authorization', AUTH_HEADER)
      .send({ name: '   ' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: 'Folder name cannot be empty' });
  });

  it('rejects a duplicate name in the same parent, case-insensitively', async () => {
    mocked.listByParent.mockResolvedValue([{ ...FOLDER, name: 'reports' }]);

    const res = await request(app)
      .post('/api/v1/folders')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'REPORTS' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: 'A folder with this name already exists' });
  });

  it('rejects a parent folder owned by someone else', async () => {
    mocked.findById.mockResolvedValue({ ...FOLDER, userId: 'other-user' });

    const res = await request(app)
      .post('/api/v1/folders')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Nested', parentId: 'folder-1' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: 'Parent folder not found' });
  });
});

describe('GET /api/v1/folders/contents', () => {
  it('returns folders and documents for the root', async () => {
    mocked.listByParent.mockResolvedValue([FOLDER]);

    const res = await request(app)
      .get('/api/v1/folders/contents')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body.folders).toHaveLength(1);
    expect(res.body.documents).toEqual([]);
    expect(mocked.listByParent).toHaveBeenCalledWith('user-1', null);
    expect(mockedDocuments.listDocuments).toHaveBeenCalledWith('user-1', undefined, undefined);
  });

  it('scopes to a folder when parentId is given', async () => {
    mocked.findById.mockResolvedValue(FOLDER);
    mocked.listByParent.mockResolvedValue([]);

    await request(app)
      .get('/api/v1/folders/contents?parentId=folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(mocked.listByParent).toHaveBeenCalledWith('user-1', 'folder-1');
    expect(mockedDocuments.listDocuments).toHaveBeenCalledWith('user-1', undefined, 'folder-1');
  });

  it('returns 404 for a folder that is not owned', async () => {
    mocked.findById.mockResolvedValue({ ...FOLDER, userId: 'other-user' });

    const res = await request(app)
      .get('/api/v1/folders/contents?parentId=folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ detail: 'Folder not found' });
  });
});

describe('PATCH /api/v1/folders/:id', () => {
  it('renames a folder', async () => {
    mocked.findById.mockResolvedValue(FOLDER);
    mocked.listByParent.mockResolvedValue([FOLDER]);
    mocked.rename.mockResolvedValue({ ...FOLDER, name: 'Renamed' });

    const res = await request(app)
      .patch('/api/v1/folders/folder-1')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Renamed' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Renamed');
  });

  it('allows renaming a folder to its own name', async () => {
    mocked.findById.mockResolvedValue(FOLDER);
    mocked.listByParent.mockResolvedValue([FOLDER]);
    mocked.rename.mockResolvedValue(FOLDER);

    const res = await request(app)
      .patch('/api/v1/folders/folder-1')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'Reports' });

    expect(res.status).toBe(200);
  });

  it('rejects a clash with a sibling', async () => {
    mocked.findById.mockResolvedValue(FOLDER);
    mocked.listByParent.mockResolvedValue([FOLDER, { ...FOLDER, id: 'folder-2', name: 'Other' }]);

    const res = await request(app)
      .patch('/api/v1/folders/folder-1')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'other' });

    expect(res.status).toBe(400);
  });

  it('returns 404 when the folder is not owned', async () => {
    mocked.findById.mockResolvedValue({ ...FOLDER, userId: 'other-user' });

    const res = await request(app)
      .patch('/api/v1/folders/folder-1')
      .set('Authorization', AUTH_HEADER)
      .send({ name: 'x' });

    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/v1/folders/:id', () => {
  it('deletes the subtree and the documents inside it', async () => {
    mocked.findById.mockResolvedValue(FOLDER);
    mocked.getAllDescendants.mockResolvedValue(['folder-1', 'folder-2']);
    mockedDocuments.listDocuments
      .mockResolvedValueOnce([{ id: 'doc-1', filename: 'a.pdf', ownerId: 'user-1' }])
      .mockResolvedValueOnce([]);
    mockedDocuments.deleteDocument.mockResolvedValue(true);

    const res = await request(app)
      .delete('/api/v1/folders/folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'success' });
    expect(mockedDocuments.deleteDocument).toHaveBeenCalledTimes(1);
    expect(mockedDocuments.deleteDocument).toHaveBeenCalledWith(
      'doc-1',
      'user-1',
      expect.any(String),
    );
    expect(mocked.deleteMany).toHaveBeenCalledWith(['folder-1', 'folder-2'], 'user-1');
  });

  it('still removes the folders when a document fails to delete', async () => {
    mocked.findById.mockResolvedValue(FOLDER);
    mocked.getAllDescendants.mockResolvedValue(['folder-1']);
    mockedDocuments.listDocuments.mockResolvedValue([
      { id: 'doc-1', filename: 'a.pdf', ownerId: 'user-1' },
    ]);
    mockedDocuments.deleteDocument.mockRejectedValue(new Error('storage down'));

    const res = await request(app)
      .delete('/api/v1/folders/folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(mocked.deleteMany).toHaveBeenCalledWith(['folder-1'], 'user-1');
  });

  it('returns 404 when the folder is not owned', async () => {
    mocked.findById.mockResolvedValue({ ...FOLDER, userId: 'other-user' });

    const res = await request(app)
      .delete('/api/v1/folders/folder-1')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(mocked.deleteMany).not.toHaveBeenCalled();
  });
});
