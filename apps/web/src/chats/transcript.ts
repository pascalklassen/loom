// A Transcript as the Chat screen shows it: rows, folded from the entries the
// server sends. A row is one thing on screen: the person's message, a block of
// text, a tool call with its result, a Waiting point, what a turn changed, how it
// ended, or a notice. Entries that only move state (a turn starting) make no
// row. While a turn runs each of its edits is a row; when it ends, one summary
// of the Pages and the files takes their place.

import type {
  AnsweringClient,
  SentAttachment,
  SentMention,
  SentPassage,
  Session,
  ToolEdit,
  ToolPage,
  ToolPageChange,
  TranscriptEntry,
  TurnVerdict,
  UndonePage,
  WaitingAnswer,
  WaitingPoint,
} from "@loom/contract";

/** A file a turn changed, with every edit of it, in order. */
export interface ChangedFile {
  path: string;
  edits: ToolEdit[];
}

/** A Page a turn changed, by its last title, with what each call did to it, in order. */
export interface ChangedPage {
  id: string;
  title: string;
  /** The Database it was a row of. */
  rowOf?: ToolPage["rowOf"];
  changes: ToolPageChange[];
}

/** Loom's name for a turn, and when it began. */
export interface Turn {
  id: string;
  at: number;
}

export type TranscriptRow =
  /** The person's message, with its pictures and files. */
  | {
      kind: "user";
      id: string;
      text: string;
      attachments: SentAttachment[];
      /** The names of images of the checkout, and of a message from before Loom kept them. */
      images: string[];
      /** The names of files of such a message. */
      files: string[];
      /** The Pages it mentions, and the words of Pages that went along. */
      mentions?: SentMention[];
      passages?: SentPassage[];
      /** Its Workspace's Source, when it brought Claude what was changed in that. */
      sourceChanged?: { pageId: string; title: string };
    }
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
      result?: {
        isError: boolean;
        output: string;
        /** What a tool of Loom's own found, read or changed. */
        pages?: ToolPage[];
        /** How many a search found in all. */
        found?: number;
      };
      /** It waits for the person to allow it. */
      asks?: true;
      /** Its turn ended before it did. */
      cutOff?: true;
    }
  | {
      kind: "changes";
      id: string;
      pages: ChangedPage[];
      files: ChangedFile[];
      /** Which turn it was. Absent for one from before Loom named them, which can't be undone. */
      turn?: Turn;
      /** The Pages whose changes were undone, or done again since. */
      undone?: UndonePage[];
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
  /** Row ids in display order. A new array whenever a row is added or goes. */
  order: readonly string[];
  rows: Map<string, TranscriptRow>;
  /** The tool calls of the turn that runs, or of the last one. */
  turnCalls: string[];
  /** That turn, where Loom named it. */
  turn: Turn | null;
}

/** What one entry changed: the row it touched, and whether the order changed for it. */
export interface EntryEffect {
  rowId: string | null;
  added: boolean;
  /** Rows that changed besides: the tool calls it stopped, or one it is about. */
  others?: string[];
}

