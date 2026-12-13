import { accounts, authSessions, users, verifications, type Database } from '@mera/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

export interface AuthOptions {
  secret?: string;
  baseUrl: string;
  trustedOrigins: string[];
  /**
   * Delivers the password-reset link. Kept as a callback so mail transport
   * lives in the app, not in this package.
   */
  sendResetPassword: (email: string, url: string) => Promise<void> | void;
}

/**
 * Better Auth over the shared schema. Model names map to our tables
 * (user → users, session → auth_sessions, …); Better Auth's `name`/`image`
 * fields map onto our `fullName`/`avatar` columns.
 */
export function createAuth(db: Database, options: AuthOptions) {
  return betterAuth({
    appName: 'Mera',
    baseURL: options.baseUrl,
    secret: options.secret,
    trustedOrigins: options.trustedOrigins,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: users,
        session: authSessions,
        account: accounts,
        verification: verifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      sendResetPassword: async ({ user, url }) => {
        await options.sendResetPassword(user.email, url);
      },
    },
    user: {
      fields: { image: 'avatar', name: 'fullName' },
      additionalFields: {
        username: { type: 'string', required: false },
        role: { type: 'string', required: false },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

// Re-exported so apps don't need a direct `better-auth` dependency.
export { fromNodeHeaders } from 'better-auth/node';
