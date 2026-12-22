import {
  isRecordValue,
  optionalBoolean,
  optionalInteger,
  optionalNonEmptyString,
  optionalString,
  requireRfc3339,
  requireString,
  requireStringList,
  requireTimeZone,
  validateRfc3339,
  validateTimeZone,
  validationError,
} from '../args';
import { connectorRequest, JSON_HEADERS, readJson, readJsonOrEmpty } from '../http';
import { createConnectorSource } from '../source';
import type { ConnectorToolDefinition } from '../source';
import type { ToolSource } from '@mera/tools';

const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3';
const SERVICE_NAME = 'Google Calendar';

export const GOOGLE_WORKSPACE_SOURCE_ID = 'google-workspace';

export interface GoogleCalendarSourceOptions {
  /** Connector row id exposed as ToolSource.id. */
  id: string;
  /** Wire-name source id; defaults to `google-workspace`. */
  sourceId?: string;
  getAccessToken: () => Promise<string>;
  fetch?: typeof fetch;
}

const CALENDAR_ID_SCHEMA = {
  type: 'string',
  description: "Calendar identifier, usually an email address or 'primary'. Defaults to 'primary'.",
};

const EVENT_TIME_SCHEMA = {
  type: 'object',
  description: 'Event boundary with an RFC3339 timestamp and its IANA time zone.',
  properties: {
    dateTime: {
      type: 'string',
      description:
        'RFC3339 timestamp including an offset, for example "2026-01-15T09:00:00-05:00" or "2026-01-15T14:00:00Z".',
    },
    timeZone: {
      type: 'string',
      description:
        'IANA time zone name, for example "America/New_York" or "Europe/London". Required so the event falls at the intended local time.',
    },
  },
  required: ['dateTime', 'timeZone'],
  additionalProperties: false,
};

const ATTENDEES_SCHEMA = {
  type: 'array',
  description: 'Optional list of event attendees.',
  items: {
    type: 'object',
    properties: {
      email: { type: 'string', description: 'Attendee email address.' },
      optional: { type: 'boolean', description: 'Whether the attendee is optional.' },
    },
    required: ['email'],
    additionalProperties: false,
  },
};

interface EventTime {
  dateTime: string;
  timeZone: string;
}

interface EventAttendee {
  email: string;
  optional?: boolean;
}

function calendarIdFromArgs(args: Record<string, unknown>): string {
  return optionalNonEmptyString(args, 'calendarId') ?? 'primary';
}

function parseEventTime(
  args: Record<string, unknown>,
  key: string,
  required: boolean,
): EventTime | undefined {
  const raw = args[key];
  if (raw === undefined || raw === null) {
    if (required) throw validationError(`"${key}" is required.`);
    return undefined;
  }
  if (!isRecordValue(raw)) {
    throw validationError(`"${key}" must be an object with "dateTime" and "timeZone".`);
  }
  const dateTime = validateRfc3339(requireString(raw, 'dateTime'), `${key}.dateTime`);
  const timeZone = validateTimeZone(requireString(raw, 'timeZone'), `${key}.timeZone`);
  return { dateTime, timeZone };
}

function parseAttendees(args: Record<string, unknown>): EventAttendee[] | undefined {
  const raw = args.attendees;
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw validationError('"attendees" must be an array of objects with an "email" field.');
  }
  return raw.map((item, index) => {
    if (!isRecordValue(item)) {
      throw validationError(`"attendees[${index}]" must be an object with an "email" field.`);
    }
    const email = requireString(item, 'email');
    const optional = optionalBoolean(item, 'optional');
    return optional === undefined ? { email } : { email, optional };
  });
}

function assertTimeRange(start: string, end: string, startKey: string, endKey: string): void {
  if (Date.parse(end) <= Date.parse(start)) {
    throw validationError(`"${endKey}" must be later than "${startKey}".`);
  }
}

