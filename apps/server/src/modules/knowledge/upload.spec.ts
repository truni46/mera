import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./service', () => ({
  createFolder: vi.fn(),
  deleteDocument: vi.fn(),
  deleteFolder: vi.fn(),
  getContents: vi.fn(),
  getDocument: vi.fn(),
  getDocumentFile: vi.fn(),
  getFolder: vi.fn(),
  listDocuments: vi.fn(),
  renameFolder: vi.fn(),
  updateDocument: vi.fn(),
  uploadDocuments: vi.fn(),
}));

vi.mock('../../auth', () => ({
  auth: { api: { getSession: vi.fn() } },
}));

import { buildApp } from '../../app';
import * as service from './service';
import { mockSession } from '../../test/auth';

const app = buildApp({ checkDb: async () => true });
const mocked = vi.mocked(service);

const AUTH_HEADER = 'Bearer test-session';

const DOC = {
  id: 'doc-1',
  filename: 'notes.txt',
  fileType: 'text/plain',
  parentId: null,
  description: null,
  createdAt: '2026-12-03T00:00:00.000Z',
  updatedAt: '2026-12-03T00:00:00.000Z',
  metadata: null,
  embeddingStatus: 'pending',
};

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('POST /api/v1/knowledge/documents/upload', () => {
  it('requires authentication', async () => {
    const res = await request(app).post('/api/v1/knowledge/documents/upload');
    expect(res.status).toBe(401);
  });

  it('rejects an upload with no files', async () => {
    const res = await request(app)
      .post('/api/v1/knowledge/documents/upload')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: 'No files uploaded' });
  });

  it('stores the files and returns the created documents', async () => {
    mocked.uploadDocuments.mockResolvedValue([DOC as never]);

    const res = await request(app)
      .post('/api/v1/knowledge/documents/upload')
      .set('Authorization', AUTH_HEADER)
      .attach('files', Buffer.from('hello'), 'notes.txt');

    expect(res.status).toBe(200);
    expect(res.body[0].id).toBe('doc-1');

    const [userId, files, options] = mocked.uploadDocuments.mock.calls[0]!;
    expect(userId).toBe('user-1');
    expect(options).toEqual({ parentId: null });
    expect(files[0]?.originalname).toBe('notes.txt');
    expect(files[0]?.buffer.toString()).toBe('hello');
  });

  it('rejects a parent folder that is not owned', async () => {
    mocked.getFolder.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/v1/knowledge/documents/upload?parentId=folder-9')
      .set('Authorization', AUTH_HEADER)
      .attach('files', Buffer.from('x'), 'a.txt');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: 'Parent folder not found' });
    expect(mocked.uploadDocuments).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/knowledge/documents/:id/file', () => {
  it('streams the stored object', async () => {
    mocked.getDocumentFile.mockResolvedValue({
      buffer: Buffer.from('pdf-bytes'),
      contentType: 'application/pdf',
      filename: 'a.pdf',
    });

    const res = await request(app)
      .get('/api/v1/knowledge/documents/doc-1/file')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(res.body).toString()).toBe('pdf-bytes');
  });

  it('returns 404 when the document has no stored object', async () => {
    mocked.getDocumentFile.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/v1/knowledge/documents/doc-1/file')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
  });
});

describe('GET /api/v1/knowledge/documents/:id/ocr', () => {
  it('returns 404 until OCR is available', async () => {
    const res = await request(app)
      .get('/api/v1/knowledge/documents/doc-1/ocr')
      .set('Authorization', AUTH_HEADER);

    expect(res.status).toBe(404);
  });
});
