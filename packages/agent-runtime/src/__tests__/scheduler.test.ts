import { describe, expect, it } from 'vitest';
import { TaskScheduler } from '../index';
import { flush } from './support';

describe('TaskScheduler', () => {
  it('runs parallel jobs with the concurrency cap and keeps input order', async () => {
    const scheduler = new TaskScheduler({ concurrency: 2 });
    const gates: Array<() => void> = [];
    let active = 0;
    let maxActive = 0;

    const jobs = [0, 1, 2, 3].map((index) => ({
      id: String(index),
      run: () =>
        new Promise<number>((resolve) => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          gates.push(() => {
            active -= 1;
            resolve(index);
          });
        }),
    }));

    const pending = scheduler.schedule(jobs);
    await flush();
    expect(active).toBe(2);

    gates.shift()?.();
    await flush();
    expect(active).toBe(2);

    gates.shift()?.();
    await flush();
    gates.shift()?.();
    await flush();
    gates.shift()?.();

    const results = await pending;
    expect(maxActive).toBe(2);
    expect(results.map((result) => result.value)).toEqual([0, 1, 2, 3]);
  });

  it('runs serial jobs one by one in input order', async () => {
    const scheduler = new TaskScheduler({ concurrency: 4 });
    const order: number[] = [];
    const results = await scheduler.schedule(
      [0, 1, 2].map((index) => ({
        id: String(index),
        run: async () => {
          await Promise.resolve();
          order.push(index);
          return index;
        },
      })),
      { mode: 'serial' },
    );

    expect(order).toEqual([0, 1, 2]);
    expect(results.map((result) => result.value)).toEqual([0, 1, 2]);
  });

  it('does not deadlock when a job schedules nested work', async () => {
    const scheduler = new TaskScheduler({ concurrency: 1 });
    const results = await scheduler.schedule([
      {
        id: 'outer',
        run: async () => {
          const inner = await scheduler.schedule([{ id: 'inner', run: () => 42 }]);
          return inner[0]?.value;
        },
      },
    ]);

    expect(results[0]?.value).toBe(42);
  });

  it('captures job errors without rejecting the batch', async () => {
    const scheduler = new TaskScheduler({ concurrency: 2 });
    const results = await scheduler.schedule([
      { id: 'ok', run: () => 1 },
      {
        id: 'boom',
        run: () => {
          throw new Error('boom');
        },
      },
      { id: 'ok-2', run: () => 2 },
    ]);

    expect(results[0]?.value).toBe(1);
    expect(results[1]?.error).toBeInstanceOf(Error);
    expect(results[2]?.value).toBe(2);
  });
});
