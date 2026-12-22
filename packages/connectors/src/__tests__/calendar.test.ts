import { describe, expect, it, vi } from 'vitest';
import { createGoogleCalendarSource } from '../google/calendar';
import {
  createMockFetch,
  expectToolErrorCode,
  findDescriptor,
  jsonResponse,
  stringBody,
  TEST_CONTEXT,
} from './helpers';

function createSource(
  fetchImpl: typeof fetch,
  getAccessToken: () => Promise<string> = async () => 'google-token',
) {
  return createGoogleCalendarSource({ id: 'connector-1', getAccessToken, fetch: fetchImpl });
}

describe('Google Calendar ToolSource', () => {
  it('lists descriptors with wire names, categories and permissions', async () => {
    const source = createSource(createMockFetch(() => jsonResponse({})).fetch);
    const descriptors = await source.listTools(TEST_CONTEXT);
    expect(source.kind).toBe('connector');
    expect(source.id).toBe('connector-1');

    const byName = new Map(descriptors.map((descriptor) => [descriptor.originalName, descriptor]));
    expect([...byName.keys()].sort()).toEqual(
      [
        'calendar_create_event',
        'calendar_delete_event',
        'calendar_find_free_time',
        'calendar_get_event',
        'calendar_list_calendars',
        'calendar_list_events',
        'calendar_update_event',
      ].sort(),
    );

    for (const descriptor of descriptors) {
      expect(descriptor.source).toBe('connector');
      expect(descriptor.sourceId).toBe('google-workspace');
      expect(descriptor.name).toBe(`google-workspace____${descriptor.originalName}`);
      expect(descriptor.displayName).toBeTruthy();
      expect(descriptor.parameters.type).toBe('object');
    }

    expect(byName.get('calendar_list_calendars')?.permission).toBe('auto');
    expect(byName.get('calendar_list_events')?.metadata).toEqual({ category: 'read' });
    expect(byName.get('calendar_find_free_time')?.permission).toBe('auto');
    expect(byName.get('calendar_create_event')?.permission).toBe('needs_approval');
    expect(byName.get('calendar_create_event')?.metadata).toEqual({ category: 'write' });
    expect(byName.get('calendar_update_event')?.permission).toBe('needs_approval');
    expect(byName.get('calendar_delete_event')?.permission).toBe('needs_approval');
    expect(byName.get('calendar_delete_event')?.metadata).toEqual({ category: 'delete' });
  });

  it('supports a custom sourceId for wire names', async () => {
    const source = createGoogleCalendarSource({
      id: 'connector-2',
      sourceId: 'calendar-alt',
      getAccessToken: async () => 'token',
      fetch: createMockFetch(() => jsonResponse({})).fetch,
    });
    const descriptor = await findDescriptor(source, 'calendar_list_calendars');
    expect(descriptor.name).toBe('calendar-alt____calendar_list_calendars');
    expect(descriptor.sourceId).toBe('calendar-alt');
  });

  it('lists calendars with bearer auth', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ kind: 'calendar#calendarList', items: [{ id: 'primary' }] }),
    );
    const getAccessToken = vi.fn(async () => 'fresh-token');
    const source = createSource(fetch, getAccessToken);
    const descriptor = await findDescriptor(source, 'calendar_list_calendars');
    const result = await source.execute(descriptor, {}, TEST_CONTEXT);

    expect(getAccessToken).toHaveBeenCalledTimes(1);
    expect(requests[0]!.url).toBe('https://www.googleapis.com/calendar/v3/users/me/calendarList');
    expect(requests[0]!.method).toBe('GET');
    expect(requests[0]!.headers.authorization).toBe('Bearer fresh-token');
    expect(JSON.parse(result as string)).toEqual({
      kind: 'calendar#calendarList',
      items: [{ id: 'primary' }],
    });
  });

  it('lists events with timezone-aware query params and default primary calendar', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ kind: 'calendar#events', items: [{ id: 'evt-1' }] }),
    );
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'calendar_list_events');
    const result = await source.execute(
      descriptor,
      {
        timeMin: '2026-01-10T00:00:00Z',
        timeMax: '2026-01-17T00:00:00Z',
        timeZone: 'America/New_York',
        singleEvents: true,
        maxResults: 10,
        q: 'standup',
        orderBy: 'startTime',
      },
      TEST_CONTEXT,
    );

    const url = new URL(requests[0]!.url);
    expect(url.origin + url.pathname).toBe(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    );
    expect(url.searchParams.get('timeMin')).toBe('2026-01-10T00:00:00Z');
    expect(url.searchParams.get('timeMax')).toBe('2026-01-17T00:00:00Z');
    expect(url.searchParams.get('timeZone')).toBe('America/New_York');
    expect(url.searchParams.get('singleEvents')).toBe('true');
    expect(url.searchParams.get('maxResults')).toBe('10');
    expect(url.searchParams.get('q')).toBe('standup');
    expect(url.searchParams.get('orderBy')).toBe('startTime');
    expect(JSON.parse(result as string)).toEqual({
      kind: 'calendar#events',
      items: [{ id: 'evt-1' }],
    });
  });

  it('encodes calendar and event ids in get_event paths', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({ id: 'evt/1' }));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'calendar_get_event');
    await source.execute(descriptor, { calendarId: 'team@example.com', eventId: 'evt/1' }, TEST_CONTEXT);
    expect(new URL(requests[0]!.url).pathname).toBe(
      '/calendar/v3/calendars/team%40example.com/events/evt%2F1',
    );
  });

  it('validates required timezone and RFC3339 timestamps before fetching', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({}));
    const source = createSource(fetch);
    const listDescriptor = await findDescriptor(source, 'calendar_list_events');

    const missingZone = await expectToolErrorCode(
      source.execute(listDescriptor, { timeMin: '2026-01-10T00:00:00Z' }, TEST_CONTEXT),
      'validation',
    );
    expect(missingZone.message).toContain('timeZone');

    await expectToolErrorCode(
      source.execute(
        listDescriptor,
        { timeMin: '2026-01-10T00:00:00Z', timeZone: 'Mars/Olympus' },
        TEST_CONTEXT,
      ),
      'validation',
    );
    await expectToolErrorCode(
      source.execute(
        listDescriptor,
        { timeMin: '2026-01-10', timeZone: 'UTC' },
        TEST_CONTEXT,
      ),
      'validation',
    );
    await expectToolErrorCode(
      source.execute(
        listDescriptor,
        {
          timeMin: '2026-01-10T00:00:00Z',
          timeMax: '2026-01-09T00:00:00Z',
          timeZone: 'UTC',
        },
        TEST_CONTEXT,
      ),
      'validation',
    );
    await expectToolErrorCode(
      source.execute(
        listDescriptor,
        { timeMin: '2026-01-10T00:00:00Z', timeZone: 'UTC', orderBy: 'startTime', singleEvents: false },
        TEST_CONTEXT,
      ),
      'validation',
    );

    const createDescriptor = await findDescriptor(source, 'calendar_create_event');
    await expectToolErrorCode(
      source.execute(
        createDescriptor,
        {
          summary: 'Sync',
          start: { dateTime: '2026-01-15T09:00:00Z', timeZone: 'UTC' },
          end: { dateTime: '2026-01-15T10:00:00Z' },
        },
        TEST_CONTEXT,
      ),
      'validation',
    );
    await expectToolErrorCode(
      source.execute(
        createDescriptor,
        {
          summary: 'Sync',
          start: { dateTime: '2026-01-15T10:00:00Z', timeZone: 'UTC' },
          end: { dateTime: '2026-01-15T09:00:00Z', timeZone: 'UTC' },
        },
        TEST_CONTEXT,
      ),
      'validation',
    );
    expect(requests).toHaveLength(0);
  });

  it('finds free/busy time with a POST body', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ kind: 'calendar#freeBusy', calendars: { primary: { busy: [] } } }),
    );
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'calendar_find_free_time');
    const result = await source.execute(
      descriptor,
      {
        timeMin: '2026-01-15T14:00:00Z',
        timeMax: '2026-01-15T22:00:00Z',
        timeZone: 'America/New_York',
        items: ['primary', 'alice@example.com'],
      },
      TEST_CONTEXT,
    );

    expect(requests[0]!.url).toBe('https://www.googleapis.com/calendar/v3/freeBusy');
    expect(requests[0]!.method).toBe('POST');
    expect(requests[0]!.headers['content-type']).toBe('application/json');
    expect(JSON.parse(stringBody(requests[0]!.body))).toEqual({
      timeMin: '2026-01-15T14:00:00Z',
      timeMax: '2026-01-15T22:00:00Z',
      timeZone: 'America/New_York',
      items: [{ id: 'primary' }, { id: 'alice@example.com' }],
    });
    expect(JSON.parse(result as string)).toEqual({
      kind: 'calendar#freeBusy',
      calendars: { primary: { busy: [] } },
    });
  });

  it('creates events with timezone-aware start/end and approval permission', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ id: 'evt-1', summary: 'Weekly sync' }),
    );
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'calendar_create_event');
    expect(descriptor.permission).toBe('needs_approval');
    const result = await source.execute(
      descriptor,
      {
        calendarId: 'team@example.com',
        summary: 'Weekly sync',
        description: 'Status update',
        location: 'Room 4',
        start: { dateTime: '2026-01-15T09:00:00-05:00', timeZone: 'America/New_York' },
        end: { dateTime: '2026-01-15T10:00:00-05:00', timeZone: 'America/New_York' },
        attendees: [{ email: 'alice@example.com' }, { email: 'bob@example.com', optional: true }],
      },
      TEST_CONTEXT,
    );

    const request = requests[0]!;
    expect(new URL(request.url).pathname).toBe(
      '/calendar/v3/calendars/team%40example.com/events',
    );
    expect(request.method).toBe('POST');
    expect(request.headers['content-type']).toBe('application/json');
    expect(JSON.parse(stringBody(request.body))).toEqual({
      summary: 'Weekly sync',
      description: 'Status update',
      location: 'Room 4',
      start: { dateTime: '2026-01-15T09:00:00-05:00', timeZone: 'America/New_York' },
      end: { dateTime: '2026-01-15T10:00:00-05:00', timeZone: 'America/New_York' },
      attendees: [{ email: 'alice@example.com' }, { email: 'bob@example.com', optional: true }],
    });
    expect(JSON.parse(result as string)).toEqual({ id: 'evt-1', summary: 'Weekly sync' });
  });

  it('updates events with PATCH and requires at least one field', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({ id: 'evt-1' }));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'calendar_update_event');

    await expectToolErrorCode(
      source.execute(descriptor, { eventId: 'evt-1' }, TEST_CONTEXT),
      'validation',
    );
    expect(requests).toHaveLength(0);

    await source.execute(
      descriptor,
      {
        eventId: 'evt-1',
        summary: 'New title',
        start: { dateTime: '2026-01-15T09:00:00Z', timeZone: 'UTC' },
        end: { dateTime: '2026-01-15T10:00:00Z', timeZone: 'UTC' },
      },
      TEST_CONTEXT,
    );
    expect(requests[0]!.method).toBe('PATCH');
    expect(new URL(requests[0]!.url).pathname).toBe('/calendar/v3/calendars/primary/events/evt-1');
    expect(JSON.parse(stringBody(requests[0]!.body))).toEqual({
      summary: 'New title',
      start: { dateTime: '2026-01-15T09:00:00Z', timeZone: 'UTC' },
      end: { dateTime: '2026-01-15T10:00:00Z', timeZone: 'UTC' },
    });
  });

  it('deletes events and handles an empty 204 response', async () => {
    const { fetch, requests } = createMockFetch(() => new Response(null, { status: 204 }));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'calendar_delete_event');
    const result = await source.execute(descriptor, { eventId: 'evt-1' }, TEST_CONTEXT);
    expect(requests[0]!.method).toBe('DELETE');
    expect(JSON.parse(result as string)).toEqual({
      deleted: true,
      calendarId: 'primary',
      eventId: 'evt-1',
    });
  });

  it('maps HTTP and network failures to typed ToolSourceErrors', async () => {
    const cases: Array<[number, string]> = [
      [401, 'authorization'],
      [403, 'authorization'],
      [429, 'rate_limit'],
      [404, 'not_found'],
      [400, 'validation'],
      [500, 'connection'],
    ];
    for (const [status, code] of cases) {
      const { fetch } = createMockFetch(() => jsonResponse({ error: 'failure' }, status));
      const source = createSource(fetch);
      const descriptor = await findDescriptor(source, 'calendar_list_calendars');
      await expectToolErrorCode(source.execute(descriptor, {}, TEST_CONTEXT), code);
    }

    const disabledApiFetch = createMockFetch(() =>
      jsonResponse(
        {
          error: {
            code: 403,
            status: 'PERMISSION_DENIED',
            message: 'Google Calendar API has not been used in project 123 before or it is disabled.',
            errors: [{ reason: 'accessNotConfigured' }],
          },
        },
        403,
      ),
    ).fetch;
    const disabledSource = createSource(disabledApiFetch);
    const disabledDescriptor = await findDescriptor(disabledSource, 'calendar_list_calendars');
    const disabledError = await expectToolErrorCode(
      disabledSource.execute(disabledDescriptor, {}, TEST_CONTEXT),
      'authorization',
    );
    expect(disabledError.message).toContain('accessNotConfigured');
    expect(disabledError.message).toContain('Google Calendar API has not been used');
    expect(disabledError.details).toMatchObject({
      status: 403,
      reason: 'accessNotConfigured',
      providerStatus: 'PERMISSION_DENIED',
    });

    const rateLimitedFetch = createMockFetch(() =>
      jsonResponse(
        {
          error: {
            code: 403,
            message: 'Rate Limit Exceeded',
            errors: [{ reason: 'rateLimitExceeded' }],
          },
        },
        403,
      ),
    ).fetch;
    const rateLimitedSource = createSource(rateLimitedFetch);
    const rateLimitedDescriptor = await findDescriptor(rateLimitedSource, 'calendar_list_calendars');
    await expectToolErrorCode(
      rateLimitedSource.execute(rateLimitedDescriptor, {}, TEST_CONTEXT),
      'rate_limit',
    );

    const networkSource = createSource(
      createMockFetch(() => {
        throw new Error('socket hang up');
      }).fetch,
    );
    const descriptor = await findDescriptor(networkSource, 'calendar_list_calendars');
    await expectToolErrorCode(networkSource.execute(descriptor, {}, TEST_CONTEXT), 'connection');
  });

  it('does not expose the access token when token retrieval fails', async () => {
    const source = createSource(
      createMockFetch(() => jsonResponse({})).fetch,
      async () => {
        throw new Error('secret access token abc');
      },
    );
    const descriptor = await findDescriptor(source, 'calendar_list_calendars');
    const error = await expectToolErrorCode(
      source.execute(descriptor, {}, TEST_CONTEXT),
      'authorization',
    );
    expect(error.message).not.toContain('abc');
  });
});
