import { env, logger, setLogSink, setTraceContextProvider } from '@mera/config';

async function start(): Promise<void> {
  // Load DB overrides first so env-derived module config (observability, MCP
  // manager, storage, jobs) picks up admin console settings at startup.
  const [{ db }, { loadAdminSettings }] = await Promise.all([
    import('./db/client'),
    import('./services/admin/settings'),
  ]);
  try {
    await loadAdminSettings(db);
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : 'unknown' },
      'failed to load admin settings; using environment defaults',
    );
  }

  // Load the host (and pg) after the SDK is ready so spans/logs have providers.
  const [{ createHost }, { prefetchModelsDevCatalog }, { startBackgroundJobs }, { initObservability }] =
    await Promise.all([
      import('./host'),
      import('./integrations/ai/modelsDev'),
      import('./services/jobs'),
      import('@mera/observability'),
    ]);

  const observability = initObservability(env.observability);
  setTraceContextProvider(() => observability.traceContext());
  setLogSink((record) => observability.log(record));

  // Warm the public model metadata cache before the first composer load.
  prefetchModelsDevCatalog();
  const jobs = startBackgroundJobs(db);

  const server = createHost();
  server.listen(env.port, env.host, () => {
    logger.info(
      {
        env: env.appEnv,
        host: env.host,
        port: env.port,
        telemetry: observability.enabled,
      },
      'server listening',
    );
  });

  let closing = false;
  const shutdown = (signal: string): void => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'shutting down server');
    jobs.stop();
    server.close(() => {
      void observability.shutdown().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((error: unknown) => {
  logger.error({ err: error }, 'failed to start server');
  process.exitCode = 1;
});
