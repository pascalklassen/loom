// A Transcript as the Chat screen shows it: rows, folded from the entries the
// server sends (plan step 4.5). A row is one thing on screen: the person's
// message, a block of text, a tool call with its result, a Waiting point, how
// a turn ended, or a notice. Entries that only move state (a turn starting)
// make no row.

import type {
  AnsweringClient,
  Session,
  ToolEdit,
  TranscriptEntry,
  TurnVerdict,
  WaitingAnswer,
  WaitingPoint,
} from "@loom/contract";

export type TranscriptRow =
  /** The person's message, with the names of the images sent with it. */
  | { kind: "user"; id: string; text: string; images: string[] }
  | { kind: "text"; id: string; text: string; thinking: boolean; streaming: boolean }
  | {
      kind: "tool";
      id: string;
      name: string;
      input: Record<string, unknown>;
      edits?: ToolEdit[];
      /** Set on a subagent's calls. */
      parentId?: string;
      /** Undefined while the tool runs. */
      result?: { isError: boolean; output: string };
    }
  | {
      kind: "waiting";
      id: string;
      point: WaitingPoint;
      /** Why it can no longer be answered, or null while it waits. */
      withdrawn: "turn-ended" | "process-ended" | null;
      /** The answer that won it, and where it was given. */
      answered: { answer: WaitingAnswer; by: AnsweringClient } | null;
    }
  | { kind: "turn-end"; id: string; verdict: Exclude<TurnVerdict, "success">; error?: string }
  | { kind: "notice"; id: string; level: "info" | "warning" | "error"; text: string };

export interface TranscriptState {
  session: Session;
  /** Row ids in display order. A new array whenever a row is added. */
  order: readonly string[];
  rows: Map<string, TranscriptRow>;
}

/** What one entry changed: the row it touched, and whether that row is new. */
export interface EntryEffect {
  rowId: string | null;
  added: boolean;
}

export function emptyTranscript(session: Session): TranscriptState {
  return { session, order: [], rows: new Map() };
}

/** Folds one entry into `state`, in place. Rows are replaced, never mutated. */
export function applyEntry(state: TranscriptState, entry: TranscriptEntry): EntryEffect {
  const { event } = entry;
  const put = (row: TranscriptRow): EntryEffect => {
    const added = !state.rows.has(row.id);
    state.rows.set(row.id, row);
    if (added) state.order = [...state.order, row.id];
    return { rowId: row.id, added };
  };
  const none: EntryEffect = { rowId: null, added: false };

  switch (event.type) {
    case "user-message":
      return put({
        kind: "user",
        id: `user:${entry.seq}`,
        text: event.text,
        images: event.images ?? [],
      });
    case "text-delta": {
      const row = state.rows.get(event.blockId);
      const text = row?.kind === "text" ? row.text + event.text : event.text;
      return put({
        kind: "text",
        id: event.blockId,
        text,
        thinking: event.kind === "thinking",
        streaming: true,
      });
    }
    case "text":
      return put({
        kind: "text",
        id: event.blockId,
        text: event.text,
        thinking: event.kind === "thinking",
        streaming: false,
      });
    case "tool-call": {
      const existing = state.rows.get(event.toolCallId);
      return put({
        kind: "tool",
        id: event.toolCallId,
        name: event.name,
        input: event.input,
        ...(event.edits ? { edits: event.edits } : {}),
        ...(event.parentToolCallId ? { parentId: event.parentToolCallId } : {}),
        ...(existing?.kind === "tool" && existing.result ? { result: existing.result } : {}),
      });
    }
    case "tool-result": {
      const row = state.rows.get(event.toolCallId);
      if (row?.kind !== "tool") return none;
      return put({ ...row, result: { isError: event.isError, output: event.output } });
    }
    case "waiting":
      return put({
        kind: "waiting",
        id: `waiting:${event.waitingPoint.id}`,
        point: event.waitingPoint,
        withdrawn: null,
        answered: null,
      });
    case "waiting-answered": {
      const row = state.rows.get(`waiting:${event.waitingId}`);
      if (row?.kind !== "waiting") return none;
      return put({ ...row, answered: { answer: event.answer, by: event.by } });
    }
    case "waiting-withdrawn": {
      const row = state.rows.get(`waiting:${event.waitingId}`);
      if (row?.kind !== "waiting") return none;
      return put({ ...row, withdrawn: event.reason });
    }
    case "turn-ended":
      if (event.verdict === "success") return none;
      return put({
        kind: "turn-end",
        id: `turn:${entry.seq}`,
        verdict: event.verdict,
        ...(event.error ? { error: event.error } : {}),
      });
    case "notice":
      return put({
        kind: "notice",
        id: `notice:${entry.seq}`,
        level: event.level,
        text: event.text,
      });
    case "agent-error":
      return put({ kind: "notice", id: `notice:${entry.seq}`, level: "error", text: event.text });
    case "ended":
      if (!event.error) return none;
      return put({ kind: "notice", id: `notice:${entry.seq}`, level: "error", text: event.error });
    case "turn-started":
      return none;
  }
}

/** The rows of a whole Transcript, as a snapshot gives it. */
export function foldTranscript(
  session: Session,
  entries: readonly TranscriptEntry[],
): TranscriptState {
  const state = emptyTranscript(session);
  for (const entry of entries) applyEntry(state, entry);
  return state;
}