export function emptyTranscript(session: Session): TranscriptState {
  return { session, order: [], rows: new Map(), turnCalls: [], turn: null };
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
        attachments: event.attachments ?? [],
        images: event.images ?? [],
        files: event.files ?? [],
        ...(event.mentions ? { mentions: event.mentions } : {}),
        ...(event.passages ? { passages: event.passages } : {}),
        ...(event.sourceChanged ? { sourceChanged: event.sourceChanged } : {}),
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
      if (!existing) state.turnCalls.push(event.toolCallId);
      return put({
        kind: "tool",
        id: event.toolCallId,
        name: event.name,
        input: event.input,
        ...(event.edits ? { edits: event.edits } : {}),
        ...(event.parentToolCallId ? { parentId: event.parentToolCallId } : {}),
        ...(existing?.kind === "tool" && existing.result ? { result: existing.result } : {}),
        ...(existing?.kind === "tool" && existing.asks ? { asks: true } : {}),
      });
    }
    case "tool-result": {
      const row = state.rows.get(event.toolCallId);
      if (row?.kind !== "tool") return none;
      return put({
        ...row,
        ...(event.edits ? { edits: event.edits } : {}),
        result: {
          isError: event.isError,
          output: event.output,
          ...(event.pages ? { pages: event.pages } : {}),
          ...(event.found === undefined ? {} : { found: event.found }),
        },
      });
    }
    case "waiting":
      return {
        ...put({
          kind: "waiting",
          id: `waiting:${event.waitingPoint.id}`,
          point: event.waitingPoint,
          withdrawn: null,
          answered: null,
        }),
        ...askFirst(state, event.waitingPoint, true),
      };
    case "waiting-answered": {
      const row = state.rows.get(`waiting:${event.waitingId}`);
      if (row?.kind !== "waiting") return none;
      return {
        ...put({ ...row, answered: { answer: event.answer, by: event.by } }),
        ...askFirst(state, row.point, false),
      };
    }
    case "waiting-withdrawn": {
      const row = state.rows.get(`waiting:${event.waitingId}`);
      if (row?.kind !== "waiting") return none;
      return {
        ...put({ ...row, withdrawn: event.reason }),
        ...askFirst(state, row.point, false),
      };
    }
    case "turn-ended": {
      const { summary, cutOff } = closeTurn(state, `changes:${entry.seq}`);
      const effect =
        event.verdict === "success"
          ? { rowId: summary, added: summary !== null }
          : put({
              kind: "turn-end",
              id: `turn:${entry.seq}`,
              verdict: event.verdict,
              ...(event.error ? { error: event.error } : {}),
            });
      return cutOff.length > 0 ? { ...effect, others: cutOff } : effect;
    }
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
      state.turnCalls = [];
      state.turn = event.turn ? { id: event.turn, at: entry.at } : null;
      return none;
    case "turn-undone": {
      // The newest turns are at the end, and are undone the most.
      const rowId = state.order.findLast((id) => {
        const row = state.rows.get(id);
        return row?.kind === "changes" && row.turn?.id === event.turn;
      });
      const row = state.rows.get(rowId ?? "");
      if (row?.kind !== "changes") return none;
      const undone = new Map((row.undone ?? []).map((page) => [page.id, page]));
      for (const page of event.pages) undone.set(page.id, page);
      return put({ ...row, undone: [...undone.values()] });
    }
  }
}

/** Marks the tool call an approval is about as waiting for the person, or as no longer. */
function askFirst(
  state: TranscriptState,
  point: WaitingPoint,
  asks: boolean,
): Pick<EntryEffect, "others"> {
  const row = point.kind === "approval" && state.rows.get(point.toolCallId ?? "");
  if (!row || row.kind !== "tool") return {};
  const { asks: _asked, ...rest } = row;
  state.rows.set(row.id, asks ? { ...rest, asks } : rest);
  return { others: [row.id] };
}

/**
 * Puts one summary of the Pages and the files the turn changed in place of the
 * calls that did it: its row id, or null when the turn changed nothing. An edit that
 * failed stays a row of its own, and so does a call that never finished.
 */
function closeTurn(
  state: TranscriptState,
  id: string,
): { summary: string | null; cutOff: string[] } {
  const pages = new Map<string, ChangedPage>();
  const files = new Map<string, ChangedFile>();
  const summed = new Set<string>();
  const cutOff: string[] = [];
  for (const callId of state.turnCalls) {
    const row = state.rows.get(callId);
    if (row?.kind !== "tool") continue;
    if (!row.result) {
      state.rows.set(callId, { ...row, cutOff: true });
      cutOff.push(callId);
      continue;
    }
    for (const { id: pageId, title, rowOf, change } of row.result.pages ?? []) {
      if (!change) continue;
      summed.add(callId);
      const changes = [...(pages.get(pageId)?.changes ?? []), change];
      pages.set(pageId, { id: pageId, title, ...(rowOf ? { rowOf } : {}), changes });
    }
    if (!row.result.isError && row.edits?.length) {
      summed.add(callId);
      for (const edit of row.edits) {
        const file = files.get(edit.path) ?? { path: edit.path, edits: [] };
        file.edits.push(edit);
        files.set(edit.path, file);
      }
    }
  }
  state.turnCalls = [];
  if (summed.size === 0) return { summary: null, cutOff };
  state.rows.set(id, {
    kind: "changes",
    id,
    pages: [...pages.values()],
    files: [...files.values()],
    ...(state.turn ? { turn: state.turn } : {}),
  });
  state.order = [...state.order.filter((rowId) => !summed.has(rowId)), id];
  for (const callId of summed) state.rows.delete(callId);
  return { summary: id, cutOff };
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
