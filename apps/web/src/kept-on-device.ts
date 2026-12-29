// What this device keeps in IndexedDB, for what localStorage has no room for or may not
// lose: files that wait to be sent (attachments/kept-files.ts), and quick notes that do
// (quick-note/waiting/kept-notes.ts). Each kind has a database of its own, since another
// version of one would shut out the pages of Loom that are still open from before.

/** A store of `Value`s that only takes and gives those. */
interface Values<Value> {
  readonly transaction: IDBTransaction;
  get(key: string): IDBRequest<Value | undefined>;
  getAll(): IDBRequest<Value[]>;
  put(value: Value): IDBRequest<IDBValidKey>;
  delete(key: string): IDBRequest<undefined>;
}

export function keptOnDevice<Value>(database: string, store: string, keyPath: string) {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(database, 1);
      opening.addEventListener("upgradeneeded", () =>
        opening.result.createObjectStore(store, { keyPath }),
      );
      opening.addEventListener("success", () => resolve(opening.result));
      opening.addEventListener("error", () => reject(opening.error!));
    });
  return {
    /** One question to the database, which is opened for it, and is made the first time. */
    async ask<Answer>(
      mode: IDBTransactionMode,
      question: (values: Values<Value>) => IDBRequest<Answer>,
    ): Promise<Answer> {
      const db = await open();
      try {
        // On the disk before anyone says that it is kept: a phone's battery can end.
        const asked = db.transaction(store, mode, { durability: "strict" });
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
    },
  };
}
