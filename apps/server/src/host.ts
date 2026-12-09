import { createServer, type Server } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { buildApi } from './api/app';

/** The Node host: a single Hono app serving every API surface. */
export function createHost(): Server {
  return createServer(getRequestListener(buildApi().fetch));
}
