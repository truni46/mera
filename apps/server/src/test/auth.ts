import { vi } from 'vitest';
import { auth } from '../auth';

/**
 * Stubs Better Auth session resolution: a request carrying an `Authorization`
 * header is authenticated as `userId`; a request without one is unauthenticated.
 */
export function mockSession(userId = 'user-1'): void {
  const session = {
    session: { id: 'session-1' },
    user: {
      id: userId,
      email: `${userId}@mera.app`,
      name: 'Demo User',
      username: userId,
      role: 'user',
    },
  };

  vi.mocked(auth.api.getSession).mockImplementation((async (options: { headers: Headers }) =>
    options.headers.get('authorization') ? session : null) as never);
}
