import type { Database } from '@mera/db';
import type { User } from '@mera/types';

/**
 * What every tRPC procedure receives. `user` is null until `authedProcedure`
 * resolves it; `db` is injected so services stay free of edge concerns.
 */
export type Context = {
  db: Database;
  user: User | null;
};
