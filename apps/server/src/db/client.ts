import { Pool, type PoolClient } from 'pg';
import { env } from '@mera/config';
import { createDbWithPool } from '@mera/db';
import { withDbSpan } from '@mera/observability';

const connectionString =
  `postgresql://${env.db.user}:${encodeURIComponent(env.db.password)}` +
  `@${env.db.host}:${env.db.port}/${env.db.name}`;

function queryText(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input !== null && typeof input === 'object') {
    const text = (input as { text?: unknown }).text;
    if (typeof text === 'string') return text;
  }
  return '';
}

const OPERATION_PATTERN =
  /^\s*(select|insert|update|delete|with|create|alter|drop|truncate|begin|commit|rollback)\b/i;

function operationFor(args: unknown[]): string {
  const match = OPERATION_PATTERN.exec(queryText(args[0]));
  if (match?.[1] === undefined) return 'QUERY';
  return match[1].toUpperCase();
}

const tracedClients = new WeakSet<PoolClient>();

/** Wraps a pg client once so every query gets a metadata-only span. */
function tracedClient(client: PoolClient): PoolClient {
  if (tracedClients.has(client)) return client;
  tracedClients.add(client);

  const originalQuery = client.query.bind(client);
  client.query = ((...args: unknown[]) =>
    withDbSpan(operationFor(args), env.db.name, () =>
      (originalQuery as (...queryArgs: unknown[]) => Promise<unknown>)(...args),
    )) as PoolClient['query'];
  return client;
}

function tracedPool(pool: Pool): Pool {
  const originalQuery = pool.query.bind(pool);
  pool.query = ((...args: unknown[]) =>
    withDbSpan(operationFor(args), env.db.name, () =>
      (originalQuery as (...queryArgs: unknown[]) => Promise<unknown>)(...args),
    )) as Pool['query'];

  const originalConnect = pool.connect.bind(pool);
  pool.connect = ((...args: unknown[]) => {
    const callback = args[0];
    if (typeof callback === 'function') {
      return (originalConnect as (cb: (...cbArgs: unknown[]) => void) => void)(
        (...cbArgs: unknown[]) => {
          const client = cbArgs[1];
          if (client !== undefined && client !== null) {
            cbArgs[1] = tracedClient(client as PoolClient);
          }
          (callback as (...cbArgs: unknown[]) => void)(...cbArgs);
        },
      );
    }

    const result = (originalConnect as (...connectArgs: unknown[]) => unknown)(...args);
    if (result instanceof Promise) {
      return result.then((client) => tracedClient(client as PoolClient));
    }
    return tracedClient(result as PoolClient);
  }) as Pool['connect'];

  return pool;
}

export const db = createDbWithPool(tracedPool(new Pool({ connectionString })));
