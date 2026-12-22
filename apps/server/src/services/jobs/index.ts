import { env, logger } from '@mera/config';
import {
  deleteExpiredAgentRuns,
  deleteExpiredOAuthStates,
  listNativeConnectorsNeedingRefresh,
  type Database,
} from '@mera/db';
import { ensureFreshToken, mcpManager } from '../connector';
import { syncMarketplace, type MarketplaceRegistrySource } from '../marketplace';

const TOKEN_REFRESH_INTERVAL_MS = 60_000;
const TOKEN_REFRESH_WINDOW_MS = 120_000;
const MAINTENANCE_INTERVAL_MS = 15 * 60_000;

export interface TokenRefreshSummary {
  checked: number;
  refreshed: number;
  failed: number;
}

/** Refreshes native connector tokens that are about to expire. */
export async function refreshExpiringConnectorTokens(
  db: Database,
  options: { fetch?: typeof fetch; now?: () => number } = {},
): Promise<TokenRefreshSummary> {
  const now = options.now?.() ?? Date.now();
  const rows = await listNativeConnectorsNeedingRefresh(
    db,
    new Date(now + TOKEN_REFRESH_WINDOW_MS),
  );
  let refreshed = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await ensureFreshToken(
        db,
        row,
        options.fetch === undefined ? {} : { fetchImpl: options.fetch },
      );
      refreshed += 1;
    } catch (error) {
      failed += 1;
      logger.warn(
        { connectorId: row.id, provider: row.identifier, err: error instanceof Error ? error.message : 'unknown' },
        'background token refresh failed',
      );
    }
  }
  if (rows.length > 0) {
    logger.info({ checked: rows.length, refreshed, failed }, 'connector token refresh job finished');
  }
  return { checked: rows.length, refreshed, failed };
}

export interface MaintenanceSummary {
  expiredRuns: number;
  expiredOAuthStates: number;
  evictedMcpSessions: number;
}

/** Cleans expired approval runs / OAuth states and idle MCP sessions. */
export async function runMaintenance(db: Database): Promise<MaintenanceSummary> {
  const [expiredRuns, expiredOAuthStates, evictedMcpSessions] = await Promise.all([
    deleteExpiredAgentRuns(db),
    deleteExpiredOAuthStates(db),
    mcpManager.evictIdle(),
  ]);
  if (expiredRuns > 0 || expiredOAuthStates > 0 || evictedMcpSessions > 0) {
    logger.info(
      { expiredRuns, expiredOAuthStates, evictedMcpSessions },
      'maintenance job finished',
    );
  }
  return { expiredRuns, expiredOAuthStates, evictedMcpSessions };
}

export interface BackgroundJobsOptions {
  /** Swap the marketplace source in tests. */
  marketplaceSource?: MarketplaceRegistrySource;
  fetch?: typeof fetch;
  /** Disable timers in tests and drive `runOnce` manually. */
  manual?: boolean;
}

export interface BackgroundJobsHandle {
  runOnce(): Promise<void>;
  stop(): void;
}

async function runMarketplaceSync(
  db: Database,
  options: BackgroundJobsOptions,
): Promise<void> {
  try {
    await syncMarketplace(db, {
      ...(options.marketplaceSource === undefined ? {} : { source: options.marketplaceSource }),
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : 'unknown' },
      'background marketplace sync failed',
    );
  }
}

/**
 * Starts periodic maintenance jobs: marketplace sync, token refresh and
 * expiry cleanup. Failures are logged and never crash the server.
 */
export function startBackgroundJobs(
  db: Database,
  options: BackgroundJobsOptions = {},
): BackgroundJobsHandle {
  let stopped = false;
  const timers: ReturnType<typeof setInterval>[] = [];

  const runOnce = async (): Promise<void> => {
    await runMarketplaceSync(db, options);
    await refreshExpiringConnectorTokens(db).catch((error: unknown) => {
      logger.warn(
        { err: error instanceof Error ? error.message : 'unknown' },
        'background token refresh job failed',
      );
    });
    await runMaintenance(db).catch((error: unknown) => {
      logger.warn(
        { err: error instanceof Error ? error.message : 'unknown' },
        'background maintenance job failed',
      );
    });
  };

  if (!options.manual) {
    if (env.mcp.syncOnStartup) {
      void runMarketplaceSync(db, options);
    } else {
      void runOnce().catch((error: unknown) => {
        logger.warn(
          { err: error instanceof Error ? error.message : 'unknown' },
          'background startup jobs failed',
        );
      });
    }
    if (env.mcp.syncIntervalHours > 0) {
      const timer = setInterval(() => {
        if (!stopped) void runMarketplaceSync(db, options);
      }, env.mcp.syncIntervalHours * 3_600_000);
      timer.unref();
      timers.push(timer);
    }
    const tokenTimer = setInterval(() => {
      if (stopped) return;
      void refreshExpiringConnectorTokens(db).catch((error: unknown) => {
        logger.warn(
          { err: error instanceof Error ? error.message : 'unknown' },
          'background token refresh job failed',
        );
      });
    }, TOKEN_REFRESH_INTERVAL_MS);
    tokenTimer.unref();
    timers.push(tokenTimer);

    const maintenanceTimer = setInterval(() => {
      if (stopped) return;
      void runMaintenance(db).catch((error: unknown) => {
        logger.warn(
          { err: error instanceof Error ? error.message : 'unknown' },
          'background maintenance job failed',
        );
      });
    }, MAINTENANCE_INTERVAL_MS);
    maintenanceTimer.unref();
    timers.push(maintenanceTimer);
  }

  return {
    runOnce,
    stop(): void {
      stopped = true;
      for (const timer of timers) clearInterval(timer);
      timers.length = 0;
    },
  };
}
