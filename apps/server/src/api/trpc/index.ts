import { trpcServer } from '@hono/trpc-server';
import { Hono } from 'hono';
import { createContext } from './context';
import { appRouter } from './router';

// Mounts the tRPC router over the fetch adapter. Capability routers live in
// `./<cap>/` and merge into the root router (`./router.ts`).
export const trpc = new Hono();

trpc.all('/*', trpcServer({ router: appRouter, createContext, endpoint: '/trpc' }));
