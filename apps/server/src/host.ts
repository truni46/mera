import { createServer, type Server } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { buildApp } from './app';
import { buildApi } from './api/app';

// Migration bridge: one Node server serving both. Requests for the new surfaces
// go to Hono; everything else (legacy Express, incl. `/api/v1/*`) to the old
// app. The Express branch is removed once Phase 5 ports the routers to tRPC.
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
