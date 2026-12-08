import { sql } from 'drizzle-orm';
import { logger } from '@mera/config';
import { db } from '../../db/client';

export async function checkDatabase(): Promise<boolean> {
  try {
    await db.execute(sql`select 1`);
    return true;
  } catch (error) {
    logger.error({ err: error }, 'database health check failed');
    return false;
  }
}
