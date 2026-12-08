import { randomUUID } from 'node:crypto';
import { createMiddleware } from 'hono/factory';

declare module 'hono' {
  interface ContextVariableMap {
    requestId: string;
  }
}

// Attaches `x-request-id` (reusing the inbound one when present) for tracing.
export const requestId = () =>
  createMiddleware(async (c, next) => {
    const id = c.req.header('x-request-id') ?? randomUUID();
    c.set('requestId', id);
    c.header('x-request-id', id);
    await next();
  });
