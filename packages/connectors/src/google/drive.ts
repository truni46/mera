import { randomUUID } from 'node:crypto';
import {
  optionalInteger,
  optionalNonEmptyString,
  optionalString,
  requireString,
  validationError,
} from '../args';
import { ToolSourceError } from '@mera/tools';
import { connectorRequest, JSON_HEADERS, readJson, readJsonOrEmpty } from '../http';
import { createConnectorSource } from '../source';
import type { ConnectorToolDefinition, ConnectorToolRuntime } from '../source';
import type { ToolSource } from '@mera/tools';

const DRIVE_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const SERVICE_NAME = 'Google Drive';
const MAX_EXPORT_CHARS = 200_000;
const DEFAULT_LIST_FIELDS =
  'files(id,name,mimeType,parents,webViewLink,modifiedTime,size),nextPageToken';
const DEFAULT_UPLOAD_FIELDS = 'id,name,mimeType,parents,size,webViewLink';

const SOURCE_ID = 'google-workspace';

export interface DriveSourceOptions {
  /** Connector row id exposed as ToolSource.id. */
  id: string;
  /** Wire-name source id; defaults to `google-workspace`. */
  sourceId?: string;
  getAccessToken: () => Promise<string>;
  fetch?: typeof fetch;
}

const FILE_ID_SCHEMA = {
  type: 'string',
  description: 'Google Drive file or folder id.',
};

function capExportText(text: string): string {
  if (text.length <= MAX_EXPORT_CHARS) return text;
  const suffix = `\n[truncated: export exceeded ${MAX_EXPORT_CHARS} characters]`;
  return `${text.slice(0, MAX_EXPORT_CHARS - suffix.length)}${suffix}`;
}

function buildFilesQuery(args: Record<string, unknown>, requireQ: boolean): URLSearchParams {
  const query = new URLSearchParams();
  const q = requireQ ? requireString(args, 'q') : optionalNonEmptyString(args, 'q');
  if (q !== undefined) query.set('q', q);
  const fields = optionalNonEmptyString(args, 'fields') ?? DEFAULT_LIST_FIELDS;
  query.set('fields', fields);
  const pageSize = optionalInteger(args, 'pageSize', { min: 1, max: 1000 });
  if (pageSize !== undefined) query.set('pageSize', String(pageSize));
  const pageToken = optionalNonEmptyString(args, 'pageToken');
  if (pageToken !== undefined) query.set('pageToken', pageToken);
  return query;
}

async function listFiles(
  args: Record<string, unknown>,
  runtime: ConnectorToolRuntime,
  requireQ: boolean,
): Promise<string> {
  const query = buildFilesQuery(args, requireQ);
  const url = `${DRIVE_BASE}/files?${query.toString()}`;
  const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
    signal: runtime.signal,
  });
  return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
}

