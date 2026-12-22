import {
  optionalInteger,
  optionalNonEmptyString,
  optionalString,
  optionalStringList,
  requireString,
  validationError,
} from '../args';
import { connectorRequest, JSON_HEADERS, readJson } from '../http';
import { createConnectorSource } from '../source';
import type { ConnectorToolDefinition } from '../source';
import type { ToolSource } from '@mera/tools';

const GMAIL_BASE = 'https://gmail.googleapis.com';
const SERVICE_NAME = 'Gmail';

const SOURCE_ID = 'google-workspace';

export interface GmailSourceOptions {
  /** Connector row id exposed as ToolSource.id. */
  id: string;
  /** Wire-name source id; defaults to `google-workspace`. */
  sourceId?: string;
  getAccessToken: () => Promise<string>;
  fetch?: typeof fetch;
}

const RECIPIENT_SCHEMA = {
  description:
    'One or more email addresses: either a single string (comma-separated addresses allowed) or an array of address strings.',
  oneOf: [
    { type: 'string' },
    { type: 'array', items: { type: 'string' }, minItems: 1 },
  ],
};

function parseRecipients(
  args: Record<string, unknown>,
  key: string,
  required: boolean,
): string[] {
  const value = args[key];
  if (value === undefined || value === null) {
    if (required) throw validationError(`"${key}" is required and must contain an email address.`);
    return [];
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      if (required) throw validationError(`"${key}" is required and must contain an email address.`);
      return [];
    }
    return [trimmed];
  }
  if (Array.isArray(value)) {
    const recipients: string[] = [];
    for (const item of value) {
      if (typeof item !== 'string' || item.trim() === '') {
        throw validationError(`"${key}" must be a string or an array of non-empty strings.`);
      }
      recipients.push(item.trim());
    }
    if (required && recipients.length === 0) {
      throw validationError(`"${key}" is required and must contain an email address.`);
    }
    return recipients;
  }
  throw validationError(`"${key}" must be a string or an array of strings.`);
}

