// The demo stream behind `system.ticks`: one counter per rate, shared by every
// subscriber at that rate. A counter with no subscribers stops after a while.

import type { Tick, TicksSnapshot } from "@loom/contract";
import { LiveStream } from "./live-stream.ts";

interface Counter {
  stream: LiveStream<TicksSnapshot, Tick>;
  timer: NodeJS.Timeout;
  idleTicks: number;
}

export class Ticker {
  readonly #counters = new Map<number, Counter>();
  readonly #idleStopMs: number;

  constructor(options: { idleStopMs?: number } = {}) {
    this.#idleStopMs = options.idleStopMs ?? 30_000;
  }

  /** The stream counting `rate` times a second, started on first use. */
  stream(rate: number): LiveStream<TicksSnapshot, Tick> {
    const existing = this.#counters.get(rate);
    if (existing) return existing.stream;

    let count = 0;
    const stream = new LiveStream<TicksSnapshot, Tick>({ snapshot: () => ({ rate, count }) });
    const intervalMs = 1000 / rate;
    const counter: Counter = {
      stream,
      idleTicks: 0,
      timer: setInterval(() => {
        count += 1;
        stream.publish({ count, at: Date.now() });
        counter.idleTicks = stream.subscriberCount === 0 ? counter.idleTicks + 1 : 0;
        if (counter.idleTicks * intervalMs >= this.#idleStopMs) this.#stop(rate);
      }, intervalMs),
    };
    counter.timer.unref();
    this.#counters.set(rate, counter);
    return stream;
  }

  close(): void {
    for (const rate of this.#counters.keys()) this.#stop(rate);
  }

  #stop(rate: number): void {
    const counter = this.#counters.get(rate);
    if (!counter) return;
    clearInterval(counter.timer);
    this.#counters.delete(rate);
  }
}
