import { randomUUID } from 'node:crypto';
import { diag, logs, type Logger } from '@opentelemetry/api';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor, type LogRecordProcessor } from '@opentelemetry/sdk-logs';
import { PeriodicExportingMetricReader, type IMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace';

import { currentTraceContext, emitPinoLog } from './logs';
import type { ObservabilityConfig, ObservabilityHandle } from './types';

export interface ObservabilityInitOptions {
  logRecordProcessors?: LogRecordProcessor[];
  metricReaders?: IMetricReader[];
  /** Export metrics every N ms. Defaults to 15000. */
  metricExportIntervalMs?: number;
  spanProcessors?: SpanProcessor[];
}

const DEFAULT_METRIC_EXPORT_INTERVAL_MS = 15_000;

function disabledHandle(): ObservabilityHandle {
  return {
    enabled: false,
    traceContext: () => ({}),
    log: () => undefined,
    shutdown: async () => undefined,
  };
}

/**
 * Starts OTel SDK export for traces, metrics and logs according to config.
 * All signals are disabled when `config.enabled` is false, so the process
 * behaves as if observability were not installed.
 */
export function initObservability(
  config: ObservabilityConfig,
  options: ObservabilityInitOptions = {},
): ObservabilityHandle {
  if (!config.enabled) return disabledHandle();

  const headers = config.headers;
  const resource = resourceFromAttributes({
    'service.name': config.service.name,
    'service.version': config.service.version,
    'deployment.environment.name': config.service.environment,
    'service.instance.id': randomUUID(),
  });

  const spanProcessors: SpanProcessor[] = config.signals.traces
    ? (options.spanProcessors ?? [
        new BatchSpanProcessor({
          exporter: new OTLPTraceExporter({ url: config.endpoints.traces, headers }),
        }),
      ])
    : [];

  const metricReaders: IMetricReader[] = config.signals.metrics
    ? (options.metricReaders ?? [
        new PeriodicExportingMetricReader({
          exporter: new OTLPMetricExporter({ url: config.endpoints.metrics, headers }),
          exportIntervalMillis: options.metricExportIntervalMs ?? DEFAULT_METRIC_EXPORT_INTERVAL_MS,
        }),
      ])
    : [];

  const logRecordProcessors: LogRecordProcessor[] = config.signals.logs
    ? (options.logRecordProcessors ?? [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({ url: config.endpoints.logs, headers }),
        }),
      ])
    : [];

  const sdk = new NodeSDK({
    autoDetectResources: false,
    instrumentations: [],
    logRecordProcessors,
    metricReaders,
    resource,
    sampler: new ParentBasedSampler({
      root: new TraceIdRatioBasedSampler(config.sampleRatio),
    }),
    spanProcessors,
  });
  sdk.start();

  const otlpLogger: Logger = logs.getLogger('mera');

  return {
    enabled: true,
    traceContext: currentTraceContext,
    log(record: Record<string, unknown>): void {
      if (config.signals.logs) emitPinoLog(otlpLogger, record);
    },
    async shutdown(): Promise<void> {
      try {
        await sdk.shutdown();
      } catch (error) {
        diag.error('failed to shut down observability SDK', error);
      }
    },
  };
}
