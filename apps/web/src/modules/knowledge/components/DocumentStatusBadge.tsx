type StatusKey = 'pending' | 'processing' | 'completed' | 'failed';

interface StatusConfig {
  label: string;
  dot: string;
  pulse?: boolean;
}

const CONFIG: Record<StatusKey, StatusConfig> = {
  pending: { label: 'Pending', dot: '#9ca3af' },
  processing: { label: 'Processing', dot: '#007E6E', pulse: true },
  completed: { label: 'Completed', dot: '#22c55e' },
  failed: { label: 'Failed', dot: '#ef4444' },
};

interface DocumentStatusBadgeProps {
  status?: string | null;
}

export default function DocumentStatusBadge({ status }: DocumentStatusBadgeProps) {
  const { label, dot, pulse } = CONFIG[status as StatusKey] || CONFIG.pending;

  return (
    <span className="border-border text-text-primary inline-flex items-center gap-1.5 rounded-full border bg-white px-2.5 py-1 text-xs font-medium">
      {pulse ? (
        <span
          className="inline-block h-1.5 w-1.5 animate-pulse rounded-full"
          style={{ backgroundColor: dot }}
        />
      ) : (
        <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: dot }} />
      )}
      {label}
    </span>
  );
}
