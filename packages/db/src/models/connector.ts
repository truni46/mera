import { and, asc, eq, gt, isNotNull, isNull, lt, lte, notInArray, sql } from 'drizzle-orm';

import type { Database } from '../client';
import {
  connectorTools,
  connectors,
  oauthClients,
  oauthStates,
  type NewOAuthClient,
  type NewOAuthState,
  type OAUTH_PROVIDERS,
  type TOOL_CATEGORIES,
  type TOOL_PERMISSIONS,
} from '../schemas/connector';

export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export type OAuthClientRow = typeof oauthClients.$inferSelect;
export type ConnectorRow = typeof connectors.$inferSelect;
export type NewConnector = typeof connectors.$inferInsert;
export type ConnectorToolRow = typeof connectorTools.$inferSelect;
export type OAuthStateRow = typeof oauthStates.$inferSelect;

export type ConnectorPatch = Partial<Omit<NewConnector, 'id' | 'userId'>>;

export interface ConnectorToolInput {
  toolName: string;
  displayName?: string | null;
  description: string;
  inputSchema: unknown;
  outputSchema?: unknown;
  category: (typeof TOOL_CATEGORIES)[number];
  permission?: (typeof TOOL_PERMISSIONS)[number];
  metadata?: Record<string, unknown>;
  syncedAt?: Date;
}

export async function listOAuthClientsByUser(
  db: Database,
  userId: string,
): Promise<OAuthClientRow[]> {
  return db
    .select()
    .from(oauthClients)
    .where(eq(oauthClients.userId, userId))
    .orderBy(asc(oauthClients.provider));
}

export async function findOAuthClient(
  db: Database,
  userId: string,
  provider: OAuthProvider,
): Promise<OAuthClientRow | null> {
  const rows = await db
    .select()
    .from(oauthClients)
    .where(and(eq(oauthClients.userId, userId), eq(oauthClients.provider, provider)))
    .limit(1);
  return rows[0] ?? null;
}

/** One client per (user, provider): saving again replaces the stored secret. */
export async function upsertOAuthClient(
  db: Database,
  values: NewOAuthClient,
): Promise<OAuthClientRow> {
  const rows = await db
    .insert(oauthClients)
    .values(values)
    .onConflictDoUpdate({
      target: [oauthClients.userId, oauthClients.provider],
      set: {
        clientId: values.clientId,
        clientSecretEncrypted: values.clientSecretEncrypted,
        metadata: values.metadata ?? {},
        updatedAt: new Date(),
      },
    })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('oauth client upsert returned no row');
  return row;
}

export async function deleteOAuthClient(
  db: Database,
  userId: string,
  provider: OAuthProvider,
): Promise<boolean> {
  const rows = await db
    .delete(oauthClients)
    .where(and(eq(oauthClients.userId, userId), eq(oauthClients.provider, provider)))
    .returning({ id: oauthClients.id });
  return rows.length > 0;
}

export async function createConnector(
  db: Database,
  values: NewConnector,
): Promise<ConnectorRow> {
  const rows = await db.insert(connectors).values(values).returning();
  const row = rows[0];
  if (row === undefined) throw new Error('connector insert returned no row');
  return row;
}

export async function listConnectorsByUser(
  db: Database,
  userId: string,
): Promise<ConnectorRow[]> {
  return db
    .select()
    .from(connectors)
    .where(eq(connectors.userId, userId))
    .orderBy(asc(connectors.name));
}

/** Connected native connectors whose access token expires at or before `before`. */
export async function listNativeConnectorsNeedingRefresh(
  db: Database,
  before: Date,
): Promise<ConnectorRow[]> {
  return db
    .select()
    .from(connectors)
    .where(
      and(
        eq(connectors.kind, 'native'),
        eq(connectors.status, 'connected'),
        eq(connectors.enabled, true),
        isNotNull(connectors.tokenExpiresAt),
        lte(connectors.tokenExpiresAt, before),
      ),
    );
}

