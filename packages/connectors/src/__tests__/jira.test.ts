import { describe, expect, it } from 'vitest';
import { createJiraSource, toAtlassianDocument } from '../jira';
import {
  createMockFetch,
  expectToolErrorCode,
  findDescriptor,
  jsonResponse,
  stringBody,
  TEST_CONTEXT,
} from './helpers';

const API_BASE = 'https://api.atlassian.com/ex/jira/cloud-123/rest/api/3';

function createSource(fetchImpl: typeof fetch) {
  return createJiraSource({
    id: 'jira-connector',
    cloudId: 'cloud-123',
    getAccessToken: async () => 'jira-token',
    fetch: fetchImpl,
  });
}

describe('Jira ToolSource', () => {
  it('lists tools with jira wire names and approval defaults', async () => {
    const source = createSource(createMockFetch(() => jsonResponse({})).fetch);
    const descriptors = await source.listTools(TEST_CONTEXT);
    const byName = new Map(descriptors.map((descriptor) => [descriptor.originalName, descriptor]));
    expect([...byName.keys()].sort()).toEqual(
      [
        'jira_add_comment',
        'jira_create_issue',
        'jira_get_issue',
        'jira_get_myself',
        'jira_list_projects',
        'jira_list_transitions',
        'jira_search_issues',
        'jira_transition_issue',
        'jira_update_issue',
      ].sort(),
    );
    for (const descriptor of descriptors) {
      expect(descriptor.source).toBe('connector');
      expect(descriptor.sourceId).toBe('jira');
      expect(descriptor.name).toBe(`jira____${descriptor.originalName}`);
    }
    expect(byName.get('jira_search_issues')?.permission).toBe('auto');
    expect(byName.get('jira_get_issue')?.permission).toBe('auto');
    expect(byName.get('jira_list_projects')?.permission).toBe('auto');
    for (const writeTool of [
      'jira_create_issue',
      'jira_update_issue',
      'jira_add_comment',
      'jira_transition_issue',
    ]) {
      expect(byName.get(writeTool)?.permission).toBe('needs_approval');
      expect(byName.get(writeTool)?.metadata).toEqual({ category: 'write' });
    }
  });

  it('searches issues through the classic /search endpoint', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ issues: [{ key: 'PROJ-1' }], total: 1 }),
    );
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'jira_search_issues');
    const result = await source.execute(
      descriptor,
      { jql: 'project = PROJ ORDER BY updated DESC', maxResults: 25, fields: ['summary', 'status'] },
      TEST_CONTEXT,
    );

    const request = requests[0]!;
    const url = new URL(request.url);
    expect(url.origin + url.pathname).toBe(`${API_BASE}/search`);
    expect(url.searchParams.get('jql')).toBe('project = PROJ ORDER BY updated DESC');
    expect(url.searchParams.get('maxResults')).toBe('25');
    expect(url.searchParams.get('fields')).toBe('summary,status');
    expect(request.method).toBe('GET');
    expect(request.headers.authorization).toBe('Bearer jira-token');
    expect(JSON.parse(result as string)).toEqual({ issues: [{ key: 'PROJ-1' }], total: 1 });
  });

  it('defaults search maxResults to 50 and accepts comma-separated fields', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({ issues: [] }));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'jira_search_issues');
    await source.execute(descriptor, { jql: 'project = PROJ', fields: 'summary,status' }, TEST_CONTEXT);
    const url = new URL(requests[0]!.url);
    expect(url.searchParams.get('maxResults')).toBe('50');
    expect(url.searchParams.get('fields')).toBe('summary,status');
  });

  it('creates issues from shortcut args and wraps plain description into ADF', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ id: '10001', key: 'PROJ-7', self: `${API_BASE}/issue/10001` }, 201),
    );
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'jira_create_issue');
    const result = await source.execute(
      descriptor,
      {
        summary: 'Fix login',
        projectKey: 'PROJ',
        issueType: 'Bug',
        description: 'Login fails on mobile',
      },
      TEST_CONTEXT,
    );

    const request = requests[0]!;
    const url = new URL(request.url);
    expect(url.origin + url.pathname).toBe(`${API_BASE}/issue`);
    expect(request.method).toBe('POST');
    expect(request.headers['content-type']).toBe('application/json');
    expect(JSON.parse(stringBody(request.body))).toEqual({
      fields: {
        project: { key: 'PROJ' },
        summary: 'Fix login',
        issuetype: { name: 'Bug' },
        description: {
          type: 'doc',
          version: 1,
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Login fails on mobile' }] }],
        },
      },
    });
    expect(JSON.parse(result as string)).toEqual({
      id: '10001',
      key: 'PROJ-7',
      self: `${API_BASE}/issue/10001`,
    });
  });

  it('creates issues from a raw fields object and normalizes string descriptions', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({ id: '10002', key: 'PROJ-8' }, 201));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'jira_create_issue');
    await source.execute(
      descriptor,
      { fields: { summary: 'Raw create', description: 'Plain text', customfield_10001: 'x' } },
      TEST_CONTEXT,
    );
    const body = JSON.parse(stringBody(requests[0]!.body)) as {
      fields: Record<string, unknown>;
    };
    expect(body.fields.summary).toBe('Raw create');
    expect(body.fields.customfield_10001).toBe('x');
    expect(body.fields.description).toEqual(toAtlassianDocument('Plain text'));
  });

  it('validates create_issue shortcut args', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({}));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'jira_create_issue');
    await expectToolErrorCode(
      source.execute(descriptor, { summary: 'Missing project and type' }, TEST_CONTEXT),
      'validation',
    );
    expect(requests).toHaveLength(0);
  });

  it('adds comments and wraps plain text into ADF', async () => {
    const { fetch, requests } = createMockFetch(() =>
      jsonResponse({ id: '9001', body: toAtlassianDocument('Looks good') }, 201),
    );
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'jira_add_comment');
    await source.execute(descriptor, { issueIdOrKey: 'PROJ-7', body: 'Looks good' }, TEST_CONTEXT);
    expect(new URL(requests[0]!.url).origin + new URL(requests[0]!.url).pathname).toBe(
      `${API_BASE}/issue/PROJ-7/comment`,
    );
    expect(JSON.parse(stringBody(requests[0]!.body))).toEqual({
      body: toAtlassianDocument('Looks good'),
    });
  });

  it('passes raw ADF comment objects through unchanged', async () => {
    const { fetch, requests } = createMockFetch(() => jsonResponse({ id: '9002' }, 201));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'jira_add_comment');
    const adf = { type: 'doc', version: 1, content: [] };
    await source.execute(descriptor, { issueIdOrKey: 'PROJ-7', body: adf }, TEST_CONTEXT);
    expect(JSON.parse(stringBody(requests[0]!.body))).toEqual({ body: adf });
  });

  it('updates issues with PUT and handles 204 responses', async () => {
    const { fetch, requests } = createMockFetch(() => new Response(null, { status: 204 }));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'jira_update_issue');
    const result = await source.execute(
      descriptor,
      { issueIdOrKey: 'PROJ-7', fields: { summary: 'Updated', description: 'New details' } },
      TEST_CONTEXT,
    );
    expect(requests[0]!.method).toBe('PUT');
    expect(new URL(requests[0]!.url).pathname).toBe('/ex/jira/cloud-123/rest/api/3/issue/PROJ-7');
    expect(JSON.parse(stringBody(requests[0]!.body))).toEqual({
      fields: { summary: 'Updated', description: toAtlassianDocument('New details') },
    });
    expect(JSON.parse(result as string)).toEqual({ updated: true, issueIdOrKey: 'PROJ-7' });
  });

  it('transitions issues with the transition id', async () => {
    const { fetch, requests } = createMockFetch(() => new Response(null, { status: 204 }));
    const source = createSource(fetch);
    const descriptor = await findDescriptor(source, 'jira_transition_issue');
    const result = await source.execute(
      descriptor,
      { issueIdOrKey: 'PROJ-7', transitionId: '31' },
      TEST_CONTEXT,
    );
    expect(requests[0]!.method).toBe('POST');
    expect(new URL(requests[0]!.url).pathname).toBe(
      '/ex/jira/cloud-123/rest/api/3/issue/PROJ-7/transitions',
    );
    expect(JSON.parse(stringBody(requests[0]!.body))).toEqual({ transition: { id: '31' } });
    expect(JSON.parse(result as string)).toEqual({
      transitioned: true,
      issueIdOrKey: 'PROJ-7',
      transitionId: '31',
    });
  });

  it('supports read helpers, apiBaseUrl override and error mapping', async () => {
    const { fetch, requests } = createMockFetch((request) => {
      if (request.url.includes('/issue/MISSING')) return jsonResponse({}, 404);
      if (request.url.includes('/search')) return jsonResponse({}, 401);
      return jsonResponse({ ok: true });
    });
    const source = createSource(fetch);

    const myself = await findDescriptor(source, 'jira_get_myself');
    await source.execute(myself, {}, TEST_CONTEXT);
    expect(requests[0]!.url).toBe(`${API_BASE}/myself`);

    const projects = await findDescriptor(source, 'jira_list_projects');
    await source.execute(projects, {}, TEST_CONTEXT);
    expect(requests[1]!.url).toBe(`${API_BASE}/project`);

    const getIssue = await findDescriptor(source, 'jira_get_issue');
    await expectToolErrorCode(
      source.execute(getIssue, { issueIdOrKey: 'MISSING' }, TEST_CONTEXT),
      'not_found',
    );

    const search = await findDescriptor(source, 'jira_search_issues');
    await expectToolErrorCode(
      source.execute(search, { jql: 'project = PROJ' }, TEST_CONTEXT),
      'authorization',
    );

    const custom = createJiraSource({
      id: 'jira-custom',
      cloudId: 'unused',
      apiBaseUrl: 'https://jira.example.com/rest/api/3/',
      getAccessToken: async () => 'token',
      fetch,
    });
    const customMyself = await findDescriptor(custom, 'jira_get_myself');
    await custom.execute(customMyself, {}, TEST_CONTEXT);
    expect(requests[4]!.url).toBe('https://jira.example.com/rest/api/3/myself');
  });
});
