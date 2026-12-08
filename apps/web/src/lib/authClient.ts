import { createAuthClient } from 'better-auth/react';

// The auth server origin (Better Auth's default basePath is `/api/auth`).
const AUTH_BASE_URL: string = import.meta.env.VITE_AUTH_URL || 'http://localhost:3001';

export const authClient = createAuthClient({
  baseURL: AUTH_BASE_URL,
  fetchOptions: { credentials: 'include' },
});
