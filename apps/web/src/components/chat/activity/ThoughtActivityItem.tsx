import { useState } from 'react';
import { Brain, ChevronRight, Loader2 } from 'lucide-react';
import type { ThoughtActivity } from '../../../types';
import { formatDuration } from './summary';

interface ThoughtActivityItemProps {
  activity: ThoughtActivity;
}

/** One reasoning block; expands to show the full thought text. */
export default function ThoughtActivityItem({ activity }: ThoughtActivityItemProps) {
  const [expanded, setExpanded] = useState(false);
  const running = activity.status === 'running';
  const failed = activity.status === 'error';
  const interrupted = activity.status === 'interrupted';
  const duration = formatDuration(activity.durationMs);

  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="hover:bg-muted/60 flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm transition-colors"
      >
        {running ? (
          <Loader2 className="text-primary size-4 shrink-0 animate-spin" />
        ) : (
          <Brain className={`size-4 shrink-0 ${failed ? 'text-red-500' : 'text-text-muted'}`} />
        )}
        <span className="text-text-secondary font-medium">{running ? 'Thinking' : 'Thought'}</span>
        {!running && duration !== null && (
          <span className="text-text-muted text-xs">{duration}</span>
        )}
        {failed && <span className="text-xs text-red-500">failed</span>}
        {interrupted && <span className="text-xs text-amber-600">interrupted</span>}
        <ChevronRight
          className={`text-text-muted ml-auto size-4 shrink-0 transition-transform duration-200 ${
            expanded ? 'rotate-90' : ''
          }`}
        />
      </button>

      {expanded && (
        <div className="bg-muted/40 text-text-secondary custom-scrollbar mt-1 mb-1 max-h-64 overflow-y-auto rounded-md px-2.5 py-2 text-xs leading-relaxed break-words whitespace-pre-wrap">
          {activity.text !== '' ? activity.text : running ? '…' : 'No reasoning content recorded.'}
        </div>
      )}
    </div>
  );
}
