import { randomUUID } from 'node:crypto';
import { createMiddleware } from 'hono/factory';

declare module 'hono' {
  interface ContextVariableMap {
    requestId: string;
  }
}

/** Gắn `x-request-id` (dùng lại từ client nếu có) để log/trace xuyên suốt. */
export const requestId = () =>
  createMiddleware(async (c, next) => {
    const id = c.req.header('x-request-id') ?? randomUUID();
    c.set('requestId', id);
    c.header('x-request-id', id);
    await next();
  });
