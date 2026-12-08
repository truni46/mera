import { Hono } from 'hono';
import { auth } from '../auth';

// Better Auth handler — cross-cutting infra, not a capability.
export const authApi = new Hono();

authApi.all('/*', (c) => auth.handler(c.req.raw));
