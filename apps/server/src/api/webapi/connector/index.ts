import { Hono } from 'hono';
import { env, logger } from '@mera/config';
import { ApiError } from '../../../common/errors';
import { db } from '../../../db/client';
import { handleNativeOAuthCallback } from '../../../services/connector';

/** OAuth redirect target shared by native and MCP connectors. */
export const connectorWebapi = new Hono();

function frontendUrl(path: string): URL {
  return new URL(path, `${env.frontendUrl.replace(/\/+$/, '')}/`);
}

connectorWebapi.get('/oauth/callback', async (c) => {
  const state = c.req.query('state') ?? undefined;
  const code = c.req.query('code') ?? undefined;
  const error = c.req.query('error') ?? undefined;
  try {
    const result = await handleNativeOAuthCallback(db, { state, code, error });
    const destination = frontendUrl(result.returnTo);
    destination.searchParams.set('connector', 'connected');
    destination.searchParams.set('connectorId', result.connectorId);
    return c.redirect(destination.toString());
  } catch (callbackError) {
    const message =
      callbackError instanceof ApiError
        ? callbackError.message
        : 'OAuth connection failed. Please try again.';
    logger.warn(
      { err: callbackError instanceof Error ? callbackError.message : 'unknown' },
      'connector OAuth callback failed',
    );
    const destination = frontendUrl('/settings');
    destination.searchParams.set('connector', 'error');
    destination.searchParams.set('connector_error', message);
    return c.redirect(destination.toString());
  }
});
