import type { AssistantActivity, ToolActivity } from '../../../types';

const MAX_TOOL_NAMES = 4;
const MAX_PREVIEW_CHARS = 120;
const PREFERRED_ARG_KEYS = [
  'input',
  'query',
  'expression',
  'command',
  'path',
  'filename',
  'task',
  'summary',
  'title',
  'timezone',
];

export interface ActivitySummary {
  label: string;
  running: boolean;
  hasError: boolean;
}

export function formatDuration(ms?: number | null): string | null {
  if (ms === null || ms === undefined) return null;
  if (ms < 1_000) return '<1s';
  const totalSec = Math.round(ms / 1_000);
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  if (minutes > 0) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  return `${totalSec}s`;
}

export function formatToolName(name: string): string {
  const words = name.replace(/[_-]+/g, ' ').trim();
  if (words === '') return 'Tool';
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

function previewValue(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return null;
}

/** One-line argument hint shown next to a tool name in the timeline. */
export function toolArgsPreview(args: Record<string, unknown>): string {
  let preview: string | null = null;
  for (const key of PREFERRED_ARG_KEYS) {
    const value = previewValue(args[key]);
    if (value !== null && value.trim() !== '') {
      preview = value;
      break;
    }
  }
  if (preview === null) {
    for (const value of Object.values(args)) {
      const candidate = previewValue(value);
      if (candidate !== null && candidate.trim() !== '') {
        preview = candidate;
        break;
      }
    }
  }
  if (preview === null) return '';
  const compact = preview.replace(/\s+/g, ' ').trim();
  if (compact.length <= MAX_PREVIEW_CHARS) return compact;
  return `${compact.slice(0, MAX_PREVIEW_CHARS).trimEnd()}…`;
}

function toolNames(tools: ToolActivity[]): string {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const tool of tools) {
    const name = formatToolName(tool.name);
    if (seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  const shown = names.slice(0, MAX_TOOL_NAMES).join(', ');
  const remaining = names.length - MAX_TOOL_NAMES;
  return remaining > 0 ? `${shown} +${remaining}` : shown;
}

/** Summary line that updates continuously while a turn streams. */
export function summarizeActivities(activities: AssistantActivity[]): ActivitySummary | null {
  if (activities.length === 0) return null;

  const running = activities.some((item) => item.status === 'running');
  const hasError = activities.some((item) => item.status === 'error');
  const tools = activities.filter((item): item is ToolActivity => item.kind === 'tool');

  if (tools.length > 0) {
    const count = tools.length;
    const noun = count === 1 ? 'tool' : 'tools';
    const names = toolNames(tools);
    const label = `${running ? 'Using' : 'Used'} ${count} ${noun}${names === '' ? '' : ` · ${names}`}`;
    return { label, running, hasError };
  }

  if (running) return { label: 'Thinking', running, hasError };

  const durations = activities
    .filter((item) => item.kind === 'thought')
    .map((item) => item.durationMs)
    .filter((duration): duration is number => typeof duration === 'number');
  if (durations.length === 0) return { label: 'Thought', running, hasError };
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  const formatted = formatDuration(total);
  return {
    label: formatted === null ? 'Thought' : `Thought for ${formatted}`,
    running,
    hasError,
  };
}
