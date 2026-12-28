// Turns a table-backed list into a subscription: a snapshot read from the
// table, then a delta for each change, numbered by the LiveStream underneath.
// Whoever writes the table reports the change here after the write commits.

import type { ListDelta } from "@loom/contract";
import { LiveStream, type LiveStreamOptions } from "./live-stream.ts";

export class LiveList<T extends { id: string }> {
  readonly stream: LiveStream<T[], ListDelta<T>>;

  /** `load` reads the whole list from its table, in display order. */
  constructor(load: () => T[], options: Omit<LiveStreamOptions<T[]>, "snapshot"> = {}) {
    this.stream = new LiveStream<T[], ListDelta<T>>({ snapshot: load, ...options });
  }

  /** An item was added or changed. */
  upserted(item: T): void {
    this.stream.publish({ type: "upsert", item });
  }

  removed(id: string): void {
    this.stream.publish({ type: "remove", id });
  }

  /** Snapshot, then deltas; see LiveStream.follow. */
  follow(resumeFrom: string | undefined, signal?: AbortSignal) {
    return this.stream.follow(resumeFrom, signal);
  }
}
