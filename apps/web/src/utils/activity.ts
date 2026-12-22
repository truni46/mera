import type { AssistantActivity, ChatMessage, ThoughtActivity, ToolActivity } from '../types';

export interface StreamingTurn {
  content: string;
  activities: AssistantActivity[];
}

export const EMPTY_STREAMING_TURN: StreamingTurn = { content: '', activities: [] };

/** Adds or replaces one activity by id while preserving timeline order. */
export function upsertActivity(
  activities: AssistantActivity[],
  activity: AssistantActivity,
): AssistantActivity[] {
  const index = activities.findIndex((item) => item.id === activity.id);
  if (index === -1) return [...activities, activity];
  const next = [...activities];
  next[index] = activity;
  return next;
}

/**
 * Appends a reasoning delta to its thought. Falls back to creating the thought
 * when an older server only emits bare `thinking` frames.
 */
export function appendThoughtDelta(
  activities: AssistantActivity[],
  activityId: string,
  delta: string,
  now: number = Date.now(),
): AssistantActivity[] {
  const index = activities.findIndex((item) => item.id === activityId);
  if (index === -1) {
    return [
      ...activities,
      {
        id: activityId,
        kind: 'thought',
        text: delta,
        status: 'running',
        startedAt: now,
      },
    ];
  }
  const current = activities[index];
  if (current?.kind !== 'thought') return activities;
  const next = [...activities];
  next[index] = { ...current, text: current.text + delta };
  return next;
}

/** Marks in-flight items as interrupted, keeping their partial data. */
export function interruptActivities(
  activities: AssistantActivity[],
  now: number = Date.now(),
): AssistantActivity[] {
  return activities.map((item) => {
    if (item.status !== 'running') return item;
    const durationMs = item.durationMs ?? Math.max(0, now - item.startedAt);
    return { ...item, status: 'interrupted', durationMs };
  });
}

export function thoughtsOf(activities: AssistantActivity[]): ThoughtActivity[] {
  return activities.filter((item): item is ThoughtActivity => item.kind === 'thought');
}

export function toolsOf(activities: AssistantActivity[]): ToolActivity[] {
  return activities.filter((item): item is ToolActivity => item.kind === 'tool');
}

/** Joins all reasoning into the legacy `thinking` field for compatibility. */
export function thinkingOf(activities: AssistantActivity[]): string | null {
  const text = thoughtsOf(activities)
    .map((thought) => thought.text)
    .join('');
  return text === '' ? null : text;
}

export function thinkingDurationOf(activities: AssistantActivity[]): number | null {
  const thoughts = thoughtsOf(activities);
  if (thoughts.length === 0) return null;
  return thoughts.reduce((total, thought) => total + (thought.durationMs ?? 0), 0);
}

/** Builds the assistant message shown after a turn completes or is stopped. */
export function createAssistantMessage(
  content: string,
  activities: AssistantActivity[],
  createdAt: Date = new Date(),
  metadata?: Record<string, unknown>,
): ChatMessage {
  const thinking = thinkingOf(activities);
  const thinkingDuration = thinkingDurationOf(activities);
  return {
    role: 'assistant',
    content,
    createdAt: createdAt.toISOString(),
    ...(metadata === undefined ? {} : { metadata }),
    ...(thinking === null ? {} : { thinking }),
    ...(thinkingDuration === null ? {} : { thinkingDuration }),
    ...(activities.length === 0 ? {} : { activities }),
  };
}
