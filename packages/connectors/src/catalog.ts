import {
  GOOGLE_SERVICES,
  GOOGLE_SERVICE_SCOPES,
  JIRA_SCOPES,
  getGoogleScopes,
} from './oauth';
import type { GoogleService, OAuthProviderId } from './oauth';

/** Static catalog entry for a native connector. */
export interface ConnectorCatalogEntry {
  id: string;
  name: string;
  title: string;
  description: string;
  kind: 'native';
  provider: OAuthProviderId;
  icon?: string;
  docsUrl?: string;
  /** Selectable service scopes for connectors that support incremental permissions. */
  services?: GoogleService[];
  /** OAuth scopes requested when every service is enabled. */
  scopes: string[];
  /** Per-service OAuth scopes used for incremental authorization. */
  scopesByService?: Record<GoogleService, string[]>;
}

const googleScopesByService: Record<GoogleService, string[]> = {
  calendar: [...GOOGLE_SERVICE_SCOPES.calendar],
  gmail: [...GOOGLE_SERVICE_SCOPES.gmail],
  drive: [...GOOGLE_SERVICE_SCOPES.drive],
};

/** Native connectors shipped with Mera. */
export const CONNECTOR_CATALOG: ConnectorCatalogEntry[] = [
  {
    id: 'google-workspace',
    name: 'google-workspace',
    title: 'Google Workspace',
    description:
      'Connect Google Calendar, Gmail and Drive to list events, schedule meetings, read and send mail, and search or manage files.',
    kind: 'native',
    provider: 'google',
    icon: 'https://www.gstatic.com/images/branding/product/1x/googleg_48dp.png',
    docsUrl: 'https://developers.google.com/workspace',
    services: [...GOOGLE_SERVICES],
    scopes: getGoogleScopes(GOOGLE_SERVICES),
    scopesByService: googleScopesByService,
  },
  {
    id: 'jira',
    name: 'jira',
    title: 'Jira',
    description:
      'Connect Atlassian Jira to search and track issues, create or update tickets, add comments and move issues through workflows.',
    kind: 'native',
    provider: 'atlassian',
    icon: 'https://wac-cdn.atlassian.com/assets/img/favicons/atlassian/favicon.png',
    docsUrl: 'https://developer.atlassian.com/cloud/jira/platform/rest/v3/intro/',
    scopes: [...JIRA_SCOPES],
  },
];

/** Alias kept for callers that prefer the explicit entries suffix. */
export const CONNECTOR_CATALOG_ENTRIES: ConnectorCatalogEntry[] = CONNECTOR_CATALOG;

/** Looks up a native catalog entry by connector id. */
export function getConnectorCatalogEntry(id: string): ConnectorCatalogEntry | undefined {
  return CONNECTOR_CATALOG.find((entry) => entry.id === id);
}

export interface MarketplaceRemote {
  type: 'streamable-http';
  url: string;
}

/** Lean curated marketplace entry merged ahead of registry results. */
export interface CuratedMarketplaceEntry {
  name: string;
  title: string;
  description: string;
  remotes: MarketplaceRemote[];
  curated: true;
  categories?: string[];
  homepage?: string;
  iconUrl?: string;
}

/** Popular remote MCP servers shown first in the marketplace. */
export const CURATED_MARKETPLACE_ENTRIES: CuratedMarketplaceEntry[] = [
  {
    name: 'context7',
    title: 'Context7',
    description: 'Up-to-date library documentation and code examples for AI coding assistants.',
    remotes: [{ type: 'streamable-http', url: 'https://mcp.context7.com/mcp' }],
    curated: true,
    categories: ['developer-tools', 'documentation'],
    homepage: 'https://context7.com',
    iconUrl: 'https://context7.com/favicon.ico',
  },
  {
    name: 'linear',
    title: 'Linear',
    description: 'Search, create and update issues, projects and cycles in Linear.',
    remotes: [{ type: 'streamable-http', url: 'https://mcp.linear.app/mcp' }],
    curated: true,
    categories: ['project-management', 'productivity'],
    homepage: 'https://linear.app',
    iconUrl: 'https://linear.app/favicon.ico',
  },
  {
    name: 'notion',
    title: 'Notion',
    description: 'Search Notion workspace pages and databases and read or update their content.',
    remotes: [{ type: 'streamable-http', url: 'https://mcp.notion.com/mcp' }],
    curated: true,
    categories: ['productivity', 'knowledge'],
    homepage: 'https://www.notion.com',
    iconUrl: 'https://www.notion.com/front-static/favicon.ico',
  },
];