function defaultTools(): ConnectorToolDefinition[] {
  return [
    {
      name: 'drive_search_files',
      displayName: 'Search Drive files',
      description:
        'Search Google Drive files and folders using a Drive query string (e.g. "name contains \'report\' and trashed = false"). Returns matching file metadata.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          q: {
            type: 'string',
            description:
              'Google Drive query string, for example "name contains \'invoice\' and mimeType != \'application/vnd.google-apps.folder\'".',
          },
          fields: {
            type: 'string',
            description: 'Optional Drive fields selector for the response.',
          },
          pageSize: {
            type: 'integer',
            minimum: 1,
            maximum: 1000,
            description: 'Maximum number of files to return. Defaults to the Drive API default.',
          },
          pageToken: { type: 'string', description: 'Token for the next page of results.' },
        },
        required: ['q'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => listFiles(args, runtime, true),
    },
    {
      name: 'drive_list_files',
      displayName: 'List Drive files',
      description: 'List files and folders in Google Drive, optionally filtered by a Drive query string.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          q: {
            type: 'string',
            description: 'Optional Google Drive query string to filter the listing.',
          },
          fields: {
            type: 'string',
            description: 'Optional Drive fields selector for the response.',
          },
          pageSize: {
            type: 'integer',
            minimum: 1,
            maximum: 1000,
            description: 'Maximum number of files to return.',
          },
          pageToken: { type: 'string', description: 'Token for the next page of results.' },
        },
        additionalProperties: false,
      },
      handler: async (args, runtime) => listFiles(args, runtime, false),
    },
    {
      name: 'drive_get_file',
      displayName: 'Get Drive file metadata',
      description: 'Fetch metadata for a Google Drive file by id (name, mimeType, parents, links and more).',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          fileId: FILE_ID_SCHEMA,
          fields: {
            type: 'string',
            description: 'Optional Drive fields selector for the response. Defaults to "*".',
          },
        },
        required: ['fileId'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const fileId = requireString(args, 'fileId');
        const fields = optionalNonEmptyString(args, 'fields') ?? '*';
        const query = new URLSearchParams({ fields });
        const url = `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}?${query.toString()}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'drive_export_file',
      displayName: 'Export Drive file as text',
      description:
        'Export a Google Docs or Sheets file as plain text or CSV. The returned text is capped at 200,000 characters.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          fileId: FILE_ID_SCHEMA,
          mimeType: {
            type: 'string',
            enum: ['text/plain', 'text/csv'],
            description: 'Export format. Defaults to "text/plain".',
          },
        },
        required: ['fileId'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const fileId = requireString(args, 'fileId');
        const mimeType = optionalString(args, 'mimeType') ?? 'text/plain';
        if (mimeType !== 'text/plain' && mimeType !== 'text/csv') {
          throw validationError('"mimeType" must be "text/plain" or "text/csv".');
        }
        const query = new URLSearchParams({ mimeType });
        const url = `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}/export?${query.toString()}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        let text: string;
        try {
          text = await response.text();
        } catch {
          throw new ToolSourceError('connection', 'Could not read the exported Drive file.');
        }
        return capExportText(text);
      },
    },
    {
      name: 'drive_create_folder',
      displayName: 'Create Drive folder',
      description: 'Create a new folder in Google Drive, optionally inside a parent folder. Requires approval.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Folder name.' },
          parentId: { type: 'string', description: 'Optional parent folder id.' },
          description: { type: 'string', description: 'Optional folder description.' },
        },
        required: ['name'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const name = requireString(args, 'name');
        const parentId = optionalNonEmptyString(args, 'parentId');
        const description = optionalString(args, 'description');
        const payload: Record<string, unknown> = {
          name,
          mimeType: 'application/vnd.google-apps.folder',
        };
        if (parentId !== undefined) payload.parents = [parentId];
        if (description !== undefined) payload.description = description;

        const query = new URLSearchParams({ fields: 'id,name,mimeType,parents,webViewLink' });
        const url = `${DRIVE_BASE}/files?${query.toString()}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify(payload),
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'drive_upload_file',
      displayName: 'Upload Drive file',
      description:
        'Upload a new file to Google Drive using multipart upload. Content may be plain text or base64-encoded bytes; option name/mimeType/parentId are applied. Requires approval.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'File name including extension.' },
          mimeType: { type: 'string', description: 'MIME type of the file, e.g. "text/plain" or "application/pdf".' },
          content: { type: 'string', description: 'File content as text, or base64 when encoding is "base64".' },
          encoding: {
            type: 'string',
            enum: ['text', 'base64'],
            description: 'How to interpret content. Defaults to "text".',
          },
          parentId: { type: 'string', description: 'Optional parent folder id.' },
        },
        required: ['name', 'mimeType', 'content'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const name = requireString(args, 'name');
        const mimeType = requireString(args, 'mimeType');
        if (/[\r\n]/.test(mimeType) || !mimeType.includes('/')) {
          throw validationError('"mimeType" must be a valid MIME type such as "text/plain".');
        }
        if (typeof args.content !== 'string') {
          throw validationError('"content" is required and must be a string.');
        }
        const encoding = optionalString(args, 'encoding') ?? 'text';
        if (encoding !== 'text' && encoding !== 'base64') {
          throw validationError('"encoding" must be "text" or "base64".');
        }
        const parentId = optionalNonEmptyString(args, 'parentId');

        let contentBytes: Buffer;
        if (encoding === 'base64') {
          const cleaned = args.content.replace(/\s+/g, '');
          const validBase64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
            cleaned,
          );
          if (!validBase64) throw validationError('"content" is not valid base64 data.');
          contentBytes = Buffer.from(cleaned, 'base64');
        } else {
          contentBytes = Buffer.from(args.content, 'utf8');
        }

        const metadata: Record<string, unknown> = { name };
        if (parentId !== undefined) metadata.parents = [parentId];

        const boundary = `mera-${randomUUID()}`;
        const prefix = Buffer.from(
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
          'utf8',
        );
        const suffix = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
        const body = new Uint8Array(Buffer.concat([prefix, contentBytes, suffix]));

        const query = new URLSearchParams({
          uploadType: 'multipart',
          fields: DEFAULT_UPLOAD_FIELDS,
        });
        const url = `${DRIVE_UPLOAD_BASE}/files?${query.toString()}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          method: 'POST',
          headers: { 'content-type': `multipart/related; boundary=${boundary}` },
          body,
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'drive_delete_file',
      displayName: 'Delete Drive file',
      description:
        'Permanently delete a Google Drive file or folder by id. This is destructive and requires explicit approval.',
      category: 'delete',
      parameters: {
        type: 'object',
        properties: {
          fileId: FILE_ID_SCHEMA,
        },
        required: ['fileId'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const fileId = requireString(args, 'fileId');
        const url = `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          method: 'DELETE',
          signal: runtime.signal,
        });
        await readJsonOrEmpty<unknown>(response, SERVICE_NAME);
        return JSON.stringify({ deleted: true, fileId });
      },
    },
  ];
}

/** Creates a Google Drive ToolSource for a connected account. */
export function createDriveSource(options: DriveSourceOptions): ToolSource {
  return createConnectorSource({
    id: options.id,
    sourceId: options.sourceId ?? SOURCE_ID,
    tools: defaultTools(),
    getAccessToken: options.getAccessToken,
    fetch: options.fetch,
  });
}
