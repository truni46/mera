import { createServer, type Server } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { buildApp } from './app';
import { buildApi } from './api/app';

/**
 * Giai đoạn chuyển tiếp: một Node server phục vụ cả hai.
 * - Bề mặt mới (`/trpc`, `/webapi`, `/api/auth/*`) → Hono.
 * - Còn lại (Express legacy, gồm `/api/v1/*`) → app Express cũ.
 * Khi Phase 5 port xong router sang tRPC, nhánh Express được gỡ.
 */
const API_OWNED_PREFIXES = ['/trpc', '/webapi', '/api/auth'];

function isApiOwned(url: string): boolean {
  const path = url.split('?')[0] ?? '/';
  return API_OWNED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function createHost(): Server {
  const legacy = buildApp();
  const apiListener = getRequestListener(buildApi().fetch);

  return createServer((req, res) => {
    if (isApiOwned(req.url ?? '/')) apiListener(req, res);
    else legacy(req, res);
  });
}
