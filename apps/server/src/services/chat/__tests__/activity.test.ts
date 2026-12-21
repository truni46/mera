import { describe, expect, it } from 'vitest';
import type { ServerAgentEvent } from '../../../integrations/agent-runtime';
import type { ToolCallRecord } from '@mera/agent-runtime';
import { AssistantActivityCollector } from '../activity';

function toolCall(over: Partial<ToolCallRecord> = {}): ToolCallRecord {
  return {
    id: 'call-1',
    name: 'calculator',
    args: { input: '2+2' },
    output: '',
    error: false,
    ...over,
  };
}

function handle(
  collector: AssistantActivityCollector,
  event: ServerAgentEvent,
): ReturnType<AssistantActivityCollector['handle']> {
  return collector.handle(event);
}

describe('AssistantActivityCollector', () => {
  it('groups reasoning deltas into one thought and records its duration', () => {
    let now = 1_000;
    const collector = new AssistantActivityCollector(() => now);

    expect(handle(collector, { type: 'reasoning', text: 'Hel' })).toEqual([
      {
        activity: {
          id: 'thought-0-1',
          kind: 'thought',
          text: '',
          status: 'running',
          startedAt: 1_000,
        },
      },
      { thinking: 'Hel', activityId: 'thought-0-1' },
    ]);

    now = 1_300;
    expect(handle(collector, { type: 'reasoning', text: 'lo' })).toEqual([
      { thinking: 'lo', activityId: 'thought-0-1' },
    ]);

    now = 1_500;
    expect(handle(collector, { type: 'text', text: 'Answer' })).toEqual([
      {
        activity: {
          id: 'thought-0-1',
          kind: 'thought',
          text: 'Hello',
          status: 'success',
          startedAt: 1_000,
          durationMs: 500,
        },
      },
    ]);

    expect(handle(collector, { type: 'text', text: ' more' })).toEqual([]);
    expect(collector.snapshot()).toEqual([
      {
        id: 'thought-0-1',
        kind: 'thought',
        text: 'Hello',
        status: 'success',
        startedAt: 1_000,
        durationMs: 500,
      },
    ]);
  });

  it('tracks tool calls from running to success and preserves them on done', () => {
    let now = 2_000;
    const collector = new AssistantActivityCollector(() => now);
    const call = toolCall();

    expect(handle(collector, { type: 'tool_call', call })).toEqual([
      {
        activity: {
          id: 'call-1',
          kind: 'tool',
          callId: 'call-1',
          name: 'calculator',
          args: { input: '2+2' },
          status: 'running',
          startedAt: 2_000,
        },
      },
    ]);

    now = 2_250;
    const result = toolCall({ output: '4' });
    expect(handle(collector, { type: 'tool_result', call: result })).toEqual([
      {
        activity: {
          id: 'call-1',
          kind: 'tool',
          callId: 'call-1',
          name: 'calculator',
          args: { input: '2+2' },
          status: 'success',
          output: '4',
          startedAt: 2_000,
          durationMs: 250,
        },
      },
    ]);

    expect(
      handle(collector, { type: 'done', content: '4', steps: 1, toolCalls: [result] }),
    ).toEqual([]);
    expect(collector.snapshot()).toHaveLength(1);
  });

  it('keeps tool errors, retries, and blocked calls as error items', () => {
    let now = 3_000;
    const collector = new AssistantActivityCollector(() => now);
    const call = toolCall({ id: 'call-1' });
    handle(collector, { type: 'tool_call', call });

    now = 3_100;
    expect(
      handle(collector, {
        type: 'tool_retry',
        callId: 'call-1',
        name: 'calculator',
        attempt: 2,
        maxAttempts: 3,
      }),
    ).toEqual([
      {
        activity: {
          id: 'call-1',
          kind: 'tool',
          callId: 'call-1',
          name: 'calculator',
          args: { input: '2+2' },
          status: 'running',
          startedAt: 3_000,
          attempts: 2,
        },
      },
    ]);

    now = 3_400;
    const failed = toolCall({ output: 'Error: boom', error: true, attempts: 2 });
    expect(handle(collector, { type: 'tool_result', call: failed })).toEqual([
      {
        activity: {
          id: 'call-1',
          kind: 'tool',
          callId: 'call-1',
          name: 'calculator',
          args: { input: '2+2' },
          status: 'error',
          output: 'Error: boom',
          startedAt: 3_000,
          durationMs: 400,
          attempts: 2,
        },
      },
    ]);

    const blocked = toolCall({ id: 'call-2', name: 'current_time', args: {} });
    handle(collector, { type: 'tool_call', call: blocked });
    now = 3_500;
    const events = handle(collector, {
      type: 'tool_blocked',
      callId: 'call-2',
      name: 'current_time',
      reason: 'not allowed',
    });
    expect(events).toEqual([
      {
        activity: {
          id: 'call-2',
          kind: 'tool',
          callId: 'call-2',
          name: 'current_time',
          args: {},
          status: 'error',
          output: 'not allowed',
          startedAt: 3_400,
          durationMs: 100,
        },
      },
    ]);
    expect(collector.snapshot().map((item) => item.status)).toEqual(['error', 'error']);
  });

  it('closes running items on done, error, and interruption', () => {
    let now = 4_000;
    const collector = new AssistantActivityCollector(() => now);
    handle(collector, { type: 'reasoning', text: 'hmm' });
    now = 4_250;

    const closed = handle(collector, {
      type: 'done',
      content: '',
      steps: 1,
      toolCalls: [],
    });
    expect(closed).toEqual([
      {
        activity: {
          id: 'thought-0-1',
          kind: 'thought',
          text: 'hmm',
          status: 'success',
          startedAt: 4_000,
          durationMs: 250,
        },
      },
    ]);

    const running = new AssistantActivityCollector(() => now);
    handle(running, { type: 'tool_call', call: toolCall({ id: 'call-9' }) });
    now = 4_500;
    expect(running.interrupt()).toEqual([
      {
        id: 'call-9',
        kind: 'tool',
        callId: 'call-9',
        name: 'calculator',
        args: { input: '2+2' },
        status: 'interrupted',
        startedAt: 4_250,
        durationMs: 250,
      },
    ]);
    expect(running.snapshot()[0]?.status).toBe('interrupted');
  });

  it('truncates large tool arguments and output before storing them', () => {
    const collector = new AssistantActivityCollector(() => 5_000);
    const call = toolCall({
      args: { input: 'x'.repeat(2_500) },
      output: 'y'.repeat(16_500),
    });

    handle(collector, { type: 'tool_call', call });
    handle(collector, { type: 'tool_result', call: { ...call, output: 'y'.repeat(16_500) } });

    const stored = collector.snapshot()[0];
    expect(stored?.kind).toBe('tool');
    if (stored?.kind !== 'tool') return;
    const input = String(stored.args.input);
    expect(input.endsWith('… (truncated)')).toBe(true);
    expect(input.length).toBeLessThan(2_100);
    expect(stored.output?.endsWith('… (truncated)')).toBe(true);
    expect(stored.output?.length).toBeLessThan(16_100);
  });
});
