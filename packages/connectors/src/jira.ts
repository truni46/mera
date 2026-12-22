import {
  isRecordValue,
  optionalInteger,
  optionalRecord,
  optionalString,
  optionalStringList,
  requireRecord,
  requireString,
  validationError,
} from './args';
import { connectorRequest, JSON_HEADERS, readJson, readJsonOrEmpty } from './http';
import { createConnectorSource } from './source';
import type { ConnectorToolDefinition } from './source';
import type { ToolSource } from '@mera/tools';

const SERVICE_NAME = 'Jira';

export const JIRA_SOURCE_ID = 'jira';

export interface JiraSourceOptions {
  /** Connector row id exposed as ToolSource.id. */
  id: string;
  /** Wire-name source id; defaults to `jira`. */
  sourceId?: string;
  getAccessToken: () => Promise<string>;
  /** Atlassian cloud id returned by accessible-resources. */
  cloudId: string;
  fetch?: typeof fetch;
  /** Optional API base URL override (defaults to the OAuth 3LO cloud endpoint). */
  apiBaseUrl?: string;
}

/** Wraps plain text in the minimal Atlassian Document Format paragraph shape. */
export function toAtlassianDocument(text: string): Record<string, unknown> {
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: text === '' ? [] : [{ type: 'text', text }],
      },
    ],
  };
}

/** Converts a string description field to ADF while leaving objects untouched. */
function normalizeFields(
  fields: Record<string, unknown>,
  fieldName: string,
): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...fields };
  if (typeof normalized.description === 'string') {
    normalized.description = toAtlassianDocument(normalized.description);
  }
  if (typeof normalized.comment === 'string') {
    normalized.comment = toAtlassianDocument(normalized.comment);
  }
  if (Object.keys(normalized).length === 0) {
    throw validationError(`"${fieldName}" must contain at least one field.`);
  }
  return normalized;
}

function normalizeCommentBody(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    if (value.trim() === '') {
      throw validationError('"body" is required and must be a non-empty string or ADF object.');
    }
    return toAtlassianDocument(value);
  }
  if (isRecordValue(value)) return value;
  throw validationError('"body" is required and must be a non-empty string or ADF object.');
}

const ISSUE_KEY_SCHEMA = {
  type: 'string',
  description: 'Jira issue key (e.g. "PROJ-123") or numeric issue id.',
};

const FIELDS_LIST_SCHEMA = {
  type: 'array',
  items: { type: 'string' },
  description: 'Optional list of Jira field names to include, e.g. ["summary", "status"].',
};

function resolveApiBase(options: JiraSourceOptions): string {
  if (options.apiBaseUrl !== undefined && options.apiBaseUrl.trim() !== '') {
    return options.apiBaseUrl.replace(/\/+$/, '');
  }
  if (options.cloudId.trim() === '') {
    throw new Error('Jira source requires a cloudId or apiBaseUrl.');
  }
  return `https://api.atlassian.com/ex/jira/${encodeURIComponent(options.cloudId)}/rest/api/3`;
}

