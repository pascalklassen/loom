// The quick notes that wait on this device until Loom has them, each whole, with the id and
// the time it was given as it was saved. Its files are kept beside those of Pages
// (attachments/kept-files.ts), under `filesOf` it.

import type { QuickNote } from "@loom/contract";
import { forQuickNote } from "../../attachments/kept-files.ts";
import { keptOnDevice } from "../../kept-on-device.ts";

export interface WaitingNote {
  note: QuickNote;
  /** What the Database is called that it goes to as a Task, for what is said about it. */
  database: string | null;
  /** Loom has its words, and the Page they went to shows its files, which are still on their way. */
  isWritten: boolean;
}

const { ask } = keptOnDevice<WaitingNote>("loom-quick-notes", "waiting", "note.id");
const windows = new BroadcastChannel("loom.quick-notes");

/** What the files of one are kept for, in the place of a Page's id. */
export const filesOf = ({ note }: WaitingNote): string => forQuickNote(note.id);

/** Every one, in the order they were written. */
export const waitingNotes = async (): Promise<WaitingNote[]> => {
  const notes = await ask("readonly", (waiting) => waiting.getAll()).catch(() => []);
  return notes.toSorted((a, b) => a.note.writtenAt - b.note.writtenAt);
};

/** Keeps one, or what has changed about it. Throws when this device doesn't take it. */
export async function keepNote(waiting: WaitingNote): Promise<void> {
  await ask("readwrite", (notes) => notes.put(waiting));
  tellWindows();
}

export async function letGoOfNote({ note }: WaitingNote): Promise<void> {
  // What can't be removed is sent again, and written once all the same.
  await ask("readwrite", (notes) => notes.delete(note.id)).catch(() => {});
  tellWindows();
}

/**
 * Whether this device keeps anything for later: a private window doesn't, nor does one
 * without room, or with its storage turned off. Asked by keeping one that never shows.
 */
export async function keepsNotes(): Promise<boolean> {
  // A private window of Firefox takes it all, and loses it as it closes. This it hasn't.
  if (!("serviceWorker" in navigator)) return false;
  const id = `trial-${crypto.randomUUID()}`;
  const trial = { note: { id }, database: " ".repeat(10_000) } as unknown as WaitingNote;
  return ask("readwrite", (notes) => {
    notes.put(trial);
    return notes.delete(id);
  }).then(
    () => true,
    () => false,
  );
}

const tellWindows = () =>
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel has none
  windows.postMessage("changed");

/** Hears of what another window has kept, or has sent. */
export function onOtherWindows(listener: () => void): () => void {
  windows.addEventListener("message", listener);
  return () => windows.removeEventListener("message", listener);
}
