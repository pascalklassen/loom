// What kept-on-device.ts keeps, in memory, for the tests, which have no IndexedDB. In place
// of that: `vi.mock("./kept-on-device.ts", () => import("./kept-in-memory.ts"))`.

/** The device: `isFull` is one without room, which only says so at the very end. */
export const device = { isFull: false };

export function keptOnDevice<Value>(_database: string, _store: string, keyPath: string) {
  let values = new Map<string, Value>();
  const keyOf = (value: Value) =>
    // oxlint-disable-next-line typescript/no-explicit-any -- any path into any value
    keyPath.split(".").reduce((at: any, part) => at[part], value) as string;
  return {
    async ask<Answer>(
      _mode: IDBTransactionMode,
      question: (asked: object) => IDBRequest<Answer>,
    ): Promise<Answer> {
      await Promise.resolve();
      const now = new Map(values);
      let isAborted = false;
      const requests: (() => void)[] = [];
      const request = (answers: () => unknown) => {
        const asked = Object.assign(new EventTarget(), { result: undefined as unknown });
        requests.push(() => {
          asked.result = answers();
          asked.dispatchEvent(new Event("success"));
        });
        return asked;
      };
      const asked = question({
        transaction: { abort: () => (isAborted = true) },
        get: (key: string) => request(() => now.get(key)),
        getAll: () => request(() => [...now.values()]),
        put(value: Value) {
          const copy = structuredClone(value);
          return request(() => {
            isAborted ||= device.isFull;
            now.set(keyOf(copy), copy);
          });
        },
        delete: (key: string) => request(() => void now.delete(key)),
      });
      while (requests.length > 0) requests.shift()!();
      if (isAborted) throw new DOMException("No room", "QuotaExceededError");
      values = now;
      return asked.result;
    },
  };
}
