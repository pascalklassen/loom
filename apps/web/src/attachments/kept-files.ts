// The files this device keeps until they are sent, whole, in IndexedDB: localStorage,
// which holds the words typed beside them (pages/unsent.ts), has no room for one. Each
// is there once, by its id, whichever window added it.

export interface KeptFile {
  id: string;
  /** For what is said about it. */
  name: string;
  file: Blob;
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

/** False when this device has no room for it, or the browser lets nothing be kept. */
export async function keepFile(kept: KeptFile): Promise<boolean> {
  try {
    await ask("readwrite", (files) => files.put(kept));
    return true;
  } catch {
    return false;
  }
}

export async function letGoOf(id: string): Promise<void> {
  // What can't be removed is found to have arrived at the next start.
  await ask("readwrite", (files) => files.delete(id)).catch(() => {});
}

export const keptFiles = (): Promise<KeptFile[]> =>
  ask<KeptFile[]>("readonly", (files) => files.getAll()).catch(() => []);