export async function findConnectorById(
  db: Database,
  id: string,
  userId: string,
): Promise<ConnectorRow | null> {
  const rows = await db
    .select()
    .from(connectors)
    .where(and(eq(connectors.id, id), eq(connectors.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

/** Unscoped lookup for internal flows (e.g. OAuth callback) that resolve ownership separately. */
export async function findConnectorByIdOnly(
  db: Database,
  id: string,
): Promise<ConnectorRow | null> {
  const rows = await db.select().from(connectors).where(eq(connectors.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function updateConnectorById(
  db: Database,
  id: string,
  userId: string,
  patch: ConnectorPatch,
): Promise<ConnectorRow | null> {
  const rows = await db
    .update(connectors)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(connectors.id, id), eq(connectors.userId, userId)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteConnectorById(
  db: Database,
  id: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .delete(connectors)
    .where(and(eq(connectors.id, id), eq(connectors.userId, userId)))
    .returning({ id: connectors.id });
  return rows.length > 0;
}

export async function listConnectorTools(
  db: Database,
  connectorId: string,
): Promise<ConnectorToolRow[]> {
  return db
    .select()
    .from(connectorTools)
    .where(eq(connectorTools.connectorId, connectorId))
    .orderBy(asc(connectorTools.toolName));
}

/** All tools across a user's connectors, scoped through the connector owner. */
export async function listConnectorToolsByUser(
  db: Database,
  userId: string,
): Promise<ConnectorToolRow[]> {
  return db
    .select({
      id: connectorTools.id,
      connectorId: connectorTools.connectorId,
      toolName: connectorTools.toolName,
      displayName: connectorTools.displayName,
      description: connectorTools.description,
      inputSchema: connectorTools.inputSchema,
      outputSchema: connectorTools.outputSchema,
      category: connectorTools.category,
      permission: connectorTools.permission,
      metadata: connectorTools.metadata,
      syncedAt: connectorTools.syncedAt,
      accessedAt: connectorTools.accessedAt,
      createdAt: connectorTools.createdAt,
      updatedAt: connectorTools.updatedAt,
    })
    .from(connectorTools)
    .innerJoin(connectors, eq(connectorTools.connectorId, connectors.id))
    .where(eq(connectors.userId, userId))
    .orderBy(asc(connectorTools.connectorId), asc(connectorTools.toolName));
}

/** Distinct synced tools per connector identifier across a deployment. */
export async function listConnectorToolsByIdentifier(db: Database): Promise<
  {
    identifier: string;
    toolName: string;
    displayName: string | null;
    description: string;
    category: ConnectorToolRow['category'];
    permission: ConnectorToolRow['permission'];
  }[]
> {
  const rows = await db
    .select({
      identifier: connectors.identifier,
      toolName: connectorTools.toolName,
      displayName: connectorTools.displayName,
      description: connectorTools.description,
      category: connectorTools.category,
      permission: connectorTools.permission,
    })
    .from(connectorTools)
    .innerJoin(connectors, eq(connectorTools.connectorId, connectors.id))
    .orderBy(asc(connectors.identifier), asc(connectorTools.toolName));
  const seen = new Set<string>();
  const unique: (typeof rows)[number][] = [];
  for (const row of rows) {
    const key = `${row.identifier}:${row.toolName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  return unique;
}

export async function findConnectorTool(
  db: Database,
  connectorId: string,
  toolName: string,
): Promise<ConnectorToolRow | null> {
  const rows = await db
    .select()
    .from(connectorTools)
    .where(and(eq(connectorTools.connectorId, connectorId), eq(connectorTools.toolName, toolName)))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Upserts a synced tool manifest. Updates manifest fields only; `permission`
 * is never overwritten for existing rows. New rows use the caller permission
 * or the default `needs_approval`.
 */
export async function upsertConnectorTools(
  db: Database,
  connectorId: string,
  tools: ConnectorToolInput[],
): Promise<ConnectorToolRow[]> {
  if (tools.length === 0) return [];

  const now = new Date();
  const rows = tools.map((tool) => ({
    connectorId,
    toolName: tool.toolName,
    displayName: tool.displayName ?? null,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema ?? null,
    category: tool.category,
    permission: tool.permission ?? ('needs_approval' as const),
    metadata: tool.metadata ?? {},
    syncedAt: tool.syncedAt ?? now,
  }));

  return db
    .insert(connectorTools)
    .values(rows)
    .onConflictDoUpdate({
      target: [connectorTools.connectorId, connectorTools.toolName],
      set: {
        displayName: sql`excluded."displayName"`,
        description: sql`excluded."description"`,
        inputSchema: sql`excluded."inputSchema"`,
        outputSchema: sql`excluded."outputSchema"`,
        category: sql`excluded."category"`,
        metadata: sql`excluded."metadata"`,
        syncedAt: sql`excluded."syncedAt"`,
        updatedAt: now,
      },
    })
    .returning();
}

export async function updateToolPermission(
  db: Database,
  connectorId: string,
  toolName: string,
  permission: (typeof TOOL_PERMISSIONS)[number],
): Promise<ConnectorToolRow | null> {
  const rows = await db
    .update(connectorTools)
    .set({ permission, updatedAt: new Date() })
    .where(and(eq(connectorTools.connectorId, connectorId), eq(connectorTools.toolName, toolName)))
    .returning();
  return rows[0] ?? null;
}

/**
 * Deletes tools of a connector that are no longer in `keepToolNames`.
 * Omitting `keepToolNames` (or passing an empty list) removes all tools.
 */
export async function deleteConnectorTools(
  db: Database,
  connectorId: string,
  keepToolNames?: string[],
): Promise<number> {
  const where =
    keepToolNames === undefined || keepToolNames.length === 0
      ? eq(connectorTools.connectorId, connectorId)
      : and(
          eq(connectorTools.connectorId, connectorId),
          notInArray(connectorTools.toolName, keepToolNames),
        );

  const rows = await db.delete(connectorTools).where(where).returning({ id: connectorTools.id });
  return rows.length;
}

export async function deleteConnectorToolsByConnector(
  db: Database,
  connectorId: string,
): Promise<number> {
  return deleteConnectorTools(db, connectorId);
}

export interface RefreshLockState {
  status: 'pending' | 'idle';
  owner?: string;
  deadline?: string;
}

export async function claimConnectorRefreshLock(
  db: Database,
  connectorId: string,
  owner: string,
  ttlMs: number,
): Promise<ConnectorRow | null> {
  const now = new Date();
  const deadline = new Date(now.getTime() + ttlMs).toISOString();
  const state: RefreshLockState = { status: 'pending', owner, deadline };
  const claimable = sql`(
    ${connectors.refreshState} IS NULL
    OR COALESCE(${connectors.refreshState}->>'status', 'idle') <> 'pending'
    OR ${connectors.refreshState}->>'deadline' IS NULL
    OR (${connectors.refreshState}->>'deadline')::timestamptz < ${now}
  )`;
  const rows = await db
    .update(connectors)
    .set({ refreshState: state as unknown as Record<string, unknown>, updatedAt: now })
    .where(and(eq(connectors.id, connectorId), claimable))
    .returning();
  return rows[0] ?? null;
}

export async function releaseConnectorRefreshLock(
  db: Database,
  connectorId: string,
  owner: string,
): Promise<void> {
  await db
    .update(connectors)
    .set({ refreshState: null, updatedAt: new Date() })
    .where(
      and(
        eq(connectors.id, connectorId),
        sql`${connectors.refreshState}->>'owner' = ${owner}`,
      ),
    );
}

export async function createOAuthState(
  db: Database,
  values: NewOAuthState,
): Promise<OAuthStateRow> {
  const rows = await db.insert(oauthStates).values(values).returning();
  const row = rows[0];
  if (row === undefined) throw new Error('oauth state insert returned no row');
  return row;
}

/** Atomically marks an unexpired, unconsumed state as consumed and returns it. */
export async function consumeOAuthState(
  db: Database,
  state: string,
): Promise<OAuthStateRow | null> {
  const now = new Date();
  const rows = await db
    .update(oauthStates)
    .set({ consumedAt: now, updatedAt: now })
    .where(
      and(
        eq(oauthStates.state, state),
        isNull(oauthStates.consumedAt),
        gt(oauthStates.expiresAt, now),
      ),
    )
    .returning();
  return rows[0] ?? null;
}

export async function deleteExpiredOAuthStates(db: Database): Promise<number> {
  const rows = await db
    .delete(oauthStates)
    .where(lt(oauthStates.expiresAt, new Date()))
    .returning({ state: oauthStates.state });
  return rows.length;
}
