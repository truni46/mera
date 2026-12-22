import { Brain } from 'lucide-react';
import type { ModelReasoning, ReasoningEffort } from '../../types';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';

export const EFFORT_LABELS: Record<ReasoningEffort, string> = {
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

export function reasoningOptions(reasoning: ModelReasoning): ReasoningEffort[] {
  const enabled = [...new Set(reasoning.efforts.filter((effort) => effort !== 'none'))].sort(
    (left, right) => EFFORT_ORDER.indexOf(left) - EFFORT_ORDER.indexOf(right),
  );
  return reasoning.canDisable ? ['none', ...enabled] : enabled;
}

export function resolveReasoningEffort(
  reasoning: ModelReasoning,
  value?: ReasoningEffort,
): ReasoningEffort {
  const options = reasoningOptions(reasoning);
  if (value !== undefined && options.includes(value)) return value;
  if (options.includes(reasoning.defaultEffort)) return reasoning.defaultEffort;
  return options[0] ?? 'none';
}

/** Muted label shown next to the model name while the picker is closed. */
export function reasoningDisplayLabel(
  reasoning: ModelReasoning,
  value?: ReasoningEffort,
): string {
  const current = resolveReasoningEffort(reasoning, value);
  if (reasoning.mode === 'toggle') return current === 'none' ? 'Off' : 'On';
  return EFFORT_LABELS[current];
}

interface ReasoningControlProps {
  reasoning: ModelReasoning;
  value?: ReasoningEffort;
  onChange: (effort: ReasoningEffort) => void;
}

/** Effort slider or reasoning switch rendered inline at the bottom of the model picker. */
export default function ReasoningControl({ reasoning, value, onChange }: ReasoningControlProps) {
  const options = reasoningOptions(reasoning);
  const current = resolveReasoningEffort(reasoning, value);
  const enabled = current !== 'none';
  const enabledEffort =
    reasoning.efforts.find((effort) => effort === reasoning.defaultEffort) ??
    reasoning.efforts.find((effort) => effort !== 'none') ??
    'high';

  if (reasoning.mode === 'toggle') {
    return (
      <div className="flex items-center justify-between gap-3 px-3 py-2.5">
        <span className="text-text-secondary flex items-center gap-1.5 text-xs font-medium">
          <Brain className="size-3.5 shrink-0" />
          Reasoning
        </span>
        <span className="flex items-center gap-2">
          <span className="text-text-muted text-xs">{enabled ? 'On' : 'Off'}</span>
          <Switch
            aria-label="Toggle reasoning"
            checked={enabled}
            onCheckedChange={(checked) => onChange(checked ? enabledEffort : 'none')}
          />
        </span>
      </div>
    );
  }

  const activeIndex = Math.max(0, options.indexOf(current));

  return (
    <div className="px-3 py-2.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-text-secondary flex items-center gap-1.5 text-xs font-medium">
          <Brain className="size-3.5 shrink-0" />
          Reasoning effort
        </span>
        <span className="text-text-primary text-xs font-semibold">{EFFORT_LABELS[current]}</span>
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
            {EFFORT_LABELS[option]}
          </button>
        ))}
      </div>

      {reasoning.canDisable && (
        <p className="text-text-muted mt-2 text-[11px] leading-relaxed">
          Drag to adjust. Off disables reasoning.
        </p>
      )}
    </div>
  );
}
