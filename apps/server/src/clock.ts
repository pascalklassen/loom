// The server's clock: the time, and what comes round again after a while. What
// depends on the day (the daily backup, 30 days of history) takes its time and
// its schedule from here, so a test can put the server at any moment.

export interface Clock {
  /** Milliseconds since the epoch. */
  now(): number;
  /** Runs `task` every `ms`, first after `ms`. Returns what stops it. */
  every(ms: number, task: () => void | Promise<void>): () => void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  every: (ms, task) => {
    const timer = setInterval(() => void run(task), ms);
    timer.unref();
    return () => clearInterval(timer);
  },
};

/**
 * A clock that is set by hand (`--clock`, in dev builds only). Its time runs
 * on from where it was put. Its tasks run only when it is set to a time they
 * are due by, once each, however long the jump was: as on a computer that
 * slept through it.
 */
export class SettableClock implements Clock {
  #ahead = 0;
  readonly #tasks = new Set<{ ms: number; dueAt: number; task: () => void | Promise<void> }>();

  constructor(startAt: number) {
    this.#ahead = startAt - Date.now();
  }

  now(): number {
    return Date.now() + this.#ahead;
  }

  every(ms: number, task: () => void | Promise<void>): () => void {
    const entry = { ms, dueAt: this.now() + ms, task };
    this.#tasks.add(entry);
    return () => this.#tasks.delete(entry);
  }

  /** Puts the clock at `at`. Resolves once the tasks due by then are done. */
  async set(at: number): Promise<void> {
    this.#ahead = at - Date.now();
    for (const entry of [...this.#tasks]) {
      if (entry.dueAt > at) continue;
      entry.dueAt = at + entry.ms;
      await run(entry.task);
    }
  }
}

async function run(task: () => void | Promise<void>): Promise<void> {
  try {
    await task();
  } catch (error) {
    console.error("[clock] A scheduled task failed:", error);
  }
}
