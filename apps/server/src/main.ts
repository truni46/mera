import { env, logger, setLogSink, setTraceContextProvider } from '@mera/config';
import { initObservability } from '@mera/observability';

const observability = initObservability(env.observability);
setTraceContextProvider(() => observability.traceContext());
setLogSink((record) => observability.log(record));

async function start(): Promise<void> {
  // Load the host (and pg) after the SDK is ready so spans/logs have providers.
  const [{ createHost }, { prefetchModelsDevCatalog }, { db }, { startBackgroundJobs }] =
    await Promise.all([
      import('./host'),
      import('./integrations/ai/modelsDev'),
      import('./db/client'),
      import('./services/jobs'),
    ]);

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
