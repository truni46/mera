import { createAuth } from '@mera/auth';
import { env } from '@mera/config';
import { db } from './db/client';

export const auth = createAuth(db, {
  secret: env.auth.secret,
  baseUrl: env.auth.baseUrl,
  trustedOrigins: [env.frontendUrl],
});
