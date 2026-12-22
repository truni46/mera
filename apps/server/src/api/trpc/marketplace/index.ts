import { z } from 'zod';
import { TRPCError, authedProcedure, router } from '@mera/trpc';
import {
  installMarketplaceServer,
  listMarketplaceServersForUser,
  syncMarketplace,
} from '../../../services/marketplace';
import { ApiError } from '../../../common/errors';

function mapAppError(error: unknown): never {
  if (error instanceof ApiError) {
    const code =
      error.status === 404
        ? 'NOT_FOUND'
        : error.status === 401
          ? 'UNAUTHORIZED'
          : error.status === 403
            ? 'FORBIDDEN'
            : error.status >= 400 && error.status < 500
              ? 'BAD_REQUEST'
              : error.status === 502
                ? 'BAD_GATEWAY'
                : 'INTERNAL_SERVER_ERROR';
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  throw error;
}

/** Thin router for the MCP marketplace capability. */
export const marketplaceRouter = router({
  list: authedProcedure
    .input(
      z
        .object({
          query: z.string().optional(),
          category: z.string().optional(),
          limit: z.number().int().min(1).max(200).optional(),
          offset: z.number().int().min(0).optional(),
        })
        .optional(),
    )
    .query(({ ctx, input }) => listMarketplaceServersForUser(ctx.db, input ?? {})),

  refresh: authedProcedure
    .mutation(({ ctx }) => syncMarketplace(ctx.db).catch(mapAppError)),

  install: authedProcedure
    .input(
      z.object({
        name: z.string().min(1),
        auth: z.enum(['none', 'oauth']).optional(),
        remoteUrl: z.string().optional(),
        headers: z.record(z.string(), z.string()).optional(),
        command: z.string().min(1).optional(),
        args: z.array(z.string()).optional(),
        env: z.record(z.string(), z.string()).optional(),
        returnTo: z.string().optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      installMarketplaceServer(ctx.db, ctx.user.id, input).catch(mapAppError),
    ),
});
