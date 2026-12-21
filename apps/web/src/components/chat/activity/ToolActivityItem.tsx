import { useState } from 'react';
import {
  Brain,
  Calculator,
  Check,
  ChevronRight,
  CircleSlash,
  CircleX,
  Clock,
  ListChecks,
  Loader2,
  Pencil,
  Search,
  Trash2,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { ToolActivity } from '../../../types';
import { formatToolName, toolArgsPreview } from './summary';

interface ToolActivityItemProps {
  activity: ToolActivity;
}

function iconForTool(name: string): LucideIcon {
  const normalized = name.toLowerCase();
  if (normalized === 'calculator') return Calculator;
  if (normalized === 'current_time') return Clock;
  if (normalized.includes('search')) return Search;
  if (normalized.includes('delete')) return Trash2;
  if (normalized.includes('create') || normalized.includes('update')) return Pencil;
  if (normalized.includes('list')) return ListChecks;
  if (normalized.includes('memory')) return Brain;
  return Wrench;
}

function stringifyArgs(args: Record<string, unknown>): string {
  try {
    return JSON.stringify(args, null, 2);
  } catch (error) {
    console.error('Failed to format tool arguments:', error);
    return String(args);
  }
}

/** One tool call row; expands to show its arguments and result. */
export default function ToolActivityItem({ activity }: ToolActivityItemProps) {
  const [expanded, setExpanded] = useState(false);
  const running = activity.status === 'running';
  const failed = activity.status === 'error';
  const interrupted = activity.status === 'interrupted';
  const Icon = iconForTool(activity.name);
  const preview = toolArgsPreview(activity.args);
  const hasOutput = activity.output !== undefined;

  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="hover:bg-muted/60 flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm transition-colors"
      >
        <Icon className={`size-4 shrink-0 ${failed ? 'text-red-500' : 'text-text-muted'}`} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="text-text-primary shrink-0 font-medium">
            {formatToolName(activity.name)}
          </span>
          {preview !== '' && (
            <span className="text-text-muted min-w-0 flex-1 truncate font-mono text-xs">
              {preview}
            </span>
          )}
        </span>
        {!running && activity.attempts !== undefined && activity.attempts > 1 && (
          <span className="text-text-muted shrink-0 text-xs">{activity.attempts} attempts</span>
        )}
        {running ? (
          <Loader2 className="text-primary size-4 shrink-0 animate-spin" />
        ) : failed ? (
          <CircleX className="size-4 shrink-0 text-red-500" />
        ) : interrupted ? (
          <CircleSlash className="size-4 shrink-0 text-amber-600" />
        ) : (
          <Check className="text-primary size-4 shrink-0" />
        )}
        <ChevronRight
          className={`text-text-muted size-4 shrink-0 transition-transform duration-200 ${
            expanded ? 'rotate-90' : ''
          }`}
        />
      </button>

      {expanded && (
        <div className="bg-muted/40 mt-1 mb-2 ml-1.5 space-y-2.5 rounded-md px-2.5 py-2 text-xs">
          <div>
            <div className="text-text-muted mb-1 text-xs font-medium tracking-wide uppercase">
              Arguments
            </div>
            <pre className="text-text-secondary custom-scrollbar max-h-56 overflow-auto font-mono text-xs leading-relaxed break-words whitespace-pre-wrap select-text">
              {stringifyArgs(activity.args)}
            </pre>
          </div>

          {(hasOutput || running) && (
            <div>
              <div
                className={`mb-1 text-xs font-medium tracking-wide uppercase ${
                  failed ? 'text-red-500' : 'text-text-muted'
                }`}
              >
                {failed ? 'Error' : 'Result'}
              </div>
              {hasOutput ? (
                <pre
                  className={`custom-scrollbar max-h-56 overflow-auto font-mono text-xs leading-relaxed break-words whitespace-pre-wrap select-text ${
                    failed ? 'text-red-600' : 'text-text-secondary'
                  }`}
                >
                  {activity.output === '' ? '(empty)' : activity.output}
                </pre>
              ) : (
                <div className="text-text-muted italic">Running…</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
