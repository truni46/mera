import {
  context,
  metrics,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
} from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';

import { errorType } from './gen-ai';

const HTTP_METER = 'mera-http';

let requestDuration: ReturnType<ReturnType<typeof metrics.getMeter>['createHistogram']> | undefined;

function durationHistogram() {
  if (requestDuration === undefined) {
    requestDuration = metrics.getMeter(HTTP_METER).createHistogram('http.server.request.duration', {
      description: 'Duration of inbound HTTP requests in seconds',
      unit: 's',
    });
  }
  return requestDuration;
}

export interface HttpServerSpanOptions {
  method: string;
  path: string;
  requestId?: string;
}

export interface HttpServerSpanResult {
  attributes?: Attributes;
  error?: unknown;
  name?: string;
  route?: string;
  status: number;
}

export interface HttpServerSpanHandle {
  readonly span: Span;
  end(result: HttpServerSpanResult): void;
}

/** Starts a SERVER span for an inbound HTTP request. */
export function startHttpServerSpan(input: HttpServerSpanOptions): HttpServerSpanHandle {
  const attributes: Attributes = {
    'http.request.method': input.method,
    'url.path': input.path,
    ...(input.requestId === undefined ? {} : { 'mera.request.id': input.requestId }),
  };
  const span = trace
    .getTracer(HTTP_METER)
    .startSpan(`${input.method} ${input.path}`, { kind: SpanKind.SERVER, attributes });
  const startedAt = performance.now();
  let ended = false;

  return {
    span,
    end(result: HttpServerSpanResult): void {
      if (ended) return;
      ended = true;
      const route = result.route ?? input.path;
      span.setAttribute('http.response.status_code', result.status);
      if (result.route !== undefined) span.setAttribute('http.route', result.route);
      for (const [key, value] of Object.entries(result.attributes ?? {})) {
        if (value !== undefined) span.setAttribute(key, value);
      }
      if (result.name !== undefined) span.updateName(result.name);
      if (result.error !== undefined) {
        span.setAttribute('error.type', errorType(result.error));
        span.setStatus({ code: SpanStatusCode.ERROR });
      } else if (result.status >= 500) {
        span.setStatus({ code: SpanStatusCode.ERROR });
      } else {
        span.setStatus({ code: SpanStatusCode.OK });
      }

      durationHistogram().record((performance.now() - startedAt) / 1000, {
        'http.request.method': input.method,
        'http.route': route,
        'http.response.status_code': result.status,
      });
      span.end();
    },
  };
}

/** Runs a callback with the span active (useful when middleware returns early). */
export function runInSpanContext<T>(span: Span, fn: () => T): T {
  return context.with(trace.setSpan(context.active(), span), fn);
}
