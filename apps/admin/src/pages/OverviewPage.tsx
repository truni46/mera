import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '../lib/trpc';

const numberFormat = new Intl.NumberFormat('en-US');
const compactFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

function formatInteger(value: number): string {
  return numberFormat.format(value);
}

function formatCompact(value: number): string {
  return value >= 10_000 ? compactFormat.format(value) : numberFormat.format(value);
}

function formatCost(value: number): string {
  if (!Number.isFinite(value)) return '$0.00';
  if (value > 0 && value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

function localDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildDailySeries(rows: { day: string; count: number }[]): { day: string; label: string; count: number }[] {
  const counts = new Map(rows.map((row) => [row.day, row.count]));
  const series: { day: string; label: string; count: number }[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let offset = 13; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    const key = localDayKey(date);
    series.push({
      day: key,
      label: `${date.getMonth() + 1}/${date.getDate()}`,
      count: counts.get(key) ?? 0,
    });
  }
  return series;
}

function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-slate-900">{value}</div>
      {hint !== undefined && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

function BreakdownCard({
  title,
  rows,
  emptyText = 'No data yet',
}: {
  title: string;
  rows: { label: string; count: number }[];
  emptyText?: string;
}) {
  const max = rows.reduce((acc, row) => Math.max(acc, row.count), 0);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{emptyText}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((row) => (
            <li key={row.label} className="text-sm">
              <div className="flex items-center justify-between text-slate-700">
                <span className="capitalize">{row.label}</span>
                <span className="font-medium tabular-nums">{formatInteger(row.count)}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${max === 0 ? 0 : Math.max(4, (row.count / max) * 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function OverviewPage() {
  const trpc = useTRPC();
  const overview = useQuery({
    ...trpc.admin.overview.queryOptions(),
    refetchInterval: 15_000,
  });

  if (overview.isLoading) {
    return <div className="text-sm text-slate-500">Loading overview...</div>;
  }
  if (overview.isError) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        Could not load overview: {overview.error.message}
      </div>
    );
  }
  const data = overview.data;
  if (data === undefined) return null;

  const daily = buildDailySeries(data.dailyMessages);
  const dailyMax = daily.reduce((acc, row) => Math.max(acc, row.count), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Overview</h1>
          <p className="text-sm text-slate-500">Deployment-wide usage across users, chat and knowledge.</p>
        </div>
        <span className="text-xs text-slate-400">
          Updated {new Date(data.generatedAt).toLocaleString()}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Users"
          value={formatInteger(data.users.total)}
          hint={`${formatInteger(data.users.last7Days)} joined in the last 7 days`}
        />
        <StatCard
          label="Conversations"
          value={formatInteger(data.conversations.total)}
          hint={`${formatCompact(data.conversations.totalTokens)} tokens · ${formatCost(data.conversations.totalCost)}`}
        />
        <StatCard label="Messages" value={formatInteger(data.messages.total)} hint="All roles combined" />
        <StatCard label="Agents" value={formatInteger(data.agents)} hint="Configured agent definitions" />
        <StatCard
          label="Knowledge"
          value={formatInteger(data.documents.total)}
          hint={`${formatInteger(data.documents.files)} files · ${formatInteger(data.documents.knowledgeBases)} knowledge bases`}
        />
        <StatCard
          label="Connectors"
          value={formatInteger(data.connectors.total)}
          hint={`${formatInteger(data.connectors.tools)} tools exposed`}
        />
        <StatCard
          label="Agent runs"
          value={formatInteger(data.agentRuns.total)}
          hint="Tracked execution runs"
        />
        <StatCard
          label="Marketplace"
          value={formatInteger(data.marketplace.total)}
          hint="Indexed MCP servers"
        />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Messages per day</h2>
          <span className="text-xs text-slate-400">Last 14 days</span>
        </div>
        <div className="mt-4 flex h-44 items-end gap-1.5">
          {daily.map((row) => {
            const height = dailyMax === 0 ? 0 : (row.count / dailyMax) * 100;
            return (
              <div key={row.day} className="group flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[10px] text-slate-500 opacity-0 transition-opacity group-hover:opacity-100">
                  {row.count}
                </span>
                <div
                  className="w-full rounded-t bg-emerald-500/80 transition-colors group-hover:bg-emerald-600"
                  style={{ height: `${row.count === 0 ? 0 : Math.max(3, height)}%` }}
                  title={`${row.day}: ${row.count}`}
                />
                <span className="text-[10px] text-slate-400">{row.label}</span>
              </div>
            );
          })}
        </div>
        {dailyMax === 0 && <p className="mt-2 text-xs text-slate-500">No messages recorded in this period.</p>}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <BreakdownCard
          title="Messages by role"
          rows={[...data.messages.byRole]
            .sort((a, b) => b.count - a.count)
            .map((row) => ({ label: row.role, count: row.count }))}
        />
        <BreakdownCard
          title="Connectors by status"
          rows={[...data.connectors.byStatus]
            .sort((a, b) => b.count - a.count)
            .map((row) => ({ label: row.status, count: row.count }))}
        />
        <BreakdownCard
          title="Agent runs by status"
          rows={[...data.agentRuns.byStatus]
            .sort((a, b) => b.count - a.count)
            .map((row) => ({ label: row.status, count: row.count }))}
        />
      </div>
    </div>
  );
}
