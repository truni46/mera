import { randomUUID } from 'node:crypto';
import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { timestamps, timestamptz } from './_helpers';
import { users } from './user';

/** OAuth providers that support a per-user client override. */
export const OAUTH_PROVIDERS = ['google', 'atlassian'] as const;

/** How Mera talks to an external source. */
export const CONNECTOR_KINDS = ['native', 'mcp_http', 'mcp_stdio'] as const;

/** Where the connector definition came from (curated catalog vs user custom). */
export const CONNECTOR_SOURCES = ['catalog', 'custom'] as const;

/** Connection lifecycle status. */
export const CONNECTOR_STATUSES = ['pending_auth', 'connected', 'error', 'disconnected'] as const;

/** How the connector authenticates upstream. */
export const CONNECTOR_AUTH_TYPES = ['none', 'oauth2', 'api_key', 'headers'] as const;

/** Whether a tool call can run automatically, needs user approval, or is off. */
export const TOOL_PERMISSIONS = ['auto', 'needs_approval', 'disabled'] as const;

/** Side-effect class of a tool, used for the default permission and warnings. */
export const TOOL_CATEGORIES = ['read', 'write', 'delete', 'other'] as const;

/** Which flow created an OAuth state row. */
export const OAUTH_FLOWS = ['native', 'mcp'] as const;

/** Per-user OAuth client override (falls back to the deployment admin client). */
export const oauthClients = pgTable(
  'oauth_clients',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: OAUTH_PROVIDERS }).notNull(),
    clientId: text('clientId').notNull(),
    clientSecretEncrypted: text('clientSecretEncrypted').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [
    index('oauth_clients_user_id_idx').on(t.userId),
    uniqueIndex('oauth_clients_user_provider_unique').on(t.userId, t.provider),
  ],
);

/** One installed external connection per (user, identifier). */
export const connectors = pgTable(
  'connectors',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    catalogId: text('catalogId'),
    identifier: text('identifier').notNull(),
    name: text('name').notNull(),
    kind: text('kind', { enum: CONNECTOR_KINDS }).notNull(),
    source: text('source', { enum: CONNECTOR_SOURCES }).notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    authType: text('authType', { enum: CONNECTOR_AUTH_TYPES }).notNull(),
    authConfig: jsonb('authConfig').$type<Record<string, unknown>>().notNull().default({}),
    credentialsEncrypted: text('credentialsEncrypted'),
    tokenExpiresAt: timestamptz('tokenExpiresAt'),
    refreshState: jsonb('refreshState').$type<Record<string, unknown>>(),
    status: text('status', { enum: CONNECTOR_STATUSES }).notNull().default('pending_auth'),
    enabled: boolean('enabled').notNull().default(true),
    lastError: text('lastError'),
    lastSyncedAt: timestamptz('lastSyncedAt'),
    ...timestamps,
  },
  (t) => [
    index('connectors_user_id_idx').on(t.userId),
    index('connectors_token_expires_at_idx').on(t.tokenExpiresAt),
    uniqueIndex('connectors_user_identifier_unique').on(t.userId, t.identifier),
  ],
);

/** Synced tool manifest for a connector. Permission is preserved across syncs. */
export const connectorTools = pgTable(
  'connector_tools',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    connectorId: text('connectorId')
      .notNull()
      .references(() => connectors.id, { onDelete: 'cascade' }),
    toolName: text('toolName').notNull(),
    displayName: text('displayName'),
    description: text('description').notNull(),
    inputSchema: jsonb('inputSchema').$type<unknown>().notNull(),
    outputSchema: jsonb('outputSchema').$type<unknown>(),
    category: text('category', { enum: TOOL_CATEGORIES }).notNull(),
    permission: text('permission', { enum: TOOL_PERMISSIONS }).notNull().default('needs_approval'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    syncedAt: timestamptz('syncedAt').notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    index('connector_tools_connector_id_idx').on(t.connectorId),
    uniqueIndex('connector_tools_connector_tool_unique').on(t.connectorId, t.toolName),
  ],
);

/** One-time OAuth state for native and MCP flows. */
export const oauthStates = pgTable(
  'oauth_states',
  {
    state: text('state').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    connectorId: text('connectorId').references(() => connectors.id, { onDelete: 'cascade' }),
    flow: text('flow', { enum: OAUTH_FLOWS }).notNull(),
    codeVerifier: text('codeVerifier'),
    returnTo: text('returnTo'),
    expiresAt: timestamptz('expiresAt').notNull(),
    consumedAt: timestamptz('consumedAt'),
    ...timestamps,
  },
  (t) => [
    index('oauth_states_user_id_idx').on(t.userId),
    index('oauth_states_expires_at_idx').on(t.expiresAt),
  ],
);

export type OAuthClientItem = typeof oauthClients.$inferSelect;
export type NewOAuthClient = typeof oauthClients.$inferInsert;
export type ConnectorItem = typeof connectors.$inferSelect;
export type NewConnectorItem = typeof connectors.$inferInsert;
export type ConnectorToolItem = typeof connectorTools.$inferSelect;
export type NewConnectorTool = typeof connectorTools.$inferInsert;
export type OAuthStateItem = typeof oauthStates.$inferSelect;
export type NewOAuthState = typeof oauthStates.$inferInsert;
