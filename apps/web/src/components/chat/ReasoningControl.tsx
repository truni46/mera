import { useState } from 'react';
import { Brain, ChevronDown } from 'lucide-react';
import type { ModelReasoning, ReasoningEffort } from '../../types';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';

const EFFORT_LABELS: Record<ReasoningEffort, string> = {
  none: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
};

const EFFORT_ORDER: ReasoningEffort[] = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

function optionsFor(reasoning: ModelReasoning): ReasoningEffort[] {
  const enabled = [...reasoning.efforts].sort(
    (left, right) => EFFORT_ORDER.indexOf(left) - EFFORT_ORDER.indexOf(right),
  );
  return reasoning.canDisable ? ['none', ...enabled] : enabled;
}

const effortLabel = (effort: ReasoningEffort | undefined): string =>
  EFFORT_LABELS[effort ?? 'none'];

interface ReasoningControlProps {
  reasoning: ModelReasoning;
  value?: ReasoningEffort;
  onChange: (effort: ReasoningEffort) => void;
}

/** Composer control: a Codex-style level slider, or an on/off switch for toggle-only providers. */
export default function ReasoningControl({ reasoning, value, onChange }: ReasoningControlProps) {
  const [open, setOpen] = useState(false);
  const options = optionsFor(reasoning);
  const fallback = options.includes(reasoning.defaultEffort)
    ? reasoning.defaultEffort
    : (options[0] ?? 'none');
  const current = value !== undefined && options.includes(value) ? value : fallback;
  const enabled = current !== 'none';
  const enabledEffort =
    reasoning.efforts.find((effort) => effort === reasoning.defaultEffort) ??
    reasoning.efforts[0] ??
    'high';

  if (reasoning.mode === 'toggle') {
    return (
      <div className="text-text-secondary flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-sm">
        <Brain className="size-4 shrink-0" />
        <span className="hidden sm:inline">Reasoning</span>
        <Switch
          aria-label="Toggle reasoning"
          checked={enabled}
          onCheckedChange={(checked) => onChange(checked ? enabledEffort : 'none')}
        />
      </div>
    );
  }

  const activeIndex = Math.max(0, options.indexOf(current));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Reasoning effort"
          className="text-text-secondary hover:text-text-primary flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-sm transition-colors hover:bg-gray-100"
        >
          <Brain className="size-4 shrink-0" />
          <span>{effortLabel(current)}</span>
          <ChevronDown className="size-4 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-text-secondary text-xs font-medium">Reasoning effort</span>
          <span className="text-text-primary text-xs font-semibold">{effortLabel(current)}</span>
        </div>

        <Slider
          aria-label="Reasoning effort"
          min={0}
          max={Math.max(0, options.length - 1)}
          step={1}
          value={[activeIndex]}
          onValueChange={([index]) => {
            const next = options[index ?? 0];
            if (next !== undefined) onChange(next);
          }}
        />

        <div className="mt-2 flex justify-between">
          {options.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onChange(option)}
              className={`text-[10px] transition-colors ${
                option === current
                  ? 'text-text-primary font-semibold'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              {effortLabel(option)}
            </button>
          ))}
        </div>

        {reasoning.canDisable && (
          <p className="text-text-muted mt-3 text-[11px] leading-relaxed">
            Drag to adjust. Off disables reasoning.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
