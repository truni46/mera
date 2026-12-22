import { z } from 'zod';
import { TRPCError, authedProcedure, router } from '@mera/trpc';
import { TOOL_PERMISSIONS } from '@mera/db';
import {
  disconnectConnector,
  installMcpConnector,
  listConnectorCatalog,
  listConnectorToolsForConnector,
  listConnectors,
  listOAuthClientSummaries,
  removeConnector,
  removeOAuthClient,
  saveOAuthClient,
  setConnectorEnabled,
  startMcpOAuth,
  startNativeConnectorAuth,
  syncConnectorTools,
  toSummary,
  updateConnectorToolPermission,
} from '../../../services/connector';
import { ApiError } from '../../../common/errors';

const provider = z.enum(['google', 'atlassian']);
const permission = z.enum(TOOL_PERMISSIONS);
const connectorId = z.object({ connectorId: z.string().min(1) });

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
              : 'INTERNAL_SERVER_ERROR';
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  throw error;
}

/** Thin router for the connector capability: authorization + validation only. */
export const connectorRouter = router({
  catalog: authedProcedure.query(() => listConnectorCatalog()),

  list: authedProcedure.query(({ ctx }) => listConnectors(ctx.db, ctx.user.id)),

  oauthClients: authedProcedure.query(({ ctx }) => listOAuthClientSummaries(ctx.db, ctx.user.id)),

  saveOAuthClient: authedProcedure
    .input(
      z.object({
        provider,
        clientId: z.string().min(1),
        clientSecret: z.string().min(1),
      }),
    )
    .mutation(({ ctx, input }) => saveOAuthClient(ctx.db, ctx.user.id, input).catch(mapAppError)),

  removeOAuthClient: authedProcedure
    .input(z.object({ provider }))
    .mutation(async ({ ctx, input }) => ({
      success: await removeOAuthClient(ctx.db, ctx.user.id, input.provider),
    })),

  startAuth: authedProcedure
    .input(
      z.object({
        catalogId: z.string().min(1),
        services: z.array(z.string()).optional(),
        returnTo: z.string().optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      startNativeConnectorAuth(ctx.db, ctx.user.id, input).catch(mapAppError),
    ),

  installMcp: authedProcedure
    .input(
      z.object({
        name: z.string().min(1).optional(),
        identifier: z.string().min(1).optional(),
        transport: z.enum(['http', 'stdio']),
        url: z.string().min(1).optional(),
        headers: z.record(z.string(), z.string()).optional(),
        command: z.string().min(1).optional(),
        args: z.array(z.string()).optional(),
        env: z.record(z.string(), z.string()).optional(),
        cwd: z.string().optional(),
        auth: z.enum(['none', 'oauth']).optional(),
        marketplaceName: z.string().optional(),
        returnTo: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const installed = await installMcpConnector(ctx.db, ctx.user.id, input).catch(mapAppError);
      return {
        connector: toSummary(installed.connector),
        ...(installed.authorizationUrl === undefined
          ? {}
          : { authorizationUrl: installed.authorizationUrl }),
      };
    }),

  startMcpAuth: authedProcedure
    .input(connectorId.extend({ returnTo: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const started = await startMcpOAuth(
        ctx.db,
        ctx.user.id,
        input.connectorId,
        input.returnTo,
      ).catch(mapAppError);
      return {
        connector: toSummary(started.connector),
        authorizationUrl: started.authorizationUrl,
      };
    }),

  tools: authedProcedure
    .input(connectorId)
    .query(({ ctx, input }) =>
      listConnectorToolsForConnector(ctx.db, ctx.user.id, input.connectorId).catch(mapAppError),
    ),

  updateToolPermission: authedProcedure
    .input(connectorId.extend({ toolName: z.string().min(1), permission }))
    .mutation(async ({ ctx, input }) => {
      const updated = await updateConnectorToolPermission(
        ctx.db,
        ctx.user.id,
        input.connectorId,
        input.toolName,
        input.permission,
      ).catch(mapAppError);
      if (updated === null) throw new TRPCError({ code: 'NOT_FOUND', message: 'Tool not found' });
      return updated;
    }),

  setEnabled: authedProcedure
    .input(connectorId.extend({ enabled: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const updated = await setConnectorEnabled(
        ctx.db,
        ctx.user.id,
        input.connectorId,
        input.enabled,
      );
      if (updated === null) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Connector not found' });
      }
      return updated;
    }),

  sync: authedProcedure
    .input(connectorId)
    .mutation(({ ctx, input }) =>
      syncConnectorTools(ctx.db, input.connectorId).catch(mapAppError),
    ),

  disconnect: authedProcedure
    .input(connectorId)
    .mutation(async ({ ctx, input }) => {
      const disconnected = await disconnectConnector(ctx.db, ctx.user.id, input.connectorId);
      if (!disconnected) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Connector not found' });
      }
      return { success: true };
    }),

  remove: authedProcedure
    .input(connectorId)
    .mutation(async ({ ctx, input }) => {
      const removed = await removeConnector(ctx.db, ctx.user.id, input.connectorId);
      if (!removed) throw new TRPCError({ code: 'NOT_FOUND', message: 'Connector not found' });
      return { success: true };
    }),
});
