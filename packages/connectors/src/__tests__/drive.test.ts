import { describe, expect, it } from 'vitest';
import { createDriveSource } from '../google/drive';
import {
  createMockFetch,
  expectToolErrorCode,
  findDescriptor,
  jsonResponse,
  stringBody,
  TEST_CONTEXT,
} from './helpers';

function createSource(fetchImpl: typeof fetch) {
  return createDriveSource({
    id: 'drive-connector',
    getAccessToken: async () => 'drive-token',
    fetch: fetchImpl,
  });
}

describe('Google Drive ToolSource', () => {
  it('lists descriptors with expected permissions', async () => {
    const source = createSource(createMockFetch(() => jsonResponse({})).fetch);
    const descriptors = await source.listTools(TEST_CONTEXT);
    const byName = new Map(descriptors.map((descriptor) => [descriptor.originalName, descriptor]));
    expect([...byName.keys()].sort()).toEqual(
      [
        'drive_create_folder',
        'drive_delete_file',
        'drive_export_file',
        'drive_get_file',
        'drive_list_files',
        'drive_search_files',
        'drive_upload_file',
      ].sort(),
    );
    expect(byName.get('drive_search_files')?.name).toBe('google-workspace____drive_search_files');
    expect(byName.get('drive_search_files')?.permission).toBe('auto');
    expect(byName.get('drive_list_files')?.permission).toBe('auto');
    expect(byName.get('drive_get_file')?.permission).toBe('auto');
    expect(byName.get('drive_export_file')?.permission).toBe('auto');
    expect(byName.get('drive_create_folder')?.permission).toBe('needs_approval');
    expect(byName.get('drive_upload_file')?.permission).toBe('needs_approval');
    expect(byName.get('drive_delete_file')?.permission).toBe('needs_approval');
    expect(byName.get('drive_delete_file')?.metadata).toEqual({ category: 'delete' });
  });

  it('searches files with query, fields and page size', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ files: [{ id: 'file-1', name: 'report.txt' }] }),
    );
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'drive_search_files');
    const result = await source.execute(
      descriptor,
      { q: "name contains 'report'", pageSize: 5, fields: 'files(id,name)' },
      TEST_CONTEXT,
    );
    const url = new URL(requests[0]!.url);
    expect(url.origin + url.pathname).toBe('https://www.googleapis.com/drive/v3/files');
    expect(url.searchParams.get('q')).toBe("name contains 'report'");
    expect(url.searchParams.get('pageSize')).toBe('5');
    expect(url.searchParams.get('fields')).toBe('files(id,name)');
    expect(requests[0]!.headers.authorization).toBe('Bearer drive-token');
    expect(JSON.parse(result as string)).toEqual({
      files: [{ id: 'file-1', name: 'report.txt' }],
    });

    await expectToolErrorCode(
      source.execute(descriptor, {}, TEST_CONTEXT),
      'validation',
    );
  });

  it('gets file metadata and lists files with defaults', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({ id: 'file-1' }));
    const source = createSource(fetch);

    const getFile = await findDescriptor(source, 'drive_get_file');
    await source.execute(getFile, { fileId: 'file-1' }, TEST_CONTEXT);
    const getUrl = new URL(requests[0]!.url);
    expect(getUrl.pathname).toBe('/drive/v3/files/file-1');
    expect(getUrl.searchParams.get('fields')).toBe('*');

    const listFiles = await findDescriptor(source, 'drive_list_files');
    await source.execute(listFiles, {}, TEST_CONTEXT);
    const listUrl = new URL(requests[1]!.url);
    expect(listUrl.pathname).toBe('/drive/v3/files');
    expect(listUrl.searchParams.get('fields')).toContain('files(id,name,mimeType');
  });

  it('exports text content and caps output at 200k characters', async () => {
    const small = createSource(
      createMockFetch(() => new Response('exported text', { status: 200 })).fetch,
    );
    const descriptor = await findDescriptor(small, 'drive_export_file');

    const smallResult = await small.execute(descriptor, { fileId: 'doc-1' }, TEST_CONTEXT);
    expect(smallResult).toBe('exported text');

    const { fetch, requests } = createMockFetch(
      () => new Response('x'.repeat(250_000), { status: 200 }),
    );
    const capped = createSource(fetch);
    const cappedDescriptor = await findDescriptor(capped, 'drive_export_file');
    const cappedResult = (await capped.execute(
      cappedDescriptor,
      { fileId: 'doc-2', mimeType: 'text/csv' },
      TEST_CONTEXT,
    )) as string;
    expect(cappedResult.length).toBeLessThanOrEqual(200_000);
    expect(cappedResult).toContain('[truncated');
    const url = new URL(requests[0]!.url);
    expect(url.pathname).toBe('/drive/v3/files/doc-2/export');
    expect(url.searchParams.get('mimeType')).toBe('text/csv');
  });

  it('creates folders, uploads multipart files and deletes files', async () => {
    const { fetch, requests } = createMockFetch((request) => {
      if (request.method === 'POST' && request.url.includes('/upload/drive/v3/files')) {
        return jsonResponse({ id: 'file-1', name: 'notes.txt' });
      }
      if (request.method === 'POST' && request.url.includes('/drive/v3/files')) {
        return jsonResponse({ id: 'folder-1', name: 'Reports' });
      }
      if (request.method === 'DELETE') return new Response(null, { status: 204 });
      return jsonResponse({});
    });
    const source = createSource(fetch);

    const createFolder = await findDescriptor(source, 'drive_create_folder');
    await source.execute(
      createFolder,
      { name: 'Reports', parentId: 'root-folder', description: 'Monthly reports' },
      TEST_CONTEXT,
    );
    const folderRequest = requests[0]!;
    expect(new URL(folderRequest.url).pathname).toBe('/drive/v3/files');
    expect(folderRequest.headers['content-type']).toBe('application/json');
    expect(JSON.parse(stringBody(folderRequest.body))).toEqual({
      name: 'Reports',
      mimeType: 'application/vnd.google-apps.folder',
      parents: ['root-folder'],
      description: 'Monthly reports',
    });

    const upload = await findDescriptor(source, 'drive_upload_file');
    await source.execute(
      upload,
      { name: 'notes.txt', mimeType: 'text/plain', content: 'hello upload', parentId: 'folder-1' },
      TEST_CONTEXT,
    );
    const uploadRequest = requests[1]!;
    const uploadUrl = new URL(uploadRequest.url);
    expect(uploadUrl.origin + uploadUrl.pathname).toBe(
      'https://www.googleapis.com/upload/drive/v3/files',
    );
    expect(uploadUrl.searchParams.get('uploadType')).toBe('multipart');
    expect(uploadRequest.headers['content-type']).toMatch(/^multipart\/related; boundary=mera-/);
    const multipart = stringBody(uploadRequest.body);
    expect(multipart).toContain('Content-Type: application/json; charset=UTF-8');
    expect(multipart).toContain('{"name":"notes.txt","parents":["folder-1"]}');
    expect(multipart).toContain('Content-Type: text/plain');
    expect(multipart).toContain('\r\n\r\nhello upload\r\n');

    await source.execute(
      upload,
      { name: 'bin.txt', mimeType: 'text/plain', content: 'aGVsbG8=', encoding: 'base64' },
      TEST_CONTEXT,
    );
    expect(stringBody(requests[2]!.body)).toContain('\r\n\r\nhello\r\n');

    await expectToolErrorCode(
      source.execute(
        upload,
        { name: 'bad.txt', mimeType: 'text/plain', content: '!!!', encoding: 'base64' },
        TEST_CONTEXT,
      ),
      'validation',
    );

    const remove = await findDescriptor(source, 'drive_delete_file');
    const deleteResult = await source.execute(remove, { fileId: 'file-1' }, TEST_CONTEXT);
    const deleteRequest = requests[3]!;
    expect(deleteRequest.method).toBe('DELETE');
    expect(new URL(deleteRequest.url).pathname).toBe('/drive/v3/files/file-1');
    expect(JSON.parse(deleteResult as string)).toEqual({ deleted: true, fileId: 'file-1' });
  });
});
