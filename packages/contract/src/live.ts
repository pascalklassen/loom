// Live streams: the shape every subscription sends, and the client loop that
// follows one across reconnects (docs/decisions/one-wire.md, "Transport").
//
// A subscription sends a snapshot first, then deltas. Each event names the
// stream instance it came from and carries a sequence number. A client that
// loses the connection reopens with `resumeFrom` (the last stream and seq it
// applied). The server then replays the deltas after that seq, or sends a fresh
// snapshot when it no longer has them or the stream instance changed.

import { eventIterator } from "@orpc/contract";
import { z } from "zod";

export function liveEvent<S extends z.ZodType, D extends z.ZodType>(snapshot: S, delta: D) {
  const header = { stream: z.string().min(1), seq: z.int().nonnegative() };
  return z.discriminatedUnion("type", [
    z.object({ type: z.literal("snapshot"), ...header, data: snapshot }),
    z.object({ type: z.literal("delta"), ...header, data: delta }),
  ]);
}

/** The output schema of a subscription procedure. */
export function liveOutput<S extends z.ZodType, D extends z.ZodType>(snapshot: S, delta: D) {
  return eventIterator(liveEvent(snapshot, delta));
}

export type LiveEvent<S, D> =
  | { type: "snapshot"; stream: string; seq: number; data: S }
  | { type: "delta"; stream: string; seq: number; data: D };

/** Where a client stands in a stream: `"<stream>:<seq>"`. */
export function resumeToken(stream: string, seq: number): string {
  return `${stream}:${seq}`;
}

export function parseResumeToken(
  token: string | undefined,
): { stream: string; seq: number } | null {
  if (token === undefined) return null;
  const colon = token.lastIndexOf(":");
  const seq = Number(token.slice(colon + 1));
  if (colon <= 0 || !Number.isSafeInteger(seq) || seq < 0) return null;
  return { stream: token.slice(0, colon), seq };
}

export type LiveStatus = "connecting" | "live" | "reconnecting";

export interface FollowLiveHandlers<S, D> {
  snapshot(data: S, seq: number): void;
  delta(data: D, seq: number): void;
  status?(status: LiveStatus): void;
}

export interface FollowLiveOptions {
  signal?: AbortSignal;
  /** Delay before a retry, given the failures in a row before it (from 0). Default: 250 ms doubling to 5 s. */
  retryDelay?: (failures: number) => number;
}

/**
 * Follows a live stream until `signal` aborts or the server ends the stream.
 * `open` starts one subscription; it is called again after every failure, with
 * the token of the last event applied. Every delta reaches `handlers` at most
 * once and in order; a gap ends the attempt and reopens from the last seq.
 */
export async function followLive<S, D>(
  open: (resumeFrom: string | undefined, signal: AbortSignal) => AsyncIterable<LiveEvent<S, D>>,
  handlers: FollowLiveHandlers<S, D>,
  options: FollowLiveOptions = {},
): Promise<void> {
  const { signal } = options;
  const retryDelay = options.retryDelay ?? ((failures) => Math.min(250 * 2 ** failures, 5000));
  let position: { stream: string; seq: number } | null = null;
  let status: LiveStatus | null = null;
  const setStatus = (next: LiveStatus) => {
    if (next === status) return;
    status = next;
    handlers.status?.(next);
  };

  setStatus("connecting");
  let failures = 0;
  for (;;) {
    if (signal?.aborted) return;
    const attemptAbort = new AbortController();
    const stopAttempt = () => attemptAbort.abort();
    signal?.addEventListener("abort", stopAttempt, { once: true });
    let gap = false;
    try {
      const token: string | undefined = position
        ? resumeToken(position.stream, position.seq)
        : undefined;
      const events: AsyncIterable<LiveEvent<S, D>> = open(token, attemptAbort.signal);
      for await (const event of events) {
        if (event.type === "snapshot") {
          position = { stream: event.stream, seq: event.seq };
          handlers.snapshot(event.data, event.seq);
        } else {
          if (!position || event.stream !== position.stream || event.seq <= position.seq) continue;
          if (event.seq !== position.seq + 1) {
            gap = true;
            break;
          }
          position = { stream: event.stream, seq: event.seq };
          handlers.delta(event.data, event.seq);
        }
        setStatus("live");
        failures = 0;
      }
      if (!gap) return; // the server ended the stream
    } catch {
      // The connection or the call failed; retry below.
    } finally {
      // Not attemptAbort.abort(): an attempt that ended needs no cancel, and
      // its transport may already be closed. A `break` cancels through the
      // iterator's return().
      signal?.removeEventListener("abort", stopAttempt);
    }
    if (signal?.aborted) return;
    setStatus("reconnecting");
    await sleep(retryDelay(failures), signal);
    failures += 1;
  }
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
  });
}
