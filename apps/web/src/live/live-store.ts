// The home of live streams: a keyed store read through useSyncExternalStore. A
// write to one key wakes only that key's subscribers. A stream runs while at
// least one component reads its key.

import { useSyncExternalStore } from "react";
import { followLive, type LiveEvent, type LiveStatus } from "@loom/contract";

export interface LiveState<S> {
  status: LiveStatus;
  /** Undefined until the first snapshot. */
  value: S | undefined;
}

/** How to open one live stream and fold its deltas into a value. */
export interface LiveSource<S, D> {
  key: string;
  open: (resumeFrom: string | undefined, signal: AbortSignal) => AsyncIterable<LiveEvent<S, D>>;
  apply: (value: S, delta: D) => S;
}

/** Sees a stream's events as they arrive, for a reader that acts on them. */
export interface LiveObserver<S, D> {
  /** A snapshot: the first, or a fresh one after a gap, when deltas were missed. */
  snapshot?: (value: S) => void;
  delta?: (delta: D) => void;
}

interface Entry {
  state: LiveState<unknown>;
  listeners: Set<() => void>;
  observers: Set<LiveObserver<unknown, unknown>>;
  stop: (() => void) | null;
}

const initial: LiveState<never> = { status: "connecting", value: undefined };
const entries = new Map<string, Entry>();

function entryFor(key: string): Entry {
  let entry = entries.get(key);
  if (!entry) {
    entry = { state: initial, listeners: new Set(), observers: new Set(), stop: null };
    entries.set(key, entry);
  }
  return entry;
}

function write(entry: Entry, state: LiveState<unknown>): void {
  entry.state = state;
  for (const listener of entry.listeners) listener();
}

function subscribe<S, D>(source: LiveSource<S, D>, listener: () => void): () => void {
  const entry = entryFor(source.key);
  entry.listeners.add(listener);
  if (!entry.stop) {
    const abort = new AbortController();
    entry.stop = () => abort.abort();
    void followLive<S, D>(
      source.open,
      {
        snapshot: (value) => {
          write(entry, { ...entry.state, value });
          for (const observer of entry.observers) observer.snapshot?.(value);
        },
        delta: (delta) => {
          const value = entry.state.value as S | undefined;
          if (value !== undefined)
            write(entry, { ...entry.state, value: source.apply(value, delta) });
          for (const observer of entry.observers) observer.delta?.(delta);
        },
        status: (status) => write(entry, { ...entry.state, status }),
      },
      { signal: abort.signal },
    );
  }
  return () => {
    entry.listeners.delete(listener);
    // Stop a moment later, so a re-render or StrictMode's remount that
    // subscribes again at once keeps the stream instead of restarting it.
    setTimeout(() => {
      if (entry.listeners.size > 0 || entries.get(source.key) !== entry) return;
      entry.stop?.();
      entries.delete(source.key);
    }, 1000);
  };
}

/** The current state of a live stream, kept up to date while mounted. */
export function useLive<S, D>(source: LiveSource<S, D>): LiveState<S> {
  return useSyncExternalStore(
    (listener) => subscribe(source, listener),
    () => entryFor(source.key).state as LiveState<S>,
  );
}

/**
 * Keeps the stream running and tells `observer` its events, without a
 * render. Returns the cleanup.
 */
export function observeLive<S, D>(
  source: LiveSource<S, D>,
  observer: LiveObserver<S, D>,
): () => void {
  const unsubscribe = subscribe(source, () => {});
  const entry = entryFor(source.key);
  const seen = observer as LiveObserver<unknown, unknown>;
  entry.observers.add(seen);
  return () => {
    entry.observers.delete(seen);
    unsubscribe();
  };
}

/**
 * Puts a value under `key` with no stream behind it: a reader gets it and
 * nothing connects. For stories, whose data is seeded rather than served.
 * Returns the cleanup.
 */
export function seedLive<S>(key: string, value: S): () => void {
  const entry: Entry = {
    state: { status: "live", value },
    // Readers there already see it, as they would the server's next word.
    listeners: entries.get(key)?.listeners ?? new Set(),
    observers: new Set(),
    stop: () => {},
  };
  entries.set(key, entry);
  for (const listener of entry.listeners) listener();
  return () => {
    if (entries.get(key) === entry) entries.delete(key);
  };
}
