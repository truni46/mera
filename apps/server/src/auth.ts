import { createAuth } from '@mera/auth';
import { env, logger } from '@mera/config';
import { db } from './db/client';

export const auth = createAuth(db, {
  secret: env.auth.secret,
  baseUrl: env.auth.baseUrl,
  trustedOrigins: [env.frontendUrl, env.admin.frontendUrl],
  // No mail transport yet: the link is logged so the reset flow works locally.
  // Replace this with real delivery before serving production traffic.
  sendResetPassword: (email, url) => {
    if (env.appEnv === 'production') {
      logger.warn({ email }, 'password reset requested but no mail transport is configured');
      return;
    }
    logger.info({ email, url }, 'password reset link');
  },
});
