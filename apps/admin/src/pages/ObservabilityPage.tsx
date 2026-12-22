import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '../lib/trpc';
import type { BackgroundJobStatus } from '../types';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  parts.push(`${seconds}s`);
  return parts.join(' ');
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

function formatTimestamp(value: string | null): string {
  if (value === null) return 'Never';
  return new Date(value).toLocaleString();
}

function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function KeyValue({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-medium text-slate-800">{value}</span>
    </div>
  );
}

function JobCard({ job }: { job: BackgroundJobStatus }) {
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-medium text-slate-900">{job.label}</div>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
            job.running
              ? 'bg-blue-50 text-blue-700'
              : job.lastError !== null
                ? 'bg-red-50 text-red-700'
                : job.lastSuccessAt !== null
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
          }`}
        >
          {job.running ? 'Running' : job.lastError !== null ? 'Failed' : job.lastSuccessAt !== null ? 'Idle' : 'Pending'}
        </span>
      </div>
      <div className="mt-2 space-y-1 text-xs text-slate-500">
        <div>Last run: {formatTimestamp(job.lastStartedAt)}</div>
        <div>Last success: {formatTimestamp(job.lastSuccessAt)}</div>
        <div>Duration: {formatDuration(job.durationMs)}</div>
        {job.lastSummary !== null && <div className="font-mono text-slate-600">{job.lastSummary}</div>}
        {job.lastError !== null && <div className="text-red-600">{job.lastError}</div>}
      </div>
    </div>
  );
}

export default function ObservabilityPage() {
  const trpc = useTRPC();
  const observability = useQuery({
    ...trpc.admin.observability.queryOptions(),
    refetchInterval: 5000,
  });

  if (observability.isLoading) {
    return <div className="text-sm text-slate-500">Loading observability data...</div>;
  }
  if (observability.isError) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        Could not load observability data: {observability.error.message}
      </div>
    );
  }
  const data = observability.data;
  if (data === undefined) return null;

  const memory = data.process.memory;
  const memoryRatio =
    memory.heapTotal === 0 ? 0 : Math.min(100, (memory.heapUsed / memory.heapTotal) * 100);
  const errorRate =
    data.requests.totalRequests === 0
      ? 0
      : (data.requests.totalErrors / data.requests.totalRequests) * 100;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Observability</h1>
          <p className="text-sm text-slate-500">Live process health, database latency, jobs and request metrics.</p>
        </div>
        <span className="text-xs text-slate-400">
          Updated {new Date(data.generatedAt).toLocaleString()}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-medium tracking-wide text-slate-500 uppercase">Runtime</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900">{formatUptime(data.process.uptimeSeconds)}</div>
          <div className="mt-1 text-xs text-slate-500">
            Node {data.process.nodeVersion} · {data.process.platform}/{data.process.arch} · PID{' '}
            {data.process.pid}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-medium tracking-wide text-slate-500 uppercase">Database</div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`size-2.5 rounded-full ${data.database.status === 'ok' ? 'bg-emerald-500' : 'bg-red-500'}`}
            />
            <span className="text-2xl font-semibold text-slate-900">
              {data.database.status === 'ok' ? 'Healthy' : 'Error'}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">Ping latency {data.database.latencyMs} ms</div>
          {data.database.error !== null && (
            <div className="mt-1 text-xs text-red-600">{data.database.error}</div>
          )}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-medium tracking-wide text-slate-500 uppercase">Requests</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900">
            {data.requests.totalRequests.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {data.requests.totalErrors.toLocaleString()} errors ({errorRate.toFixed(1)}%) since{' '}
            {new Date(data.requests.startedAt).toLocaleString()}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-medium tracking-wide text-slate-500 uppercase">Telemetry</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900">
            {data.telemetry.enabled ? 'Enabled' : 'Disabled'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {data.telemetry.service.name}@{data.telemetry.service.version} ·{' '}
            {data.telemetry.service.environment}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Memory">
          <div className="space-y-3 text-sm">
            <div>
              <div className="mb-1 flex justify-between text-xs text-slate-500">
                <span>Heap used / total</span>
                <span>
                  {formatBytes(memory.heapUsed)} / {formatBytes(memory.heapTotal)} ({memoryRatio.toFixed(0)}%)
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full ${memoryRatio > 85 ? 'bg-red-500' : 'bg-emerald-500'}`}
                  style={{ width: `${memoryRatio}%` }}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-xs text-slate-500">RSS</div>
                <div className="mt-0.5 font-medium text-slate-900">{formatBytes(memory.rss)}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-xs text-slate-500">External</div>
                <div className="mt-0.5 font-medium text-slate-900">{formatBytes(memory.external)}</div>
              </div>
            </div>
          </div>
        </Panel>

        <Panel title="Process & runtime">
          <div className="divide-y divide-slate-100">
            <KeyValue label="Environment" value={data.runtime.appEnv} />
            <KeyValue label="Listen address" value={`${data.runtime.host}:${data.runtime.port}`} />
            <KeyValue label="Started at" value={formatTimestamp(data.process.startedAt)} />
            <KeyValue
              label="CPU time (user / system)"
              value={`${formatDuration(data.process.cpu.userMs)} / ${formatDuration(data.process.cpu.systemMs)}`}
            />
            <KeyValue
              label="Admin emails configured"
              value={data.runtime.adminEmailsConfigured}
            />
          </div>
        </Panel>
      </div>

      <Panel title="Background jobs">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {data.jobs.map((job) => (
            <JobCard key={job.name} job={job} />
          ))}
        </div>
      </Panel>

      <Panel title="Request metrics" action={<span className="text-xs text-slate-400">Top routes since process start</span>}>
        {data.requests.routes.length === 0 ? (
          <p className="text-sm text-slate-500">No requests recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 uppercase">
                  <th className="py-2 pr-3 font-medium">Method</th>
                  <th className="py-2 pr-3 font-medium">Route</th>
                  <th className="py-2 pr-3 text-right font-medium">Requests</th>
                  <th className="py-2 pr-3 text-right font-medium">Errors</th>
                  <th className="py-2 pr-3 text-right font-medium">Avg</th>
                  <th className="py-2 text-right font-medium">Max</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.requests.routes.map((route) => (
                  <tr key={`${route.method} ${route.route}`}>
                    <td className="py-2 pr-3 font-mono text-xs text-slate-600">{route.method}</td>
                    <td className="py-2 pr-3 font-mono text-xs text-slate-800">{route.route}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{route.count.toLocaleString()}</td>
                    <td
                      className={`py-2 pr-3 text-right tabular-nums ${
                        route.errors > 0 ? 'text-red-600' : 'text-slate-500'
                      }`}
                    >
                      {route.errors.toLocaleString()}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{route.avgDurationMs} ms</td>
                    <td className="py-2 text-right tabular-nums">{Math.round(route.maxDurationMs)} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Telemetry export">
        <div className="grid grid-cols-1 gap-x-8 md:grid-cols-2">
          <div className="divide-y divide-slate-100">
            <KeyValue label="OTLP enabled" value={data.telemetry.enabled ? 'Yes' : 'No'} />
            <KeyValue label="Sample ratio" value={data.telemetry.sampleRatio} />
            <KeyValue
              label="Headers configured"
              value={data.telemetry.headersConfigured ? 'Yes' : 'No'}
            />
          </div>
          <div className="divide-y divide-slate-100">
            <KeyValue
              label="Traces"
              value={
                data.telemetry.signals.traces ? (
                  <span>{data.telemetry.endpoints.traces || 'Enabled'}</span>
                ) : (
                  'Disabled'
                )
              }
            />
            <KeyValue
              label="Metrics"
              value={
                data.telemetry.signals.metrics ? (
                  <span>{data.telemetry.endpoints.metrics || 'Enabled'}</span>
                ) : (
                  'Disabled'
                )
              }
            />
            <KeyValue
              label="Logs"
              value={
                data.telemetry.signals.logs ? (
                  <span>{data.telemetry.endpoints.logs || 'Enabled'}</span>
                ) : (
                  'Disabled'
                )
              }
            />
          </div>
        </div>
      </Panel>
    </div>
  );
}
