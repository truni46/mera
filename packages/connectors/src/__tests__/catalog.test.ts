import { describe, expect, it } from 'vitest';
import {
  CONNECTOR_CATALOG,
  CURATED_MARKETPLACE_ENTRIES,
  getConnectorCatalogEntry,
} from '../catalog';
import { GOOGLE_SERVICE_SCOPES, JIRA_SCOPES } from '../oauth';

describe('connector catalog', () => {
  it('exposes native Google Workspace and Jira entries', () => {
    expect(CONNECTOR_CATALOG.map((entry) => entry.id)).toEqual(['google-workspace', 'jira']);
    const google = getConnectorCatalogEntry('google-workspace');
    expect(google?.kind).toBe('native');
    expect(google?.provider).toBe('google');
    expect(google?.services).toEqual(['calendar', 'gmail', 'drive']);
    expect(google?.scopesByService).toEqual({
      calendar: [...GOOGLE_SERVICE_SCOPES.calendar],
      gmail: [...GOOGLE_SERVICE_SCOPES.gmail],
      drive: [...GOOGLE_SERVICE_SCOPES.drive],
    });
    expect(google?.scopes).toEqual([
      ...GOOGLE_SERVICE_SCOPES.calendar,
      ...GOOGLE_SERVICE_SCOPES.gmail,
      ...GOOGLE_SERVICE_SCOPES.drive,
    ]);
    expect(google?.docsUrl).toBeTruthy();
    expect(google?.icon).toBeTruthy();

    const jira = getConnectorCatalogEntry('jira');
    expect(jira?.provider).toBe('atlassian');
    expect(jira?.scopes).toEqual([...JIRA_SCOPES]);
    expect(getConnectorCatalogEntry('missing')).toBeUndefined();
  });

  it('provides curated remote MCP marketplace entries', () => {
    expect(CURATED_MARKETPLACE_ENTRIES.length).toBeGreaterThanOrEqual(3);
    const byName = new Map(CURATED_MARKETPLACE_ENTRIES.map((entry) => [entry.name, entry]));
    expect(byName.get('context7')?.remotes).toEqual([
      { type: 'streamable-http', url: 'https://mcp.context7.com/mcp' },
    ]);
    expect(byName.get('linear')?.remotes).toEqual([
      { type: 'streamable-http', url: 'https://mcp.linear.app/mcp' },
    ]);
    expect(byName.get('notion')?.remotes).toEqual([
      { type: 'streamable-http', url: 'https://mcp.notion.com/mcp' },
    ]);
    for (const entry of CURATED_MARKETPLACE_ENTRIES) {
      expect(entry.curated).toBe(true);
      expect(entry.title).toBeTruthy();
      expect(entry.description).toBeTruthy();
    }
  });
});
