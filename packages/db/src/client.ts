import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import * as schema from './schemas';

/**
 * Creates a Drizzle client over a pg Pool. The caller owns the connection
 * string (read env once at the edge, e.g. in `@mera/config`), so nothing here
 * touches `process.env`.
 */
export function createDb(connectionString: string) {
  const pool = new Pool({ connectionString });
  return drizzle(pool, { schema });
}

/** Same Drizzle client over a caller-owned pool (e.g. one wrapped for tracing). */
export function createDbWithPool(pool: Pool) {
  return drizzle(pool, { schema });
}

export type Database = ReturnType<typeof createDb>;
