// What Ctrl+C does to a server running in a terminal (plan step 6.4): stop,
// unless stopping would cut work off. Then it warns, and a second Ctrl+C
// within the window stops it anyway.

export const confirmWindowMs = 10_000;

export type InterruptDecision = { stop: true } | { stop: false; warning: string };

export class InterruptPolicy {
  #warnedAt = -Infinity;
  readonly #now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.#now = now;
  }

  /** `busy` is why stopping now would cut work off, or null. */
  decide(busy: string | null): InterruptDecision {
    const now = this.#now();
    if (busy === null || now - this.#warnedAt <= confirmWindowMs) return { stop: true };
    this.#warnedAt = now;
    return {
      stop: false,
      warning: `${busy} Stopping now would cut it off. Press Ctrl+C again within 10 s to stop anyway.`,
    };
  }
}
