import type { CompactInfo } from '../../types';

function compactTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(value));
}

export default function CompactedDivider({ info }: { info: CompactInfo }) {
  return (
    <div className="my-2 flex w-full items-center gap-4 py-1 text-sm text-gray-500">
      <span className="h-px flex-1 bg-gray-200" />
      <span className="shrink-0 whitespace-nowrap">
        Session compacted · {compactTokens(info.inputTokens)} in · {compactTokens(info.outputTokens)}{' '}
        out
      </span>
      <span className="h-px flex-1 bg-gray-200" />
    </div>
  );
}
