import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  countFilesByHash: vi.fn(),
  createDocument: vi.fn(),
  createFile: vi.fn(),
  createFolder: vi.fn(),
  deleteChunks: vi.fn(),
  deleteFileRows: vi.fn(),
  deleteGlobalFile: vi.fn(),
  deleteMany: vi.fn(),
  findAssets: vi.fn(),
  findDocument: vi.fn(),
  findFolder: vi.fn(),
  findGlobalFile: vi.fn(),
  getSubtreeIds: vi.fn(),
  listChildren: vi.fn(),
  listChunkIds: vi.fn(),
  listDocuments: vi.fn(),
  removeDocument: vi.fn(),
  renameFolder: vi.fn(),
  updateDocument: vi.fn(),
  upsertGlobalFile: vi.fn(),
}));

vi.mock('../trigger', () => ({ triggerChunking: vi.fn() }));

const storage = { put: vi.fn(), exists: vi.fn(), delete: vi.fn(), get: vi.fn() };
vi.mock('../../../common/storage', () => ({
  getStorage: () => storage,
  objectKey: () => 'objects/key',
}));

import * as repo from '@mera/db';
import { triggerChunking } from '../trigger';
import {
  createFolder,
  deleteFolder,
  getDocumentFile,
  updateDocument,
  uploadDocuments,
} from '../index';

const db = {} as never;

const FOLDER = { id: 'folder-1', userId: 'user-1', parentId: null, name: 'Reports' };
const DOC = { id: 'doc-1', filename: 'notes.txt', embeddingStatus: 'pending' };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repo.listChildren).mockResolvedValue({ folders: [], documents: [] } as never);
  vi.mocked(repo.findAssets).mockResolvedValue([]);
  vi.mocked(repo.listChunkIds).mockResolvedValue([]);
  vi.mocked(repo.countFilesByHash).mockResolvedValue(0);
  vi.mocked(triggerChunking).mockResolvedValue('task-1');
});

describe('createFolder', () => {
  it('rejects a blank name', async () => {
    await expect(createFolder(db, 'user-1', '   ')).rejects.toThrow('Folder name cannot be empty');
  });

  it('rejects a duplicate sibling name, case-insensitively', async () => {
    vi.mocked(repo.listChildren).mockResolvedValue({
      folders: [{ id: 'f2', name: 'reports' }],
      documents: [],
    } as never);

    await expect(createFolder(db, 'user-1', 'REPORTS')).rejects.toThrow(
      'A folder with this name already exists',
    );
  });

  it('rejects a parent folder that is not owned', async () => {
    vi.mocked(repo.findFolder).mockResolvedValue(null);

    await expect(createFolder(db, 'user-1', 'Nested', 'folder-9')).rejects.toThrow(
      'Parent folder not found',
    );
  });

  it('inserts a trimmed name', async () => {
    vi.mocked(repo.createFolder).mockResolvedValue(FOLDER as never);

    const created = await createFolder(db, 'user-1', '  Reports  ');

    expect(created.id).toBe('folder-1');
    expect(repo.createFolder).toHaveBeenCalledWith(db, 'user-1', 'Reports', null);
  });
});

describe('updateDocument', () => {
  it('keeps only the allowed fields', async () => {
    vi.mocked(repo.findDocument).mockResolvedValue(DOC as never);
    vi.mocked(repo.updateDocument).mockResolvedValue({ ...DOC, filename: 'renamed.txt' } as never);

    await updateDocument(db, 'doc-1', 'user-1', {
      filename: 'renamed.txt',
      description: 'notes',
    });

    expect(repo.updateDocument).toHaveBeenCalledWith(db, 'doc-1', 'user-1', {
      filename: 'renamed.txt',
      description: 'notes',
    });
  });

  it('returns the owned document unchanged when nothing allowed was sent', async () => {
    vi.mocked(repo.findDocument).mockResolvedValue(DOC as never);

    const result = await updateDocument(db, 'doc-1', 'user-1', {});

    expect(result).toBe(DOC);
    expect(repo.updateDocument).not.toHaveBeenCalled();
  });
});

describe('deleteFolder', () => {
  it('removes the whole subtree', async () => {
    vi.mocked(repo.findFolder).mockResolvedValue(FOLDER as never);
    vi.mocked(repo.getSubtreeIds).mockResolvedValue(['folder-1', 'doc-1']);

    const deleted = await deleteFolder(db, 'folder-1', 'user-1');

    expect(deleted).toBe(true);
    expect(repo.deleteMany).toHaveBeenCalledWith(db, ['folder-1', 'doc-1'], 'user-1');
  });

  it('returns false when the folder is not owned', async () => {
    vi.mocked(repo.findFolder).mockResolvedValue(null);

    expect(await deleteFolder(db, 'folder-1', 'user-1')).toBe(false);
    expect(repo.deleteMany).not.toHaveBeenCalled();
  });
});

describe('uploadDocuments', () => {
  it('stores the file, records the document and queues the pipeline', async () => {
    vi.mocked(repo.findGlobalFile).mockResolvedValue(null);
    storage.exists.mockResolvedValue(false);
    storage.put.mockResolvedValue(undefined);
    vi.mocked(repo.upsertGlobalFile).mockResolvedValue(undefined);
    vi.mocked(repo.createFile).mockResolvedValue('file-1');
    vi.mocked(repo.createDocument).mockResolvedValue(DOC as never);

    const created = await uploadDocuments(
      db,
      'user-1',
      [{ buffer: Buffer.from('hello'), mimetype: 'text/plain', originalname: 'notes.txt', size: 5 }],
      { parentId: null },
    );

    expect(created).toHaveLength(1);
    expect(storage.put).toHaveBeenCalledWith('objects/key', expect.any(Buffer), 'text/plain');
    expect(repo.createFile).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ userId: 'user-1', name: 'notes.txt', fileHash: expect.any(String) }),
    );
    expect(triggerChunking).toHaveBeenCalledWith(db, {
      documentId: 'doc-1',
      fileId: 'file-1',
      userId: 'user-1',
    });
  });
});

describe('getDocumentFile', () => {
  it('returns null when the document has no stored object', async () => {
    vi.mocked(repo.findAssets).mockResolvedValue([]);

    expect(await getDocumentFile(db, 'doc-1', 'user-1')).toBeNull();
  });

  it('reads the object from storage', async () => {
    vi.mocked(repo.findAssets).mockResolvedValue([
      { fileHash: null, fileId: 'file-1', fileType: 'application/pdf', filename: 'a.pdf', source: 'objects/a' },
    ]);
    storage.get.mockResolvedValue(Buffer.from('pdf-bytes'));

    const file = await getDocumentFile(db, 'doc-1', 'user-1');

    expect(file).toEqual({
      buffer: Buffer.from('pdf-bytes'),
      contentType: 'application/pdf',
      filename: 'a.pdf',
    });
  });
});
