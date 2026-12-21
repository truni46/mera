import { AsyncLocalStorage } from 'node:async_hooks';

export type TaskScheduleMode = 'parallel' | 'serial';

export interface SchedulerJob<T> {
  id: string;
  run: () => Promise<T> | T;
}

export interface SchedulerJobResult<T> {
  id: string;
  value?: T;
  error?: unknown;
}

export interface ScheduleOptions {
  mode?: TaskScheduleMode;
}

export interface TaskSchedulerOptions {
  concurrency?: number;
}

interface SchedulerScope {
  scheduler: TaskScheduler;
  depth: number;
}

const DEFAULT_CONCURRENCY = 4;

/**
 * Runs independent jobs in parallel with a concurrency cap, or one by one in
 * serial mode. Nested scheduling from inside a running job is reentrant: it
 * does not wait for a new permit, so a job that spawns another run cannot
 * deadlock the scheduler. Errors are captured per job and never reject the
 * whole batch.
 */
export class TaskScheduler {
  private readonly limit: number;
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  private readonly scope = new AsyncLocalStorage<SchedulerScope>();

  constructor(options: TaskSchedulerOptions = {}) {
    this.limit = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY);
  }

  async schedule<T>(
    jobs: readonly SchedulerJob<T>[],
    options: ScheduleOptions = {},
  ): Promise<SchedulerJobResult<T>[]> {
    if ((options.mode ?? 'parallel') === 'serial') {
      const results: SchedulerJobResult<T>[] = [];
      for (const job of jobs) results.push(await this.runJob(job));
      return results;
    }
    return Promise.all(jobs.map((job) => this.runJob(job)));
  }

  private async runJob<T>(job: SchedulerJob<T>): Promise<SchedulerJobResult<T>> {
    const parent = this.scope.getStore();
    const reentrant = parent?.scheduler === this;
    if (!reentrant) await this.acquire();
    try {
      const value = await this.scope.run(
        { scheduler: this, depth: (parent?.depth ?? 0) + 1 },
        async () => job.run(),
      );
      return { id: job.id, value };
    } catch (error) {
      return { id: job.id, error };
    } finally {
      if (!reentrant) this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active += 1;
      return;
    }
    // The releasing job transfers its permit, so the waiter must not increment.
    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next !== undefined) {
      next();
      return;
    }
    this.active -= 1;
  }
}
