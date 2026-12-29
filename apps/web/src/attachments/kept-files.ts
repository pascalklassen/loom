// The files this device keeps until they are sent, whole, in IndexedDB: localStorage,
// which holds the words typed beside them (pages/unsent.ts), has no room for one. Each
// is there once, by its id, whichever window added it, with the Pages that show it: out
// of the last of them it needs no sending any more. One of a quick note stays after it was
// sent too, until that note is written.

import { keptOnDevice } from "../kept-on-device.ts";

export interface KeptFile {
  id: string;
  /** For what is said about it. */
  name: string;
  file: Blob;
  /** "messages" stands for a message that waits for it, `forQuickNote` for a quick note. */
  pageIds: string[];
  /** Loom has it, and only quick notes still hold it here. */
  hasArrived?: boolean;
}

/** What a quick note holds its files as, in the place of a Page's id. */
export const forQuickNote = (id: string): string => `${quickNotes}${id}`;
const quickNotes = "quick-note:";

const { ask } = keptOnDevice<KeptFile>("loom", "files-to-send", "id");

/** Changes what is kept of one. Null: no more. */
const change = (id: string, next: (now: KeptFile | undefined) => KeptFile | null) =>
  ask("readwrite", (files) => {
    const asked = files.get(id);
    asked.addEventListener("success", () => {
      const after = next(asked.result);
      try {
        if (after) files.put(after);
        else files.delete(id);
      } catch {
        // What can't be kept leaves what was there.
        files.transaction.abort();
      }
    });
    return asked;
  });

/** Keeps one for this Page. False when this device has no room for it, or the browser lets nothing be kept. */
export async function keepFile(kept: Omit<KeptFile, "pageIds">, pageId: string): Promise<boolean> {
  try {
    await change(kept.id, (now) => ({
      ...kept,
      pageIds: [...new Set([...(now?.pageIds ?? []), pageId])],
    }));
    return true;
  } catch {
    return false;
  }
}

/** This Page no longer shows it. It goes with the last one that does. */
export async function goneFrom(id: string, pageId: string): Promise<void> {
  await change(id, (now) => {
    const pageIds = (now?.pageIds ?? []).filter((each) => each !== pageId);
    return now && pageIds.length > 0 ? { ...now, pageIds } : null;
  }).catch(() => {});
}

/** A place more that holds one which this device keeps, if it does. */
export async function alsoFor(id: string, place: string): Promise<void> {
  await change(id, (now) =>
    now ? { ...now, pageIds: [...new Set([...now.pageIds, place])] } : null,
  ).catch(() => {});
}

/** Loom has it. */
export async function arrived(id: string): Promise<void> {
  await change(id, (now) => {
    const pageIds = (now?.pageIds ?? []).filter((each) => each.startsWith(quickNotes));
    return now && pageIds.length > 0 ? { ...now, pageIds, hasArrived: true } : null;
  }).catch(() => {});
}

export async function letGoOf(id: string): Promise<void> {
  // What can't be removed is found to have arrived at the next start.
  await ask("readwrite", (files) => files.delete(id)).catch(() => {});
}

export const keptFiles = (): Promise<KeptFile[]> =>
  ask("readonly", (files) => files.getAll()).catch(() => []);

export const keptFile = (id: string): Promise<KeptFile | undefined> =>
  ask("readonly", (files) => files.get(id)).catch(() => undefined);
