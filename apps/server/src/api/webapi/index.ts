import { Hono } from 'hono';

/**
 * WebAPI — REST đặc thù không hợp tRPC: SSE chat streaming, upload/download file,
 * health, webhook. Hiện chỉ có health; các route thật thêm ở Phase 5.
 */
export const webapi = new Hono();

webapi.get('/health', (c) => c.json({ status: 'ok', surface: 'webapi' }));