function defaultTools(): ConnectorToolDefinition[] {
  return [
    {
      name: 'calendar_list_calendars',
      displayName: 'List calendars',
      description:
        'List the calendars available to the connected Google account, including their ids, summaries and time zones.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        void args;
        const response = await connectorRequest(
          runtime.fetchImpl,
          `${CALENDAR_BASE}/users/me/calendarList`,
          runtime.accessToken,
          SERVICE_NAME,
          { signal: runtime.signal },
        );
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'calendar_list_events',
      displayName: 'List calendar events',
      description:
        'List events in a Google Calendar between timeMin and timeMax. Requires an RFC3339 timeMin and an IANA timeZone; provide RFC3339 timeMax to bound the range and pass the user\'s IANA time zone so recurring events expand correctly.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          calendarId: CALENDAR_ID_SCHEMA,
          timeMin: {
            type: 'string',
            description:
              'RFC3339 start of the range, including an offset, for example "2026-01-15T00:00:00Z".',
          },
          timeMax: {
            type: 'string',
            description:
              'Optional RFC3339 end of the range, including an offset, for example "2026-01-22T00:00:00Z".',
          },
          timeZone: {
            type: 'string',
            description:
              'IANA time zone name used for the response, for example "America/New_York". Required.',
          },
          singleEvents: {
            type: 'boolean',
            description: 'Expand recurring events into instances. Defaults to true.',
          },
          maxResults: {
            type: 'integer',
            minimum: 1,
            maximum: 2500,
            description: 'Maximum number of events to return per page.',
          },
          q: {
            type: 'string',
            description: 'Optional free-text search query over event fields.',
          },
          orderBy: {
            type: 'string',
            enum: ['startTime', 'updated'],
            description:
              'Order of results. "startTime" requires singleEvents to be true.',
          },
        },
        required: ['timeMin', 'timeZone'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const calendarId = calendarIdFromArgs(args);
        const timeMin = requireRfc3339(args, 'timeMin');
        const timeMax = optionalString(args, 'timeMax');
        const validatedTimeMax =
          timeMax === undefined ? undefined : validateRfc3339(timeMax, 'timeMax');
        const timeZone = requireTimeZone(args);
        const singleEvents = optionalBoolean(args, 'singleEvents') ?? true;
        const maxResults = optionalInteger(args, 'maxResults', { min: 1, max: 2500 });
        const q = optionalNonEmptyString(args, 'q');
        const orderBy = optionalString(args, 'orderBy');
        if (orderBy !== undefined && orderBy !== 'startTime' && orderBy !== 'updated') {
          throw validationError('"orderBy" must be "startTime" or "updated".');
        }
        if (orderBy === 'startTime' && !singleEvents) {
          throw validationError('"orderBy=startTime" requires "singleEvents" to be true.');
        }
        if (validatedTimeMax !== undefined) {
          assertTimeRange(timeMin, validatedTimeMax, 'timeMin', 'timeMax');
        }

        const query = new URLSearchParams({
          timeMin,
          timeZone,
          singleEvents: String(singleEvents),
        });
        if (validatedTimeMax !== undefined) query.set('timeMax', validatedTimeMax);
        if (maxResults !== undefined) query.set('maxResults', String(maxResults));
        if (q !== undefined) query.set('q', q);
        if (orderBy !== undefined) query.set('orderBy', orderBy);

        const url = `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${query.toString()}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'calendar_get_event',
      displayName: 'Get calendar event',
      description: 'Fetch a single Google Calendar event by calendarId and eventId.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          calendarId: CALENDAR_ID_SCHEMA,
          eventId: { type: 'string', description: 'Event identifier.' },
        },
        required: ['eventId'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const calendarId = calendarIdFromArgs(args);
        const eventId = requireString(args, 'eventId');
        const url = `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'calendar_find_free_time',
      displayName: 'Find free/busy time',
      description:
        'Query free/busy intervals for a list of calendars between timeMin and timeMax. Requires RFC3339 timeMin and timeMax and an IANA timeZone so busy blocks are interpreted in the right local time.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          timeMin: {
            type: 'string',
            description:
              'RFC3339 start of the window with offset, for example "2026-01-15T09:00:00-05:00".',
          },
          timeMax: {
            type: 'string',
            description:
              'RFC3339 end of the window with offset, for example "2026-01-15T17:00:00-05:00".',
          },
          timeZone: {
            type: 'string',
            description:
              'IANA time zone name for the query, for example "America/New_York". Required.',
          },
          items: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            description: "Calendar identifiers or attendee emails to check, for example ['primary'].",
          },
        },
        required: ['timeMin', 'timeMax', 'timeZone', 'items'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const timeMin = requireRfc3339(args, 'timeMin');
        const timeMax = requireRfc3339(args, 'timeMax');
        const timeZone = requireTimeZone(args);
        const itemIds = requireStringList(args, 'items');
        assertTimeRange(timeMin, timeMax, 'timeMin', 'timeMax');

        const response = await connectorRequest(
          runtime.fetchImpl,
          `${CALENDAR_BASE}/freeBusy`,
          runtime.accessToken,
          SERVICE_NAME,
          {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({
              timeMin,
              timeMax,
              timeZone,
              items: itemIds.map((id) => ({ id })),
            }),
            signal: runtime.signal,
          },
        );
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'calendar_create_event',
      displayName: 'Create calendar event',
      description:
        'Create a Google Calendar event. Requires a summary plus start and end objects, each with an RFC3339 dateTime and an IANA timeZone so the event is placed at the correct local time.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: {
          calendarId: CALENDAR_ID_SCHEMA,
          summary: { type: 'string', description: 'Event title.' },
          description: { type: 'string', description: 'Optional event description.' },
          location: { type: 'string', description: 'Optional event location.' },
          start: EVENT_TIME_SCHEMA,
          end: EVENT_TIME_SCHEMA,
          attendees: ATTENDEES_SCHEMA,
        },
        required: ['summary', 'start', 'end'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const calendarId = calendarIdFromArgs(args);
        const summary = requireString(args, 'summary');
        const description = optionalString(args, 'description');
        const location = optionalNonEmptyString(args, 'location');
        const start = parseEventTime(args, 'start', true) as EventTime;
        const end = parseEventTime(args, 'end', true) as EventTime;
        const attendees = parseAttendees(args);
        assertTimeRange(start.dateTime, end.dateTime, 'start.dateTime', 'end.dateTime');

        const payload: Record<string, unknown> = { summary, start, end };
        if (description !== undefined) payload.description = description;
        if (location !== undefined) payload.location = location;
        if (attendees !== undefined) payload.attendees = attendees;

        const url = `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events`;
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
      name: 'calendar_update_event',
      displayName: 'Update calendar event',
      description:
        'Patch fields of an existing Google Calendar event. Only supplied fields are changed; when start or end is provided, include both an RFC3339 dateTime and an IANA timeZone.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: {
          calendarId: CALENDAR_ID_SCHEMA,
          eventId: { type: 'string', description: 'Event identifier.' },
          summary: { type: 'string', description: 'Updated event title.' },
          description: { type: 'string', description: 'Updated event description.' },
          location: { type: 'string', description: 'Updated event location.' },
          start: EVENT_TIME_SCHEMA,
          end: EVENT_TIME_SCHEMA,
          attendees: ATTENDEES_SCHEMA,
        },
        required: ['eventId'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const calendarId = calendarIdFromArgs(args);
        const eventId = requireString(args, 'eventId');
        const summary = optionalString(args, 'summary');
        const description = optionalString(args, 'description');
        const location = optionalNonEmptyString(args, 'location');
        const start = parseEventTime(args, 'start', false);
        const end = parseEventTime(args, 'end', false);
        const attendees = parseAttendees(args);

        const payload: Record<string, unknown> = {};
        if (summary !== undefined) payload.summary = summary;
        if (description !== undefined) payload.description = description;
        if (location !== undefined) payload.location = location;
        if (start !== undefined) payload.start = start;
        if (end !== undefined) payload.end = end;
        if (attendees !== undefined) payload.attendees = attendees;
        if (Object.keys(payload).length === 0) {
          throw validationError('At least one field to update is required.');
        }
        if (start !== undefined && end !== undefined) {
          assertTimeRange(start.dateTime, end.dateTime, 'start.dateTime', 'end.dateTime');
        }

        const url = `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          method: 'PATCH',
          headers: JSON_HEADERS,
          body: JSON.stringify(payload),
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'calendar_delete_event',
      displayName: 'Delete calendar event',
      description:
        'Delete an event from a Google Calendar. This is destructive and requires explicit approval.',
      category: 'delete',
      parameters: {
        type: 'object',
        properties: {
          calendarId: CALENDAR_ID_SCHEMA,
          eventId: { type: 'string', description: 'Event identifier.' },
        },
        required: ['eventId'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const calendarId = calendarIdFromArgs(args);
        const eventId = requireString(args, 'eventId');
        const url = `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          method: 'DELETE',
          signal: runtime.signal,
        });
        await readJsonOrEmpty<unknown>(response, SERVICE_NAME);
        return JSON.stringify({ deleted: true, calendarId, eventId });
      },
    },
  ];
}

/** Creates a Google Calendar ToolSource for a connected account. */
export function createGoogleCalendarSource(options: GoogleCalendarSourceOptions): ToolSource {
  return createConnectorSource({
    id: options.id,
    sourceId: options.sourceId ?? GOOGLE_WORKSPACE_SOURCE_ID,
    tools: defaultTools(),
    getAccessToken: options.getAccessToken,
    fetch: options.fetch,
  });
}