function encodeSubject(subject: string): string {
  // Plain ASCII subjects pass through; non-ASCII uses an RFC 2047 encoded word.
  if (/^[\x20-\x7E]*$/.test(subject)) return subject;
  return `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

function buildRawMessage(input: {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
}): string {
  const headers: string[] = [`To: ${input.to.join(', ')}`];
  if (input.cc.length > 0) headers.push(`Cc: ${input.cc.join(', ')}`);
  if (input.bcc.length > 0) headers.push(`Bcc: ${input.bcc.join(', ')}`);
  headers.push(`Subject: ${encodeSubject(input.subject)}`);
  headers.push('MIME-Version: 1.0');
  headers.push('Content-Type: text/plain; charset="UTF-8"');
  headers.push('Content-Transfer-Encoding: base64');

  const encodedBody = Buffer.from(input.body, 'utf8').toString('base64');
  const raw = `${headers.join('\r\n')}\r\n\r\n${encodedBody}`;
  return Buffer.from(raw, 'utf8').toString('base64url');
}

function parseComposeArgs(args: Record<string, unknown>): string {
  const to = parseRecipients(args, 'to', true);
  const cc = parseRecipients(args, 'cc', false);
  const bcc = parseRecipients(args, 'bcc', false);
  const subject = args.subject;
  if (typeof subject !== 'string') {
    throw validationError('"subject" is required and must be a string.');
  }
  const body = requireString(args, 'body');
  return buildRawMessage({ to, cc, bcc, subject, body });
}

const COMPOSE_PROPERTIES = {
  to: RECIPIENT_SCHEMA,
  cc: RECIPIENT_SCHEMA,
  bcc: RECIPIENT_SCHEMA,
  subject: { type: 'string', description: 'Email subject line.' },
  body: { type: 'string', description: 'Plain-text email body.' },
};

function defaultTools(): ConnectorToolDefinition[] {
  return [
    {
      name: 'gmail_list_messages',
      displayName: 'List Gmail messages',
      description:
        'Search or list messages in the connected Gmail mailbox. Supports Gmail search syntax in "q" and optional label filters.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          q: {
            type: 'string',
            description: 'Gmail search query, e.g. "from:alice@example.com is:unread".',
          },
          labelIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional label ids that messages must have, e.g. ["INBOX", "UNREAD"].',
          },
          maxResults: {
            type: 'integer',
            minimum: 1,
            maximum: 500,
            description: 'Maximum number of messages to return.',
          },
          pageToken: { type: 'string', description: 'Token for the next page of results.' },
        },
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const query = new URLSearchParams();
        const q = optionalNonEmptyString(args, 'q');
        if (q !== undefined) query.set('q', q);
        const labelIds = optionalStringList(args, 'labelIds');
        if (labelIds !== undefined) {
          for (const labelId of labelIds) query.append('labelIds', labelId);
        }
        const maxResults = optionalInteger(args, 'maxResults', { min: 1, max: 500 });
        if (maxResults !== undefined) query.set('maxResults', String(maxResults));
        const pageToken = optionalNonEmptyString(args, 'pageToken');
        if (pageToken !== undefined) query.set('pageToken', pageToken);

        const qs = query.toString();
        const url = `${GMAIL_BASE}/gmail/v1/users/me/messages${qs === '' ? '' : `?${qs}`}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'gmail_get_message',
      displayName: 'Get Gmail message',
      description:
        'Fetch a Gmail message by id. Use format "metadata" for headers only or "full" for headers and decoded body parts.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Gmail message id.' },
          format: {
            type: 'string',
            enum: ['metadata', 'full', 'minimal'],
            description: 'Response detail level. Defaults to "full".',
          },
          metadataHeaders: {
            type: 'array',
            items: { type: 'string' },
            description: 'Headers to include when format is "metadata".',
          },
        },
        required: ['id'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const id = requireString(args, 'id');
        const format = optionalString(args, 'format') ?? 'full';
        if (format !== 'metadata' && format !== 'full' && format !== 'minimal') {
          throw validationError('"format" must be one of "metadata", "full" or "minimal".');
        }
        const metadataHeaders = optionalStringList(args, 'metadataHeaders');
        const query = new URLSearchParams({ format });
        if (metadataHeaders !== undefined) {
          for (const header of metadataHeaders) query.append('metadataHeaders', header);
        }
        const url = `${GMAIL_BASE}/gmail/v1/users/me/messages/${encodeURIComponent(id)}?${query.toString()}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'gmail_list_labels',
      displayName: 'List Gmail labels',
      description: 'List the labels in the connected Gmail mailbox.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      handler: async (_args, runtime) => {
        const response = await connectorRequest(
          runtime.fetchImpl,
          `${GMAIL_BASE}/gmail/v1/users/me/labels`,
          runtime.accessToken,
          SERVICE_NAME,
          { signal: runtime.signal },
        );
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'gmail_send_message',
      displayName: 'Send Gmail message',
      description:
        'Send a plain-text email through the connected Gmail account. Requires explicit approval before sending.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: COMPOSE_PROPERTIES,
        required: ['to', 'subject', 'body'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const raw = parseComposeArgs(args);
        const response = await connectorRequest(
          runtime.fetchImpl,
          `${GMAIL_BASE}/gmail/v1/users/me/messages/send`,
          runtime.accessToken,
          SERVICE_NAME,
          {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({ raw }),
            signal: runtime.signal,
          },
        );
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'gmail_create_draft',
      displayName: 'Create Gmail draft',
      description:
        'Create a plain-text draft email in the connected Gmail account. Requires explicit approval.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: COMPOSE_PROPERTIES,
        required: ['to', 'subject', 'body'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const raw = parseComposeArgs(args);
        const response = await connectorRequest(
          runtime.fetchImpl,
          `${GMAIL_BASE}/gmail/v1/users/me/drafts`,
          runtime.accessToken,
          SERVICE_NAME,
          {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({ message: { raw } }),
            signal: runtime.signal,
          },
        );
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
  ];
}

/** Creates a Gmail ToolSource for a connected account. */
export function createGmailSource(options: GmailSourceOptions): ToolSource {
  return createConnectorSource({
    id: options.id,
    sourceId: options.sourceId ?? SOURCE_ID,
    tools: defaultTools(),
    getAccessToken: options.getAccessToken,
    fetch: options.fetch,
  });
}
