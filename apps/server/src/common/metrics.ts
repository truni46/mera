export interface RouteMetric {
  method: string;
  route: string;
  count: number;
  errors: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

export interface RequestMetricsSnapshot {
  startedAt: string;
  totalRequests: number;
  totalErrors: number;
  routes: (RouteMetric & { avgDurationMs: number })[];
}

const startedAt = new Date().toISOString();
const routeMetrics = new Map<string, RouteMetric>();
let totalRequests = 0;
let totalErrors = 0;

/** Records one finished HTTP request; route is the normalized route template. */
export function recordHttpRequest(input: {
  method: string;
  route: string;
  status: number;
  durationMs: number;
}): void {
  totalRequests += 1;
  const failed = input.status >= 400;
  if (failed) totalErrors += 1;

  const key = `${input.method} ${input.route}`;
  const existing = routeMetrics.get(key);
  if (existing === undefined) {
    routeMetrics.set(key, {
      method: input.method,
      route: input.route,
      count: 1,
      errors: failed ? 1 : 0,
      totalDurationMs: input.durationMs,
      maxDurationMs: input.durationMs,
    });
    return;
  }
  existing.count += 1;
  if (failed) existing.errors += 1;
  existing.totalDurationMs += input.durationMs;
  existing.maxDurationMs = Math.max(existing.maxDurationMs, input.durationMs);
}

export function getRequestMetricsSnapshot(): RequestMetricsSnapshot {
  const routes = [...routeMetrics.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 50)
    .map((metric) => ({
      ...metric,
      avgDurationMs:
        metric.count === 0 ? 0 : Number((metric.totalDurationMs / metric.count).toFixed(2)),
    }));
  return { startedAt, totalRequests, totalErrors, routes };
}
