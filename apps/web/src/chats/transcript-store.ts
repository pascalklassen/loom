// The home of open Transcripts: a keyed store, so a streamed delta wakes only
// the row it grows. Each Session has keys for its record, its row order, its
// stream status, and each row. A Session's stream runs while anything reads one
// of its keys.

import { createContext, useContext, useSyncExternalStore } from "react";
import {
  followLive,
  type LiveEvent,
  type LiveStatus,
  type Session,
  type SessionDelta,
  type SessionSnapshot,
} from "@loom/contract";
import { streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";
import {
  applyEntry,
  foldTranscript,
  type TranscriptRow,
  type TranscriptState,
} from "./transcript.ts";

export type OpenSession = (
  sessionId: string,
  resumeFrom: string | undefined,
  signal: AbortSignal,
) => AsyncIterable<LiveEvent<SessionSnapshot, SessionDelta>>;

type Listener = () => void;
const noRows: readonly string[] = [];

interface Followed {
  state: TranscriptState | null;
  status: LiveStatus;
  /** Key → listeners: `session`, `order`, `status`, `row:<id>`, or `rows` for any of them. */
  listeners: Map<string, Set<Listener>>;
  stop: () => void;
}

export interface TranscriptStore {
  subscribe(sessionId: string, key: string, listener: Listener): () => void;
  session(sessionId: string): Session | undefined;
  order(sessionId: string): readonly string[];
  /** The Waiting point rows' ids, in order; the same array until a row is added. */
  waiting(sessionId: string): readonly string[];
  row(sessionId: string, rowId: string): TranscriptRow | undefined;
  status(sessionId: string): LiveStatus;
}

export function createTranscriptStore(open: OpenSession): TranscriptStore {
  const followed = new Map<string, Followed>();
  /** Row order → its Waiting point rows, so a read returns the same array. */
  const waitingByOrder = new WeakMap<readonly string[], readonly string[]>();

  const notify = (entry: Followed, key: string) => {
    for (const listener of entry.listeners.get(key) ?? []) listener();
  };
  const notifyAll = (entry: Followed) => {
    for (const listeners of entry.listeners.values()) for (const listener of listeners) listener();
  };

  const follow = (sessionId: string): Followed => {
    const abort = new AbortController();
    const entry: Followed = {
      state: null,
      status: "connecting",
      listeners: new Map(),
      stop: () => abort.abort(),
    };
    void followLive<SessionSnapshot, SessionDelta>(
      (resumeFrom, signal) => open(sessionId, resumeFrom, signal),
      {
        snapshot: (data) => {
          entry.state = foldTranscript(data.session, data.entries);
          notifyAll(entry);
        },
        delta: (delta) => {
          const state = entry.state;
          if (!state) return;
          if (delta.type === "session") {
            state.session = delta.session;
            notify(entry, "session");
            return;
          }
          const effect = applyEntry(state, delta.entry);
          for (const rowId of [effect.rowId, ...(effect.others ?? [])]) {
            if (rowId) notify(entry, `row:${rowId}`);
          }
          notify(entry, "rows");
          if (effect.added) notify(entry, "order");
        },
        status: (status) => {
          entry.status = status;
          notify(entry, "status");
        },
      },
      { signal: abort.signal },
    );
    return entry;
  };

  return {
    subscribe(sessionId, key, listener) {
      let entry = followed.get(sessionId);
      if (!entry) {
        entry = follow(sessionId);
        followed.set(sessionId, entry);
      }
      const keyed = entry.listeners.get(key) ?? new Set();
      keyed.add(listener);
      entry.listeners.set(key, keyed);
      const current = entry;
      return () => {
        keyed.delete(listener);
        if (keyed.size === 0) current.listeners.delete(key);
        // Stop a moment later, so a remount that subscribes again keeps the stream.
        setTimeout(() => {
          if (current.listeners.size > 0 || followed.get(sessionId) !== current) return;
          current.stop();
          followed.delete(sessionId);
        }, 1000);
      };
    },
    session: (sessionId) => followed.get(sessionId)?.state?.session,
    order: (sessionId) => followed.get(sessionId)?.state?.order ?? noRows,
    waiting: (sessionId) => {
      const state = followed.get(sessionId)?.state;
      if (!state) return noRows;
      let ids = waitingByOrder.get(state.order);
      if (!ids) {
        ids = state.order.filter((id) => state.rows.get(id)?.kind === "waiting");
        waitingByOrder.set(state.order, ids);
      }
      return ids;
    },
    row: (sessionId, rowId) => followed.get(sessionId)?.state?.rows.get(rowId),
    status: (sessionId) => followed.get(sessionId)?.status ?? "connecting",
  };
}

const serverTranscripts = createTranscriptStore((sessionId, resumeFrom, signal) =>
  streamOf(client.session.subscribe({ sessionId }, { lastEventId: resumeFrom, signal })),
);

/** Which store the Chat screen reads; tests give their own. */
export const TranscriptStoreContext = createContext<TranscriptStore>(serverTranscripts);

function useKey<T>(sessionId: string, key: string, read: (store: TranscriptStore) => T): T {
  const store = useContext(TranscriptStoreContext);
  return useSyncExternalStore(
    (listener) => store.subscribe(sessionId, key, listener),
    () => read(store),
  );
}

/** The Session as its own stream reports it; undefined until the first snapshot. */
export function useChatSession(sessionId: string): Session | undefined {
  return useKey(sessionId, "session", (store) => store.session(sessionId));
}

/** Row ids in order; a new array only when a row is added. */
export function useTranscriptOrder(sessionId: string): readonly string[] {
  return useKey(sessionId, "order", (store) => store.order(sessionId));
}

/** A Session's Waiting point rows, answered and withdrawn ones included. */
export function useWaitingRows(sessionId: string): readonly string[] {
  return useKey(sessionId, "order", (store) => store.waiting(sessionId));
}

export function useTranscriptRow(sessionId: string, rowId: string): TranscriptRow | undefined {
  return useKey(sessionId, `row:${rowId}`, (store) => store.row(sessionId, rowId));
}

export function useTranscriptStatus(sessionId: string): LiveStatus {
  return useKey(sessionId, "status", (store) => store.status(sessionId));
}
