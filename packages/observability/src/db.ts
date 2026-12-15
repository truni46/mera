import { context, metrics, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';

import { errorType } from './gen-ai';

const DB_METER = 'mera-db';

let operationDuration:
  ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']> | undefined;

function durationHistogram() {
  if (operationDuration === undefined) {
    operationDuration = metrics.getMeter(DB_METER).createHistogram('db.client.operation.duration', {
      description: 'Duration of database operations in seconds',
      unit: 's',
    });
  }
  return operationDuration;
}

/**
 * Wraps a database call in a metadata-only span. The SQL text, bind values
 * and error messages are never recorded.
 */
export async function withDbSpan<T>(
  operation: string,
  namespace: string,
  fn: () => Promise<T>,
): Promise<T> {
  const normalizedOperation = operation.toUpperCase();
  const span = trace.getTracer(DB_METER).startSpan(`db.query ${normalizedOperation}`, {
    kind: SpanKind.CLIENT,
    attributes: {
      'db.system': 'postgresql',
      'db.namespace': namespace,
      'db.operation.name': normalizedOperation,
    },
  });
  const spanContext = trace.setSpan(context.active(), span);
  const startedAt = performance.now();
  let status: 'ok' | 'error' = 'ok';

  try {
    return await context.with(spanContext, fn);
  } catch (error) {
    status = 'error';
    span.setAttribute('error.type', errorType(error));
    throw error;
  } finally {
    span.setStatus(status === 'ok' ? { code: SpanStatusCode.OK } : { code: SpanStatusCode.ERROR });
    durationHistogram().record((performance.now() - startedAt) / 1000, {
      'db.system': 'postgresql',
      'db.operation.name': normalizedOperation,
      status,
    });
    span.end();
  }
}
