import { asc, inArray, sql } from 'drizzle-orm';

import type { Database } from '../client';
import { systemSettings, type NewSystemSetting } from '../schemas/systemSetting';

export type SystemSettingRow = typeof systemSettings.$inferSelect;

export async function listSystemSettings(db: Database): Promise<SystemSettingRow[]> {
  return db.select().from(systemSettings).orderBy(asc(systemSettings.key));
}

/** Inserts or updates a setting and refreshes its metadata. */
export async function upsertSystemSetting(
  db: Database,
  values: NewSystemSetting,
): Promise<SystemSettingRow> {
  const rows = await db
    .insert(systemSettings)
    .values(values)
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: {
        value: values.value,
        secret: values.secret ?? false,
        updatedBy: values.updatedBy ?? null,
        updatedAt: new Date(),
      },
    })
    .returning();
  const row = rows[0];
  if (row === undefined) throw new Error('system setting upsert returned no row');
  return row;
}

export async function deleteSystemSettings(db: Database, keys: string[]): Promise<number> {
  if (keys.length === 0) return 0;
  const rows = await db
    .delete(systemSettings)
    .where(inArray(systemSettings.key, keys))
    .returning({ key: systemSettings.key });
  return rows.length;
}

export async function pingDatabase(db: Database): Promise<void> {
  await db.execute(sql`select 1`);
}
