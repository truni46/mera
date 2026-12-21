import { useState } from 'react';
import { ChevronRight, Loader2, TriangleAlert } from 'lucide-react';
import type { AssistantActivity as AssistantActivityItem } from '../../../types';
import ThoughtActivityItem from './ThoughtActivityItem';
import ToolActivityItem from './ToolActivityItem';
import { summarizeActivities } from './summary';

interface AssistantActivityProps {
  activities: AssistantActivityItem[];
}

/**
 * Collapsed summary of one assistant turn's activity, OpenCode style:
 * shows "Used N tools · ..." and expands into the per-step timeline.
 */
export default function AssistantActivity({ activities }: AssistantActivityProps) {
  const [expanded, setExpanded] = useState(false);
  const summary = summarizeActivities(activities);

  if (summary === null) return null;

  return (
    <div className="mb-1 max-w-full select-none">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="text-muted-foreground hover:text-foreground hover:bg-muted/60 -ml-2 inline-flex h-8 max-w-full items-center gap-1.5 rounded-md px-2 text-sm font-normal transition-colors"
      >
        <ChevronRight
          className={`size-4 shrink-0 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
        />
        <span className={`truncate ${summary.running ? 'font-medium' : ''}`}>{summary.label}</span>
        {summary.running && <Loader2 className="text-primary size-4 shrink-0 animate-spin" />}
        {summary.hasError && <TriangleAlert className="size-4 shrink-0 text-red-500" />}
      </button>

      {expanded && (
        <div className="border-border animate-fade-in mt-1 ml-1.5 space-y-1 border-l-2 pb-1 pl-3">
          {activities.map((activity) =>
            activity.kind === 'thought' ? (
              <ThoughtActivityItem key={activity.id} activity={activity} />
            ) : (
              <ToolActivityItem key={activity.id} activity={activity} />
            ),
          )}
        </div>
      )}
    </div>
  );
}
