import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ApprovalRequest } from '../../services/streamingService';

interface ApprovalCardProps {
  approval: ApprovalRequest;
  resolving: boolean;
  onResolve: (approved: boolean, reason?: string) => void;
}

/** Inline approval gate for tool calls with `needs_approval` permission. */
export default function ApprovalCard({ approval, resolving, onResolve }: ApprovalCardProps) {
  const [reason, setReason] = useState('');
  return (
    <div
      role="alert"
      className="mb-6 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900"
    >
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">Approval required before running tools</p>
          {approval.reason && <p className="mt-0.5 text-amber-800/90">{approval.reason}</p>}
          <div className="mt-2 space-y-2">
            {approval.calls.map((call) => (
              <div key={call.id} className="rounded-lg border border-amber-200/80 bg-white/70 p-2">
                <p className="font-mono text-xs font-semibold text-amber-900">{call.name}</p>
                <pre className="mt-1 max-h-40 overflow-auto font-mono text-xs break-words whitespace-pre-wrap text-gray-700">
                  {JSON.stringify(call.args, null, 2)}
                </pre>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Optional reason when rejecting"
              disabled={resolving}
              className="h-8 flex-1 border-amber-200 bg-white text-xs"
            />
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => onResolve(true)}
                disabled={resolving}
              >
                {resolving ? 'Working...' : 'Approve'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onResolve(false, reason.trim() || undefined)}
                disabled={resolving}
                className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
              >
                Reject
              </Button>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-amber-800/70">
            Expires {new Date(approval.expiresAt).toLocaleTimeString()}
          </p>
        </div>
      </div>
    </div>
  );
}
