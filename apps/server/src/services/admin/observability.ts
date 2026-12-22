import { env, logger } from '@mera/config';
import { pingDatabase, type Database } from '@mera/db';
import { getRequestMetricsSnapshot } from '../../common/metrics';
import { getBackgroundJobStatuses } from '../jobs';

export async function getObservabilitySnapshot(db: Database) {
  const started = performance.now();
  let databaseStatus: 'ok' | 'error' = 'ok';
  let databaseError: string | null = null;
  try {
    await pingDatabase(db);
  } catch (error) {
    databaseStatus = 'error';
    databaseError = error instanceof Error ? error.message : 'database ping failed';
    logger.warn({ err: databaseError }, 'admin observability database ping failed');
  }
  const databaseLatencyMs = Number((performance.now() - started).toFixed(2));

  const memory = process.memoryUsage();
  const cpu = process.cpuUsage();
  const uptimeSeconds = Math.floor(process.uptime());

  return {
    generatedAt: new Date().toISOString(),
    process: {
      pid: process.pid,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      uptimeSeconds,
      startedAt: new Date(Date.now() - uptimeSeconds * 1000).toISOString(),
      memory: {
        rss: memory.rss,
        heapTotal: memory.heapTotal,
        heapUsed: memory.heapUsed,
        external: memory.external,
      },
      cpu: {
        userMs: Number((cpu.user / 1000).toFixed(2)),
        systemMs: Number((cpu.system / 1000).toFixed(2)),
      },
    },
    runtime: {
      appEnv: env.appEnv,
      host: env.host,
      port: env.port,
      adminEmailsConfigured: env.admin.emails.length,
    },
    database: {
      status: databaseStatus,
      latencyMs: databaseLatencyMs,
      error: databaseError,
    },
    requests: getRequestMetricsSnapshot(),
    jobs: getBackgroundJobStatuses(),
    telemetry: {
      enabled: env.observability.enabled,
      service: {
        name: env.observability.service.name,
        version: env.observability.service.version,
        environment: env.observability.service.environment,
      },
      signals: { ...env.observability.signals },
      endpoints: { ...env.observability.endpoints },
      sampleRatio: env.observability.sampleRatio,
      headersConfigured: Object.keys(env.observability.headers).length > 0,
    },
  };
}

export type AdminObservabilitySnapshot = Awaited<ReturnType<typeof getObservabilitySnapshot>>;