function defaultTools(apiBase: string): ConnectorToolDefinition[] {
  return [
    {
      name: 'jira_search_issues',
      displayName: 'Search Jira issues',
      description:
        'Search Jira issues with JQL. Uses the classic GET /search endpoint (still supported on Jira Cloud) and returns matching issues with pagination info.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          jql: {
            type: 'string',
            description:
              'Jira Query Language expression, e.g. "project = PROJ AND status = \'In Progress\' ORDER BY updated DESC".',
          },
          maxResults: {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            description: 'Maximum number of issues to return (1-100). Defaults to 50.',
          },
          fields: FIELDS_LIST_SCHEMA,
        },
        required: ['jql'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const query = new URLSearchParams({ jql: requireString(args, 'jql') });
        const maxResults = optionalInteger(args, 'maxResults', { min: 1, max: 100 }) ?? 50;
        query.set('maxResults', String(maxResults));
        const fields = optionalStringList(args, 'fields');
        if (fields !== undefined && fields.length > 0) {
          query.set('fields', fields.join(','));
        }
        const url = `${apiBase}/search?${query.toString()}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'jira_get_issue',
      displayName: 'Get Jira issue',
      description: 'Fetch a Jira issue by key or id, optionally limiting returned fields.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          issueIdOrKey: ISSUE_KEY_SCHEMA,
          fields: FIELDS_LIST_SCHEMA,
        },
        required: ['issueIdOrKey'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const issueIdOrKey = requireString(args, 'issueIdOrKey');
        const query = new URLSearchParams();
        const fields = optionalStringList(args, 'fields');
        if (fields !== undefined && fields.length > 0) query.set('fields', fields.join(','));
        const qs = query.toString();
        const url = `${apiBase}/issue/${encodeURIComponent(issueIdOrKey)}${qs === '' ? '' : `?${qs}`}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'jira_create_issue',
      displayName: 'Create Jira issue',
      description:
        'Create a Jira issue. Provide either a raw Jira "fields" object or summary/projectKey/issueType. A plain-string description is wrapped in Atlassian Document Format automatically. Requires approval.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: {
          fields: {
            type: 'object',
            description:
              'Raw Jira fields object. When provided it replaces the shortcut fields below.',
          },
          summary: { type: 'string', description: 'Issue summary/title.' },
          projectKey: { type: 'string', description: 'Project key, e.g. "PROJ".' },
          issueType: { type: 'string', description: 'Issue type name, e.g. "Task" or "Bug".' },
          description: {
            type: 'string',
            description: 'Optional plain-text description (wrapped in ADF automatically).',
          },
        },
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const rawFields = optionalRecord(args, 'fields');
        let fields: Record<string, unknown>;
        const description = optionalString(args, 'description');
        if (rawFields !== undefined) {
          fields = normalizeFields(rawFields, 'fields');
          if (description !== undefined && fields.description === undefined) {
            fields.description = toAtlassianDocument(description);
          }
        } else {
          const summary = requireString(args, 'summary');
          const projectKey = requireString(args, 'projectKey');
          const issueType = requireString(args, 'issueType');
          fields = {
            project: { key: projectKey },
            summary,
            issuetype: { name: issueType },
          };
          if (description !== undefined) fields.description = toAtlassianDocument(description);
        }

        const url = `${apiBase}/issue`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ fields }),
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'jira_update_issue',
      displayName: 'Update Jira issue',
      description:
        'Update fields of an existing Jira issue with a Jira "fields" object. Plain-string description values are wrapped in ADF automatically. Requires approval.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: {
          issueIdOrKey: ISSUE_KEY_SCHEMA,
          fields: {
            type: 'object',
            description: 'Jira fields to update, e.g. {"summary": "New title"}.',
          },
        },
        required: ['issueIdOrKey', 'fields'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const issueIdOrKey = requireString(args, 'issueIdOrKey');
        const fields = normalizeFields(requireRecord(args, 'fields'), 'fields');
        const url = `${apiBase}/issue/${encodeURIComponent(issueIdOrKey)}`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: JSON.stringify({ fields }),
          signal: runtime.signal,
        });
        const data = await readJsonOrEmpty<unknown>(response, SERVICE_NAME);
        return data === undefined
          ? JSON.stringify({ updated: true, issueIdOrKey })
          : JSON.stringify(data);
      },
    },
    {
      name: 'jira_add_comment',
      displayName: 'Add Jira comment',
      description:
        'Add a comment to a Jira issue. Plain-string bodies are wrapped in Atlassian Document Format automatically; raw ADF objects are accepted as-is. Requires approval.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: {
          issueIdOrKey: ISSUE_KEY_SCHEMA,
          body: {
            description: 'Comment text (plain text is wrapped in ADF) or a raw ADF document object.',
            oneOf: [
              { type: 'string' },
              { type: 'object' },
            ],
          },
        },
        required: ['issueIdOrKey', 'body'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const issueIdOrKey = requireString(args, 'issueIdOrKey');
        const body = normalizeCommentBody(args.body);
        const url = `${apiBase}/issue/${encodeURIComponent(issueIdOrKey)}/comment`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ body }),
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'jira_transition_issue',
      displayName: 'Transition Jira issue',
      description:
        'Move a Jira issue to another workflow status by transition id. Use jira_list_transitions first to find valid transition ids. Requires approval.',
      category: 'write',
      parameters: {
        type: 'object',
        properties: {
          issueIdOrKey: ISSUE_KEY_SCHEMA,
          transitionId: {
            type: 'string',
            description: 'Workflow transition id from jira_list_transitions, e.g. "31".',
          },
        },
        required: ['issueIdOrKey', 'transitionId'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const issueIdOrKey = requireString(args, 'issueIdOrKey');
        const transitionId = requireString(args, 'transitionId');
        const url = `${apiBase}/issue/${encodeURIComponent(issueIdOrKey)}/transitions`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ transition: { id: transitionId } }),
          signal: runtime.signal,
        });
        const data = await readJsonOrEmpty<unknown>(response, SERVICE_NAME);
        return data === undefined
          ? JSON.stringify({ transitioned: true, issueIdOrKey, transitionId })
          : JSON.stringify(data);
      },
    },
    {
      name: 'jira_list_transitions',
      displayName: 'List Jira transitions',
      description: 'List the workflow transitions currently available for a Jira issue.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {
          issueIdOrKey: ISSUE_KEY_SCHEMA,
        },
        required: ['issueIdOrKey'],
        additionalProperties: false,
      },
      handler: async (args, runtime) => {
        const issueIdOrKey = requireString(args, 'issueIdOrKey');
        const url = `${apiBase}/issue/${encodeURIComponent(issueIdOrKey)}/transitions`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'jira_get_myself',
      displayName: 'Get Jira current user',
      description: 'Return the Jira account details for the connected user.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      handler: async (_args, runtime) => {
        const url = `${apiBase}/myself`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
    {
      name: 'jira_list_projects',
      displayName: 'List Jira projects',
      description: 'List Jira projects visible to the connected user.',
      category: 'read',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      handler: async (_args, runtime) => {
        const url = `${apiBase}/project`;
        const response = await connectorRequest(runtime.fetchImpl, url, runtime.accessToken, SERVICE_NAME, {
          signal: runtime.signal,
        });
        return JSON.stringify(await readJson<unknown>(response, SERVICE_NAME));
      },
    },
  ];
}

/** Creates a Jira ToolSource for a connected Atlassian site. */
export function createJiraSource(options: JiraSourceOptions): ToolSource {
  const apiBase = resolveApiBase(options);
  return createConnectorSource({
    id: options.id,
    sourceId: options.sourceId ?? JIRA_SOURCE_ID,
    tools: defaultTools(apiBase),
    getAccessToken: options.getAccessToken,
    fetch: options.fetch,
  });
}
