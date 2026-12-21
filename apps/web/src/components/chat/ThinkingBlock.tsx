import { useState } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

function formatDuration(ms?: number | null): string | null {
  if (ms === null || ms === undefined) return null;
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m > 0) return s > 0 ? `${m}m${s}s` : `${m}m`;
  return `${totalSec}s`;
}

interface ThinkingBlockProps {
  content: string;
  duration?: number | null;
}

export default function ThinkingBlock({ content, duration }: ThinkingBlockProps) {
  const [expanded, setExpanded] = useState(false);

  if (typeof content !== 'string') return null;

  const hasContent = content.length > 0;
  // Legacy history messages may carry thinking without a duration; show them as finished.
  const isThinking = !hasContent && (duration === null || duration === undefined);
  const durationText = formatDuration(duration);
  const canExpand = hasContent && !isThinking;

  return (
    <div className="mb-2 select-none">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => canExpand && setExpanded((e) => !e)}
        className={`text-muted-foreground hover:text-foreground h-7 gap-1.5 px-2 text-xs font-normal ${
          canExpand ? '' : 'cursor-default'
        }`}
      >
        {isThinking ? (
          <>
            <Loader2 className="animate-spin" />
            <span className="italic opacity-70">Thinking...</span>
          </>
        ) : (
          <>
            <ChevronRight
              className={`transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
            />
            <span className="opacity-70">
              {durationText === null ? 'Thought' : `Thought for ${durationText}`}
            </span>
          </>
        )}
      </Button>

      {expanded && hasContent && (
        <div className="border-border text-muted-foreground custom-scrollbar mt-2 ml-4 max-h-72 overflow-y-auto border-l-2 pr-1 pl-3 text-xs leading-relaxed whitespace-pre-wrap">
          {content}
        </div>
      )}
    </div>
  );
}
