import { createAuthClient } from 'better-auth/react';

const AUTH_BASE_URL: string =
  import.meta.env.VITE_AUTH_URL || (typeof window === 'undefined' ? '' : window.location.origin);

export const authClient = createAuthClient({
  baseURL: AUTH_BASE_URL,
  fetchOptions: { credentials: 'include' },
});
