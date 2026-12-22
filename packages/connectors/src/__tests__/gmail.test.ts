import { describe, expect, it } from 'vitest';
import { createGmailSource } from '../google/gmail';
import {
  createMockFetch,
  expectToolErrorCode,
  findDescriptor,
  jsonResponse,
  stringBody,
  TEST_CONTEXT,
} from './helpers';

function createSource(fetchImpl: typeof fetch) {
  return createGmailSource({
    id: 'gmail-connector',
    getAccessToken: async () => 'gmail-token',
    fetch: fetchImpl,
  });
}

describe('Gmail ToolSource', () => {
  it('lists descriptors with expected permissions', async () => {
    const source = createSource(createMockFetch(() => jsonResponse({})).fetch);
    const descriptors = await source.listTools(TEST_CONTEXT);
    const byName = new Map(descriptors.map((descriptor) => [descriptor.originalName, descriptor]));
    expect([...byName.keys()].sort()).toEqual(
      [
        'gmail_create_draft',
        'gmail_get_message',
        'gmail_list_labels',
        'gmail_list_messages',
        'gmail_send_message',
      ].sort(),
    );
    expect(byName.get('gmail_list_messages')?.name).toBe(
      'google-workspace____gmail_list_messages',
    );
    expect(byName.get('gmail_get_message')?.permission).toBe('auto');
    expect(byName.get('gmail_list_labels')?.permission).toBe('auto');
    expect(byName.get('gmail_send_message')?.permission).toBe('needs_approval');
    expect(byName.get('gmail_create_draft')?.permission).toBe('needs_approval');
  });

  it('searches messages and fetches a message with query params', async () => {
    const { fetch, requests } = createMockFetch((request) => {
      if (request.url.includes('/messages?')) return jsonResponse({ messages: [{ id: 'm-1' }] });
      if (request.url.includes('/messages/m-1')) return jsonResponse({ id: 'm-1', payload: {} });
      return jsonResponse({ labels: [{ id: 'INBOX' }] });
    });
    const source = createSource(fetch);

    const list = await findDescriptor(source, 'gmail_list_messages');
    const listResult = await source.execute(
      list,
      { q: 'is:unread', labelIds: ['INBOX', 'UNREAD'], maxResults: 5, pageToken: 'next' },
      TEST_CONTEXT,
    );
    const listUrl = new URL(requests[0]!.url);
    expect(listUrl.origin + listUrl.pathname).toBe(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages',
    );
    expect(listUrl.searchParams.get('q')).toBe('is:unread');
    expect(listUrl.searchParams.getAll('labelIds')).toEqual(['INBOX', 'UNREAD']);
    expect(listUrl.searchParams.get('maxResults')).toBe('5');
    expect(listUrl.searchParams.get('pageToken')).toBe('next');
    expect(requests[0]!.headers.authorization).toBe('Bearer gmail-token');
    expect(JSON.parse(listResult as string)).toEqual({ messages: [{ id: 'm-1' }] });

    const getMessage = await findDescriptor(source, 'gmail_get_message');
    await source.execute(
      getMessage,
      { id: 'm-1', format: 'metadata', metadataHeaders: ['Subject', 'From'] },
      TEST_CONTEXT,
    );
    const getUrl = new URL(requests[1]!.url);
    expect(getUrl.pathname).toBe('/gmail/v1/users/me/messages/m-1');
    expect(getUrl.searchParams.get('format')).toBe('metadata');
    expect(getUrl.searchParams.getAll('metadataHeaders')).toEqual(['Subject', 'From']);

    const labels = await findDescriptor(source, 'gmail_list_labels');
    await source.execute(labels, {}, TEST_CONTEXT);
    expect(requests[2]!.url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/labels');
  });

  it('validates get_message format', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({}));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'gmail_get_message');
    await expectToolErrorCode(
      source.execute(descriptor, { id: 'm-1', format: 'raw' }, TEST_CONTEXT),
      'validation',
    );
    expect(requests).toHaveLength(0);
  });

  it('sends messages as base64url RFC2822 payloads', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ id: 'sent-1', threadId: 'thread-1', labelIds: ['SENT'] }),
    );
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'gmail_send_message');
    expect(descriptor.permission).toBe('needs_approval');
    const result = await source.execute(
      descriptor,
      {
        to: ['alice@example.com', 'bob@example.com'],
        cc: 'carol@example.com',
        subject: 'Hello',
        body: 'Hi there',
      },
      TEST_CONTEXT,
    );

    const request = requests[0]!;
    expect(request.url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    expect(request.method).toBe('POST');
    expect(request.headers.authorization).toBe('Bearer gmail-token');
    expect(request.headers['content-type']).toBe('application/json');
    const raw = (JSON.parse(stringBody(request.body)) as { raw: string }).raw;
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);

    const mime = Buffer.from(raw, 'base64url').toString('utf8');
    const [headersPart, bodyPart] = mime.split('\r\n\r\n');
    expect(headersPart).toContain('To: alice@example.com, bob@example.com');
    expect(headersPart).toContain('Cc: carol@example.com');
    expect(headersPart).toContain('Subject: Hello');
    expect(headersPart).toContain('MIME-Version: 1.0');
    expect(headersPart).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(Buffer.from(bodyPart ?? '', 'base64').toString('utf8')).toBe('Hi there');
    expect(JSON.parse(result as string)).toEqual({
      id: 'sent-1',
      threadId: 'thread-1',
      labelIds: ['SENT'],
    });
  });

  it('creates drafts with the wrapped message raw payload', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({ id: 'draft-1' }, 200));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'gmail_create_draft');
    const result = await source.execute(
      descriptor,
      { to: 'alice@example.com', subject: 'Draft', body: 'Draft body' },
      TEST_CONTEXT,
    );
    const request = requests[0]!;
    expect(request.url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/drafts');
    expect(request.method).toBe('POST');
    const payload = JSON.parse(stringBody(request.body)) as { message: { raw: string } };
    const mime = Buffer.from(payload.message.raw, 'base64url').toString('utf8');
    expect(mime).toContain('To: alice@example.com');
    expect(mime).toContain('Subject: Draft');
    expect(JSON.parse(result as string)).toEqual({ id: 'draft-1' });
  });

  it('rejects missing recipients, subject or body before fetching', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({}));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'gmail_send_message');
    await expectToolErrorCode(
      source.execute(descriptor, { to: '', subject: 'Hi', body: 'x' }, TEST_CONTEXT),
      'validation',
    );
    await expectToolErrorCode(
      source.execute(descriptor, { subject: 'Hi', body: 'x' }, TEST_CONTEXT),
      'validation',
    );
    await expectToolErrorCode(
      source.execute(descriptor, { to: 'alice@example.com', body: 'x' }, TEST_CONTEXT),
      'validation',
    );
    await expectToolErrorCode(
      source.execute(descriptor, { to: 'alice@example.com', subject: 'Hi' }, TEST_CONTEXT),
      'validation',
    );
    expect(requests).toHaveLength(0);
  });
});
