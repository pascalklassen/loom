// A Workspace's git status, sent as it changes (plan step 8.9,
// docs/decisions/stack-and-tooling.md): recomputed a short while after its
// files or its index change, and published only when it differs from what was
// published last. Recomputes never overlap.

import type { GitStatus } from "@loom/contract";

/** Quiet time after the last poke before the status is read again. */
export const gitStatusDebounceMs = 250;

export interface GitStatusFeedOptions {
  /** Reads the status now. */
  read: () => Promise<GitStatus>;
  publish: (status: GitStatus) => void;
  debounceMs?: number;
}

export class GitStatusFeed {
  readonly #read: () => Promise<GitStatus>;
  readonly #publish: (status: GitStatus) => void;
  readonly #debounceMs: number;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #running: Promise<unknown> = Promise.resolve();
  #last: string | null = null;
  #closed = false;

  constructor(options: GitStatusFeedOptions) {
    this.#read = options.read;
    this.#publish = options.publish;
    this.#debounceMs = options.debounceMs ?? gitStatusDebounceMs;
  }

  /** Something may have changed it: read it again after the debounce. */
  poke(): void {
    if (this.#closed) return;
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.now().catch((error: unknown) => console.error("[git] reading a status:", error));
    }, this.#debounceMs);
  }

  /** Reads it now, after any read that runs, publishes it if it changed, and returns it. */
  now(): Promise<GitStatus> {
    const next = this.#running.then(async () => {
      const status = await this.#read();
      const text = JSON.stringify(status);
      if (text !== this.#last && !this.#closed) {
        this.#last = text;
        this.#publish(status);
      }
      return status;
    });
    this.#running = next.catch(() => {});
    return next;
  }

  /**
   * Drops a read a poke asked for that hasn't started, and resolves once the
   * one that runs has finished. Pokes after it are taken as usual.
   */
  async settle(): Promise<void> {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    await this.#running;
  }

  /** Stops pokes; a read that runs may still finish, without publishing. */
  close(): void {
    this.#closed = true;
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }
}
