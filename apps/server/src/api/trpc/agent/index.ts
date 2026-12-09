import { z } from 'zod';
import { TRPCError, authedProcedure, router } from '@mera/trpc';
import {
  createAgent,
  deleteAgent,
  getAgent,
  listAgents,
  updateAgent,
} from '../../../services/agent';

const createBody = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  instructions: z.string().optional(),
  provider: z.string().min(1),
  model: z.string().min(1),
  modelParameters: z.record(z.string(), z.unknown()).optional(),
  tools: z.array(z.string()).optional(),
  accessLevel: z.number().int().optional(),
  recursionLimit: z.number().int().positive().optional(),
  memoryEnabled: z.boolean().optional(),
});

const agentId = z.object({ agentId: z.string() });

/** Thin router for the agent capability: authorization + validation only. */
export const agentRouter = router({
  list: authedProcedure.query(({ ctx }) => listAgents(ctx.db, ctx.user.id)),

  get: authedProcedure.input(agentId).query(async ({ ctx, input }) => {
    const agent = await getAgent(ctx.db, input.agentId, ctx.user.id);
    if (agent === null) throw new TRPCError({ code: 'NOT_FOUND', message: 'Agent not found' });
    return agent;
  }),

  create: authedProcedure
    .input(createBody)
    .mutation(({ ctx, input }) => createAgent(ctx.db, ctx.user.id, input)),

  update: authedProcedure
    .input(createBody.partial().extend({ agentId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { agentId: id, ...fields } = input;
      const updated = await updateAgent(ctx.db, id, ctx.user.id, fields);
      if (updated === null) throw new TRPCError({ code: 'NOT_FOUND', message: 'Agent not found' });
      return updated;
    }),

  delete: authedProcedure.input(agentId).mutation(async ({ ctx, input }) => {
    const deleted = await deleteAgent(ctx.db, input.agentId, ctx.user.id);
    if (!deleted) throw new TRPCError({ code: 'NOT_FOUND', message: 'Agent not found' });
    return { success: true };
  }),
});
