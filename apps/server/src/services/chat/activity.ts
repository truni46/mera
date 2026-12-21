import type { ToolCallRecord } from '@mera/agent-runtime';
import type {
  AssistantActivity,
  AssistantActivityStatus,
  ThoughtActivity,
  ToolActivity,
} from '@mera/types';
import type { ServerAgentEvent } from '../../integrations/agent-runtime';

/** Bounds for tool data kept in message metadata and sent over SSE. */
const MAX_TOOL_OUTPUT_CHARS = 16_000;
const MAX_TOOL_ARG_STRING_CHARS = 2_000;
const MAX_TOOL_ARG_ITEMS = 50;
const MAX_TOOL_ARG_DEPTH = 4;

export type ActivityStreamEvent =
  | { activity: AssistantActivity }
  | { thinking: string; activityId: string };

type TerminalStatus = Exclude<AssistantActivityStatus, 'running'>;

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n… (truncated)`;
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return truncateText(value, MAX_TOOL_ARG_STRING_CHARS);
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= MAX_TOOL_ARG_DEPTH) return '…';
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_TOOL_ARG_ITEMS).map((item) => sanitizeValue(item, depth + 1));
    if (value.length > MAX_TOOL_ARG_ITEMS) {
      items.push(`… (+${value.length - MAX_TOOL_ARG_ITEMS} more)`);
    }
    return items;
  }
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    const entries = Object.entries(value);
    for (const [key, item] of entries.slice(0, MAX_TOOL_ARG_ITEMS)) {
      result[key] = sanitizeValue(item, depth + 1);
    }
    if (entries.length > MAX_TOOL_ARG_ITEMS) {
      result['…'] = `+${entries.length - MAX_TOOL_ARG_ITEMS} more`;
    }
    return result;
  }
  return String(value);
}

function sanitizeArgs(args: Record<string, unknown>): Record<string, unknown> {
  return sanitizeValue(args, 0) as Record<string, unknown>;
}

function cloneActivity(activity: AssistantActivity): AssistantActivity {
  if (activity.kind === 'thought') return { ...activity };
  return { ...activity, args: { ...activity.args } };
}

/**
 * Turns runtime events into the normalized activity timeline for one turn.
 * The same items are streamed as SSE frames and persisted in message metadata.
 */
export class AssistantActivityCollector {
  private items: AssistantActivity[] = [];
  private activeThoughtId: string | undefined;
  private thoughtSequence = 0;
  private step = 0;

  constructor(private readonly now: () => number = Date.now) {}

  handle(event: ServerAgentEvent): ActivityStreamEvent[] {
    switch (event.type) {
      case 'step':
        this.step = event.step;
        return this.closeThoughtEvents();
      case 'reasoning':
        return this.onReasoning(event.text);
      case 'text':
      case 'llm_result':
      case 'task_end':
        return this.closeThoughtEvents();
      case 'tool_call':
        return this.onToolCall(event.call);
      case 'tool_result':
        return this.onToolResult(event.call);
      case 'tool_retry':
        return this.onToolRetry(event.callId, event.attempt);
      case 'tool_blocked':
        return this.onToolBlocked(event.callId, event.name, event.reason);
      case 'done':
        return this.finish('success');
      case 'error':
        return this.finish('error');
      case 'interrupted':
        return this.finish('interrupted');
      default:
        return [];
    }
  }

  /** Marks every still-running item as interrupted (stream failure or abort). */
  interrupt(): AssistantActivity[] {
    return this.closeRunning('interrupted');
  }

  /** Immutable copy of all activities collected so far. */
  snapshot(): AssistantActivity[] {
    return this.items.map(cloneActivity);
  }

  private onReasoning(text: string): ActivityStreamEvent[] {
    if (text === '') return [];
    const activeIndex =
      this.activeThoughtId === undefined ? -1 : this.findIndex(this.activeThoughtId);
    const events: ActivityStreamEvent[] = [];
    if (activeIndex === -1) {
      const id = `thought-${this.step}-${++this.thoughtSequence}`;
      const thought: ThoughtActivity = {
        id,
        kind: 'thought',
        text,
        status: 'running',
        startedAt: this.now(),
      };
      this.items.push(thought);
      this.activeThoughtId = id;
      events.push({ activity: cloneActivity({ ...thought, text: '' }) });
    } else {
      const current = this.items[activeIndex];
      if (current?.kind !== 'thought') return [];
      this.items[activeIndex] = { ...current, text: current.text + text };
    }
    if (this.activeThoughtId !== undefined) {
      events.push({ thinking: text, activityId: this.activeThoughtId });
    }
    return events;
  }

  private closeThoughtEvents(): ActivityStreamEvent[] {
    const closed = this.closeThought();
    return closed === undefined ? [] : [{ activity: cloneActivity(closed) }];
  }

  private closeThought(status: TerminalStatus = 'success'): ThoughtActivity | undefined {
    if (this.activeThoughtId === undefined) return undefined;
    const index = this.findIndex(this.activeThoughtId);
    this.activeThoughtId = undefined;
    const current = this.items[index];
    if (current?.kind !== 'thought') return undefined;
    const closed: ThoughtActivity = {
      ...current,
      status,
      durationMs: Math.max(0, this.now() - current.startedAt),
    };
    this.items[index] = closed;
    return closed;
  }

  private onToolCall(call: ToolCallRecord): ActivityStreamEvent[] {
    const events: ActivityStreamEvent[] = [];
    const closed = this.closeThought();
    if (closed !== undefined) events.push({ activity: cloneActivity(closed) });

    const index = this.findIndex(call.id);
    const existing = index === -1 ? undefined : this.items[index];
    const args = sanitizeArgs(call.args);
    if (existing?.kind === 'tool') {
      const next: ToolActivity = { ...existing, name: call.name, args };
      this.items[index] = next;
      events.push({ activity: cloneActivity(next) });
      return events;
    }
    const tool: ToolActivity = {
      id: call.id,
      kind: 'tool',
      callId: call.id,
      name: call.name,
      args,
      status: 'running',
      startedAt: this.now(),
    };
    this.items.push(tool);
    events.push({ activity: cloneActivity(tool) });
    return events;
  }

  private onToolResult(call: ToolCallRecord): ActivityStreamEvent[] {
    const events: ActivityStreamEvent[] = [];
    const closed = this.closeThought();
    if (closed !== undefined) events.push({ activity: cloneActivity(closed) });

    const index = this.findIndex(call.id);
    const existing = index === -1 ? undefined : this.items[index];
    const now = this.now();
    const args = sanitizeArgs(call.args);
    const output = truncateText(call.output, MAX_TOOL_OUTPUT_CHARS);
    if (existing?.kind !== 'tool') {
      const tool: ToolActivity = {
        id: call.id,
        kind: 'tool',
        callId: call.id,
        name: call.name,
        args,
        status: call.error ? 'error' : 'success',
        output,
        startedAt: now,
        durationMs: 0,
        ...(call.attempts === undefined ? {} : { attempts: call.attempts }),
      };
      this.items.push(tool);
      events.push({ activity: cloneActivity(tool) });
      return events;
    }

    const attempts = call.attempts ?? existing.attempts;
    const next: ToolActivity = {
      ...existing,
      name: call.name,
      args,
      status: call.error ? 'error' : 'success',
      output,
      durationMs: Math.max(0, now - existing.startedAt),
      ...(attempts === undefined ? {} : { attempts }),
    };
    this.items[index] = next;
    events.push({ activity: cloneActivity(next) });
    return events;
  }

  private onToolRetry(callId: string, attempt: number): ActivityStreamEvent[] {
    const index = this.findIndex(callId);
    const existing = this.items[index];
    if (existing?.kind !== 'tool') return [];
    const next: ToolActivity = { ...existing, attempts: Math.max(existing.attempts ?? 1, attempt) };
    this.items[index] = next;
    return [{ activity: cloneActivity(next) }];
  }

  private onToolBlocked(callId: string, name: string, reason: string): ActivityStreamEvent[] {
    const index = this.findIndex(callId);
    const existing = this.items[index];
    const now = this.now();
    const output = truncateText(reason, MAX_TOOL_OUTPUT_CHARS);
    if (existing?.kind !== 'tool') {
      const tool: ToolActivity = {
        id: callId,
        kind: 'tool',
        callId,
        name,
        args: {},
        status: 'error',
        output,
        startedAt: now,
        durationMs: 0,
      };
      this.items.push(tool);
      return [{ activity: cloneActivity(tool) }];
    }
    const next: ToolActivity = {
      ...existing,
      status: 'error',
      output,
      durationMs: Math.max(0, now - existing.startedAt),
    };
    this.items[index] = next;
    return [{ activity: cloneActivity(next) }];
  }

  private finish(status: TerminalStatus): ActivityStreamEvent[] {
    return this.closeRunning(status).map((activity) => ({ activity }));
  }

  private closeRunning(status: TerminalStatus): AssistantActivity[] {
    const now = this.now();
    const closed: AssistantActivity[] = [];
    this.items = this.items.map((item) => {
      if (item.status !== 'running') return item;
      const durationMs = item.durationMs ?? Math.max(0, now - item.startedAt);
      const next: AssistantActivity =
        item.kind === 'thought'
          ? { ...item, status, durationMs }
          : { ...item, status, durationMs };
      closed.push(cloneActivity(next));
      return next;
    });
    this.activeThoughtId = undefined;
    return closed;
  }

  private findIndex(id: string): number {
    for (let index = 0; index < this.items.length; index += 1) {
      if (this.items[index]?.id === id) return index;
    }
    return -1;
  }
}
