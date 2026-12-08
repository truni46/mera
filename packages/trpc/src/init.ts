import { initTRPC } from '@trpc/server';
import superjson from 'superjson';
import type { Context } from './context';

// One `initTRPC` call for the whole server. `superjson` keeps Date/Map/Set intact
// across the wire; routers import the builders below instead of calling initTRPC.
const t = initTRPC.context<Context>().create({ transformer: superjson });

export const router = t.router;
export const publicProcedure = t.procedure;
