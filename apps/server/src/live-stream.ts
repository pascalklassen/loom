// A live stream on the server: holds a sequence counter and a ring of recent
// deltas, and serves subscribers the shape in `@loom/contract`'s live.ts.

import { randomUUID } from "node:crypto";
import { parseResumeToken, type LiveEvent } from "@loom/contract";

export interface LiveStreamOptions<S> {
  /** The current state, as of the last published delta. */
  snapshot: () => S;
  /** How many recent deltas to keep for replay. Default 1024. */
  capacity?: number;
  /**
   * A subscriber that more deltas than these wait for gets a snapshot in their place: one
   * act on thousands of items is told at once. Default: never.
   */
  bunch?: number;
  /** Called when a subscriber comes or goes, with how many there are now. */
  onSubscribers?: (count: number) => void;
}

export class LiveStream<S, D> {
  /** Names this instance. A resume token from another instance gets a snapshot. */
  readonly id = randomUUID();
  readonly #snapshot: () => S;
  readonly #capacity: number;
  readonly #bunch: number;
  readonly #onSubscribers: ((count: number) => void) | undefined;
  readonly #recent: { seq: number; data: D }[] = [];
  readonly #subscribers = new Set<(event: LiveEvent<S, D>) => void>();
  readonly #listeners = new Set<() => void>();
  #seq = 0;

  constructor(options: LiveStreamOptions<S>) {
    this.#snapshot = options.snapshot;
    this.#capacity = options.capacity ?? 1024;
    this.#bunch = options.bunch ?? Infinity;
    this.#onSubscribers = options.onSubscribers;
  }

  get seq(): number {
    return this.#seq;
  }

  get subscriberCount(): number {
    return this.#subscribers.size;
  }

  /** Records a delta. Call it after the state `snapshot()` reads has changed. */
  publish(data: D): void {
    this.#seq += 1;
    this.#recent.push({ seq: this.#seq, data });
    if (this.#recent.length > this.#capacity) this.#recent.shift();
    const event: LiveEvent<S, D> = { type: "delta", stream: this.id, seq: this.#seq, data };
    for (const subscriber of this.#subscribers) subscriber(event);
    for (const listener of this.#listeners) listener();
  }

  /** Calls `listener` after each delta, for as long as Loom runs: whatever else depends on this. */
  onPublished(listener: () => void): void {
    this.#listeners.add(listener);
  }

  /**
   * Events for one subscriber: the deltas after `resumeFrom` when this stream
   * still has them, otherwise a snapshot; then every new delta. Ends when
   * `signal` aborts, or when the subscriber falls `capacity` events behind (it
   * then reconnects and resumes); with `bunch` it gets a snapshot long before.
   */
  async *follow(
    resumeFrom: string | undefined,
    signal?: AbortSignal,
  ): AsyncGenerator<LiveEvent<S, D>, void, void> {
    const queue: LiveEvent<S, D>[] = [];
    let wake: (() => void) | null = null;
    /** Gets a snapshot next, which has all that would have waited. */
    let isBehind = false;
    const enqueue = (event: LiveEvent<S, D>) => {
      if (queue.length >= this.#bunch) isBehind = true;
      if (isBehind) queue.length = 0;
      else queue.push(event);
      wake?.();
    };
    const onAbort = () => wake?.();

    // Everything up to the first `yield` runs synchronously, so no delta can
    // fall between the replay (or snapshot) and the subscription.
    this.#subscribers.add(enqueue);
    signal?.addEventListener("abort", onAbort);
    queue.push(...this.#initialEvents(resumeFrom));
    this.#onSubscribers?.(this.#subscribers.size);
    try {
      for (;;) {
        if (signal?.aborted) return;
        if (isBehind) {
          isBehind = false;
          queue.push(...this.#initialEvents(undefined));
        }
        const next = queue.shift();
        if (next) {
          yield next;
          if (queue.length > this.#capacity) return;
          continue;
        }
        await new Promise<void>((resolve) => (wake = resolve));
        wake = null;
      }
    } finally {
      this.#subscribers.delete(enqueue);
      signal?.removeEventListener("abort", onAbort);
      this.#onSubscribers?.(this.#subscribers.size);
    }
  }

  #initialEvents(resumeFrom: string | undefined): LiveEvent<S, D>[] {
    const from = parseResumeToken(resumeFrom);
    const oldest = this.#recent[0]?.seq ?? this.#seq + 1;
    const canReplay =
      from !== null && from.stream === this.id && from.seq <= this.#seq && from.seq >= oldest - 1;
    if (!canReplay) {
      return [{ type: "snapshot", stream: this.id, seq: this.#seq, data: this.#snapshot() }];
    }
    return this.#recent
      .filter((entry) => entry.seq > from.seq)
      .map((entry) => ({ type: "delta", stream: this.id, seq: entry.seq, data: entry.data }));
  }
}
