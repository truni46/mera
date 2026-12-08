import { Hono } from 'hono';
import { auth } from '../../../auth';
import { db } from '../../../db/client';
import {
  getDocumentFile,
  getFolder,
  uploadDocuments,
  type UploadedFile,
} from '../../../services/knowledge';

/**
 * Knowledge routes that do not fit tRPC: multipart upload and binary download of
 * a document. The folder/document tree itself lives in the tRPC router.
 */
export const knowledgeWebapi = new Hono();

knowledgeWebapi.post('/documents/upload', async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (session === null) return c.json({ detail: 'Unauthorized' }, 401);

  const userId = session.user.id;
  const parentId = c.req.query('parentId') ?? null;
  if (parentId !== null) {
    const folder = await getFolder(db, parentId, userId);
    if (folder === null) return c.json({ detail: 'Parent folder not found' }, 400);
  }

  const body = (await c.req.parseBody({ all: true })) as Record<string, unknown>;
  const raw = body.files;
  const entries = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];

  const uploads: UploadedFile[] = [];
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue;
    const file = entry as { arrayBuffer(): Promise<ArrayBuffer>; name?: string; type?: string };
    const buffer = Buffer.from(await file.arrayBuffer());
    uploads.push({
      buffer,
      mimetype: file.type ?? '',
      originalname: file.name ?? 'upload',
      size: buffer.length,
    });
  }

  if (uploads.length === 0) return c.json({ detail: 'No files uploaded' }, 400);

  return c.json(await uploadDocuments(db, userId, uploads, { parentId }));
});

knowledgeWebapi.get('/documents/:documentId/file', async (c) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (session === null) return c.json({ detail: 'Unauthorized' }, 401);

  const file = await getDocumentFile(db, c.req.param('documentId'), session.user.id);
  if (file === null) return c.json({ detail: 'Document not found' }, 404);

  return new Response(new Uint8Array(file.buffer), {
    headers: {
      'Content-Type': file.contentType,
      'Content-Disposition': `inline; filename="${encodeURIComponent(file.filename)}"`,
    },
  });
});

// OCR text is not produced yet; the route exists so the client gets a clear 404.
knowledgeWebapi.get('/documents/:documentId/ocr', (c) =>
  c.json({ detail: 'OCR text is not available for this document' }, 404),
);
