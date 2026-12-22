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

export type BackgroundJobName = 'marketplaceSync' | 'tokenRefresh' | 'maintenance';

export interface BackgroundJobStatus {
  name: BackgroundJobName;
  label: string;
  running: boolean;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastSummary: string | null;
  durationMs: number | null;
}

const JOB_LABELS: Record<BackgroundJobName, string> = {
  marketplaceSync: 'Marketplace sync',
  tokenRefresh: 'Connector token refresh',
  maintenance: 'Maintenance cleanup',
};

const jobStatuses: Record<BackgroundJobName, BackgroundJobStatus> = {
  marketplaceSync: freshJobStatus('marketplaceSync'),
  tokenRefresh: freshJobStatus('tokenRefresh'),
  maintenance: freshJobStatus('maintenance'),
};

function freshJobStatus(name: BackgroundJobName): BackgroundJobStatus {
  return {
    name,
    label: JOB_LABELS[name],
    running: false,
    lastStartedAt: null,
    lastFinishedAt: null,
    lastSuccessAt: null,
    lastError: null,
    lastSummary: null,
    durationMs: null,
  };
}

export function getBackgroundJobStatuses(): BackgroundJobStatus[] {
  return Object.values(jobStatuses).map((status) => ({ ...status }));
}

async function runTracked(
  name: BackgroundJobName,
  task: () => Promise<string | void>,
  failureMessage: string,
): Promise<void> {
  const status = jobStatuses[name];
  const started = Date.now();
  status.running = true;
  status.lastStartedAt = new Date(started).toISOString();
  status.lastError = null;
  try {
    const summary = await task();
    const finished = Date.now();
    status.running = false;
    status.lastFinishedAt = new Date(finished).toISOString();
    status.lastSuccessAt = status.lastFinishedAt;
    status.durationMs = finished - started;
    status.lastSummary = typeof summary === 'string' ? summary : null;
  } catch (error) {
    const finished = Date.now();
    const message = error instanceof Error ? error.message : 'unknown';
    status.running = false;
    status.lastFinishedAt = new Date(finished).toISOString();
    status.durationMs = finished - started;
    status.lastError = message;
    logger.warn({ job: name, err: message }, failureMessage);
  }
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

function runMarketplaceSync(db: Database, options: BackgroundJobsOptions): Promise<void> {
  return runTracked(
    'marketplaceSync',
    async () => {
      const result = await syncMarketplace(db, {
        ...(options.marketplaceSource === undefined ? {} : { source: options.marketplaceSource }),
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      });
      return `synced=${result.synced} removed=${result.removed}`;
    },
    'background marketplace sync failed',
  );
}

function runTokenRefresh(db: Database): Promise<void> {
  return runTracked(
    'tokenRefresh',
    async () => {
      const result = await refreshExpiringConnectorTokens(db);
      return `checked=${result.checked} refreshed=${result.refreshed} failed=${result.failed}`;
    },
    'background token refresh job failed',
  );
}

function runMaintenanceJob(db: Database): Promise<void> {
  return runTracked(
    'maintenance',
    async () => {
      const result = await runMaintenance(db);
      return `expiredRuns=${result.expiredRuns} expiredOAuthStates=${result.expiredOAuthStates} evictedMcpSessions=${result.evictedMcpSessions}`;
    },
    'background maintenance job failed',
  );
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
    await runTokenRefresh(db);
    await runMaintenanceJob(db);
  };

  if (!options.manual) {
    if (env.mcp.syncOnStartup) {
      void runMarketplaceSync(db, options);
    } else {
      void runOnce();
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
      void runTokenRefresh(db);
    }, TOKEN_REFRESH_INTERVAL_MS);
    tokenTimer.unref();
    timers.push(tokenTimer);

    const maintenanceTimer = setInterval(() => {
      if (stopped) return;
      void runMaintenanceJob(db);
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
