import { index, jsonb, pgTable, text } from 'drizzle-orm/pg-core';

import { timestamps, timestamptz } from './_helpers';

/** Lifecycle of a cached Official MCP Registry server entry. */
export const MARKETPLACE_SERVER_STATUSES = ['active', 'deprecated', 'removed'] as const;

/** Cached catalog row from the Official MCP Registry. */
export const marketplaceServers = pgTable(
  'marketplace_servers',
  {
    name: text('name').primaryKey(),
    version: text('version').notNull(),
    title: text('title'),
    description: text('description'),
    iconUrl: text('iconUrl'),
    homepage: text('homepage'),
    repoUrl: text('repoUrl'),
    remotes: jsonb('remotes').$type<unknown[]>().notNull().default([]),
    packages: jsonb('packages').$type<unknown[]>().notNull().default([]),
    categories: text('categories').array().notNull().default([]),
    status: text('status', { enum: MARKETPLACE_SERVER_STATUSES }).notNull().default('active'),
    registryUpdatedAt: timestamptz('registryUpdatedAt'),
    syncedAt: timestamptz('syncedAt').notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    index('marketplace_servers_status_idx').on(t.status),
    index('marketplace_servers_synced_at_idx').on(t.syncedAt),
  ],
);

export type MarketplaceServerItem = typeof marketplaceServers.$inferSelect;
export type NewMarketplaceServer = typeof marketplaceServers.$inferInsert;
