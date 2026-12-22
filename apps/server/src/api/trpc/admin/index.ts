import { z } from 'zod';
import { TRPCError, authedProcedure, router } from '@mera/trpc';
import { ApiError } from '../../../common/errors';
import {
  createAdminAgent,
  deleteAdminAgent,
  ensureAdminSettingsLoaded,
  getAdminOverview,
  getObservabilitySnapshot,
  isAdminUser,
  listAdminAgents,
  listAdminAgentToolOptions,
  listAdminSettings,
  resetAdminSettings,
  updateAdminAgent,
  updateAdminSettings,
} from '../../../services/admin';

function mapAppError(error: unknown): never {
  if (error instanceof ApiError) {
    throw new TRPCError({
      code:
        error.status === 404
          ? 'NOT_FOUND'
          : error.status === 403
            ? 'FORBIDDEN'
            : error.status >= 400 && error.status < 500
              ? 'BAD_REQUEST'
              : 'INTERNAL_SERVER_ERROR',
      message: error.message,
      cause: error,
    });
  }
  throw error;
}

/** Requires an authenticated admin (users.role = admin or email in ADMIN_EMAILS). */
const adminProcedure = authedProcedure.use(({ ctx, next }) => {
  if (!isAdminUser(ctx.user)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Admin access required' });
  }
  return next({ ctx });
});

const settingsRouter = router({
  list: adminProcedure.query(async ({ ctx }) => {
    await ensureAdminSettingsLoaded(ctx.db);
    return listAdminSettings();
  }),

  update: adminProcedure
    .input(z.object({ values: z.record(z.string(), z.unknown()) }))
    .mutation(({ ctx, input }) =>
      updateAdminSettings(ctx.db, ctx.user.id, input.values).catch(mapAppError),
    ),

  reset: adminProcedure
    .input(z.object({ keys: z.array(z.string().min(1)).min(1) }))
    .mutation(({ ctx, input }) =>
      resetAdminSettings(ctx.db, input.keys).catch(mapAppError),
    ),
});

const agentFields = {
  name: z.string().min(1),
  description: z.string().optional(),
  instructions: z.string().optional(),
  tools: z.array(z.string()).optional(),
};

const agentsRouter = router({
  list: adminProcedure.query(({ ctx }) => listAdminAgents(ctx.db, ctx.user.id)),

  tools: adminProcedure.query(({ ctx }) => listAdminAgentToolOptions(ctx.db)),

  create: adminProcedure
    .input(z.object(agentFields))
    .mutation(({ ctx, input }) => createAdminAgent(ctx.db, ctx.user.id, input).catch(mapAppError)),

  update: adminProcedure
    .input(
      z.object({
        agentId: z.string().min(1),
        name: z.string().min(1).optional(),
        description: z.string().optional(),
        instructions: z.string().optional(),
        tools: z.array(z.string()).optional(),
      }),
    )
    .mutation(({ ctx, input }) => {
      const { agentId, ...patch } = input;
      return updateAdminAgent(ctx.db, agentId, patch).catch(mapAppError);
    }),

  delete: adminProcedure
    .input(z.object({ agentId: z.string().min(1) }))
    .mutation(({ ctx, input }) => deleteAdminAgent(ctx.db, input.agentId).catch(mapAppError)),
});

/** Admin console API: access check, overview stats, shared agents, settings and observability. */
export const adminRouter = router({
  me: authedProcedure.query(({ ctx }) => ({
    isAdmin: isAdminUser(ctx.user),
    email: ctx.user.email,
    role: ctx.user.role,
  })),

  overview: adminProcedure.query(({ ctx }) => getAdminOverview(ctx.db)),

  observability: adminProcedure.query(({ ctx }) => getObservabilitySnapshot(ctx.db)),

  agents: agentsRouter,

  settings: settingsRouter,
});
