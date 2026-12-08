import { env } from '@mera/config';
import { createDb } from '@mera/db';

const connectionString =
  `postgresql://${env.db.user}:${encodeURIComponent(env.db.password)}` +
  `@${env.db.host}:${env.db.port}/${env.db.name}`;

export const db = createDb(connectionString);
