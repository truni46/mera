import { z } from 'zod';
import { TRPCError, authedProcedure, router } from '@mera/trpc';
import {
  deleteMemory,
  getMemory,
  getMemorySettings,
  listMemories,
  listMemoryOperations,
  resolveMemoryOperation,
  updateMemory,
  updateMemorySettings,
} from '../../../services/memory';

const memoryId = z.object({ memoryId: z.string() });

const updateBody = memoryId.extend({
  title: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  details: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
});

/** Thin router for the memory capability: authorization + validation only. */
export const memoryRouter = router({
  list: authedProcedure.query(({ ctx }) => listMemories(ctx.db, ctx.user.id)),

  get: authedProcedure.input(memoryId).query(async ({ ctx, input }) => {
    const memory = await getMemory(ctx.db, ctx.user.id, input.memoryId);
    if (memory === null) throw new TRPCError({ code: 'NOT_FOUND', message: 'Memory not found' });
    return memory;
  }),

  update: authedProcedure.input(updateBody).mutation(async ({ ctx, input }) => {
    const { memoryId: id, ...fields } = input;
    const memory = await updateMemory(ctx.db, ctx.user.id, id, fields);
    if (memory === null) throw new TRPCError({ code: 'NOT_FOUND', message: 'Memory not found' });
    return memory;
  }),

  delete: authedProcedure.input(memoryId).mutation(async ({ ctx, input }) => {
    const deleted = await deleteMemory(ctx.db, ctx.user.id, input.memoryId);
    if (!deleted) throw new TRPCError({ code: 'NOT_FOUND', message: 'Memory not found' });
    return { success: true };
  }),

  settings: authedProcedure.query(({ ctx }) => getMemorySettings(ctx.db, ctx.user.id)),

  updateSettings: authedProcedure
    .input(z.object({ enabled: z.boolean() }))
    .mutation(({ ctx, input }) => updateMemorySettings(ctx.db, ctx.user.id, input)),

  operations: authedProcedure.query(({ ctx }) => listMemoryOperations(ctx.db, ctx.user.id)),

  resolveOperation: authedProcedure
    .input(z.object({ operationId: z.string(), decision: z.enum(['apply', 'reject']) }))
    .mutation(async ({ ctx, input }) => {
      const resolved = await resolveMemoryOperation(
        ctx.db,
        ctx.user.id,
        input.operationId,
        input.decision,
      );
      if (!resolved) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Operation not found' });
      }
      return { success: true };
    }),
});
