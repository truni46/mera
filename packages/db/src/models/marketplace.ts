import { and, asc, count, eq, ilike, notInArray, or, sql, type SQL } from 'drizzle-orm';

import type { Database } from '../client';
import {
  marketplaceServers,
  type NewMarketplaceServer,
} from '../schemas/marketplace';

export type MarketplaceServerRow = typeof marketplaceServers.$inferSelect;

export interface MarketplaceServerInput extends NewMarketplaceServer {
  name: string;
  version: string;
}

export interface ListMarketplaceServersOptions {
  query?: string;
  category?: string;
  limit?: number;
  offset?: number;
}

/** Upserts registry entries by `name`, refreshing every manifest field. */
export async function upsertMarketplaceServers(
  db: Database,
  entries: NewMarketplaceServer[],
): Promise<MarketplaceServerRow[]> {
  if (entries.length === 0) return [];

  const now = new Date();
  const rows = entries.map((entry) => ({
    ...entry,
    syncedAt: entry.syncedAt ?? now,
    remotes: entry.remotes ?? [],
    packages: entry.packages ?? [],
    categories: entry.categories ?? [],
    status: entry.status ?? ('active' as const),
  }));

  return db
    .insert(marketplaceServers)
    .values(rows)
    .onConflictDoUpdate({
      target: marketplaceServers.name,
      set: {
        version: sql`excluded."version"`,
        title: sql`excluded."title"`,
        description: sql`excluded."description"`,
        iconUrl: sql`excluded."iconUrl"`,
        homepage: sql`excluded."homepage"`,
        repoUrl: sql`excluded."repoUrl"`,
        remotes: sql`excluded."remotes"`,
        packages: sql`excluded."packages"`,
        categories: sql`excluded."categories"`,
        status: sql`excluded."status"`,
        registryUpdatedAt: sql`excluded."registryUpdatedAt"`,
        syncedAt: sql`excluded."syncedAt"`,
        updatedAt: now,
      },
    })
    .returning();
}

/** Local search over cached servers, ordered by display title then name. */
export async function listMarketplaceServers(
  db: Database,
  options: ListMarketplaceServersOptions = {},
): Promise<MarketplaceServerRow[]> {
  const conditions: SQL[] = [];

  const query = options.query?.trim();
  if (query !== undefined && query.length > 0) {
    const pattern = `%${query}%`;
    const matches = or(
      ilike(marketplaceServers.name, pattern),
      ilike(marketplaceServers.title, pattern),
      ilike(marketplaceServers.description, pattern),
    );
    if (matches !== undefined) conditions.push(matches);
  }

  if (options.category !== undefined && options.category.length > 0) {
    conditions.push(sql`${marketplaceServers.categories} @> ARRAY[${options.category}]::text[]`);
  }

  let statement = db
    .select()
    .from(marketplaceServers)
    .where(conditions.length === 0 ? undefined : and(...conditions))
    .orderBy(
      sql`lower(coalesce(${marketplaceServers.title}, ${marketplaceServers.name})) asc`,
      asc(marketplaceServers.name),
    )
    .$dynamic();

  if (options.limit !== undefined) statement = statement.limit(options.limit);
  if (options.offset !== undefined) statement = statement.offset(options.offset);

  return statement;
}

export async function findMarketplaceServer(
  db: Database,
  name: string,
): Promise<MarketplaceServerRow | null> {
  const rows = await db
    .select()
    .from(marketplaceServers)
    .where(eq(marketplaceServers.name, name))
    .limit(1);
  return rows[0] ?? null;
}

/** Deletes entries that disappeared from the registry snapshot. */
export async function deleteMissingMarketplaceServers(
  db: Database,
  keepNames: string[],
): Promise<number> {
  const rows =
    keepNames.length === 0
      ? await db.delete(marketplaceServers).returning({ name: marketplaceServers.name })
      : await db
          .delete(marketplaceServers)
          .where(notInArray(marketplaceServers.name, keepNames))
          .returning({ name: marketplaceServers.name });
  return rows.length;
}

export async function countMarketplaceServers(db: Database): Promise<number> {
  const rows = await db.select({ value: count() }).from(marketplaceServers);
  return Number(rows[0]?.value ?? 0);
}
