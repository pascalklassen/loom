// How the quick notes that wait reach Loom. A context, so that a story brings a server of
// its own.

import type { QuickNote, QuickNoteAnswer } from "@loom/contract";
import { createContext } from "react";
import { client } from "../../rpc/client.ts";
import { isLoomThere, type LoomIs } from "./loom-there.ts";

export interface NotesServer {
  /** Never throws, and never hangs. */
  isThere: () => Promise<LoomIs>;
  /** Writes one, once however often it is sent. Never hangs. */
  write: (note: QuickNote) => Promise<QuickNoteAnswer>;
}

/** It may have to make the day's note first. */
const writeMs = 15_000;

export const loomNotes: NotesServer = {
  isThere: () => isLoomThere(),
  write: (note) => client.quickNote.write(note, { signal: AbortSignal.timeout(writeMs) }),
};

export const NotesServerContext = createContext(loomNotes);
