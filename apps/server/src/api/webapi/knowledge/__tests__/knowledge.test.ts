import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/knowledge', () => ({
  getDocumentFile: vi.fn(),
  getFolder: vi.fn(),
  uploadDocuments: vi.fn(),
}));

vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as knowledge from '../../../../services/knowledge';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mocked = vi.mocked(knowledge);
const AUTH_HEADER = { authorization: 'Bearer test-session' };

function uploadRequest(path: string, headers: Record<string, string>) {
  const form = new FormData();
  form.append('files', new File([new Uint8Array([104, 105])], 'notes.txt', { type: 'text/plain' }));
  return app.request(path, { method: 'POST', headers, body: form });
}

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('POST /webapi/knowledge/documents/upload', () => {
  it('requires authentication', async () => {
    const res = await uploadRequest('/webapi/knowledge/documents/upload', {});

    expect(res.status).toBe(401);
  });

  it('stores the files and returns the created documents', async () => {
    mocked.uploadDocuments.mockResolvedValue([{ id: 'doc-1', filename: 'notes.txt' }] as never);

    const res = await uploadRequest('/webapi/knowledge/documents/upload', AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(((await res.json()) as { id: string }[])[0]?.id).toBe('doc-1');

    const [, userId, files, options] = mocked.uploadDocuments.mock.calls[0]!;
    expect(userId).toBe('user-1');
    expect(options).toEqual({ parentId: null });
    expect(files[0]?.originalname).toBe('notes.txt');
    expect(files[0]?.buffer.toString()).toBe('hi');
  });

  it('rejects a parent folder that is not owned', async () => {
    mocked.getFolder.mockResolvedValue(null);

    const res = await uploadRequest(
      '/webapi/knowledge/documents/upload?parentId=folder-9',
      AUTH_HEADER,
    );

    expect(res.status).toBe(400);
    expect(mocked.uploadDocuments).not.toHaveBeenCalled();
  });
});

describe('GET /webapi/knowledge/documents/:id/file', () => {
  it('streams the stored object', async () => {
    mocked.getDocumentFile.mockResolvedValue({
      buffer: Buffer.from('pdf-bytes'),
      contentType: 'application/pdf',
      filename: 'a.pdf',
    });

    const res = await app.request('/webapi/knowledge/documents/doc-1/file', {
      headers: AUTH_HEADER,
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/pdf');
    expect(await res.text()).toBe('pdf-bytes');
  });

  it('returns 404 when the document has no stored object', async () => {
    mocked.getDocumentFile.mockResolvedValue(null);

    const res = await app.request('/webapi/knowledge/documents/doc-1/file', {
      headers: AUTH_HEADER,
    });

    expect(res.status).toBe(404);
  });
});

describe('GET /webapi/knowledge/documents/:id/ocr', () => {
  it('returns 404 until OCR is available', async () => {
    const res = await app.request('/webapi/knowledge/documents/doc-1/ocr', {
      headers: AUTH_HEADER,
    });

    expect(res.status).toBe(404);
  });
});
