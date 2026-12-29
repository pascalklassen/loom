// The files this device keeps until they are sent, whole, in IndexedDB: localStorage,
// which holds the words typed beside them (pages/unsent.ts), has no room for one. Each
// is there once, by its id, whichever window added it, with the Pages that show it: out
// of the last of them it needs no sending any more.

export interface KeptFile {
  id: string;
  /** For what is said about it. */
  name: string;
  file: Blob;
  /** "messages" stands for a message that waits for it. */
  pageIds: string[];
}

const [database, store] = ["loom", "files-to-send"];

/** One question to the database, which is opened for it, and is made the first time. */
async function ask<T>(
  mode: IDBTransactionMode,
  question: (files: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(database, 1);
    opening.addEventListener("upgradeneeded", () =>
      opening.result.createObjectStore(store, { keyPath: "id" }),
    );
    opening.addEventListener("success", () => resolve(opening.result));
    opening.addEventListener("error", () => reject(opening.error!));
  });
  try {
    const asked = db.transaction(store, mode);
    const request = question(asked.objectStore(store));
    // Only then is it kept: a device without room says so at the very end.
    await new Promise<void>((resolve, reject) => {
      asked.addEventListener("complete", () => resolve());
      asked.addEventListener("abort", () => reject(asked.error ?? request.error!));
    });
    return request.result;
  } finally {
    db.close();
  }
}

/** Changes what is kept of one. Null: no more. */
const change = (id: string, next: (now: KeptFile | undefined) => KeptFile | null) =>
  ask("readwrite", (files) => {
    const asked = files.get(id) as IDBRequest<KeptFile | undefined>;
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

export async function letGoOf(id: string): Promise<void> {
  // What can't be removed is found to have arrived at the next start.
  await ask("readwrite", (files) => files.delete(id)).catch(() => {});
}

export const keptFiles = (): Promise<KeptFile[]> =>
  ask<KeptFile[]>("readonly", (files) => files.getAll()).catch(() => []);

export const keptFile = (id: string): Promise<KeptFile | undefined> =>
  ask<KeptFile | undefined>("readonly", (files) => files.get(id)).catch(() => undefined);
