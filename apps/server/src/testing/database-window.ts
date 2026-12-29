// Test helper: a window with a Database open, which follows its setup and what
// its rows hold as the app's do, and counts what it was told.

import type {
  DatabaseDelta,
  DatabaseSetup,
  DatabaseSnapshot,
  LiveEvent,
  RowValues,
} from "@loom/contract";
import type { WsClient } from "./ws-client.ts";

export class DatabaseWindow {
  setup: DatabaseSetup | null = null;
  readonly #rows = new Map<string, RowValues>();
  readonly deltas: DatabaseDelta[] = [];

  /** Resolves once it is open. It stays so for as long as its connection. */
  static async open({ client }: WsClient, databaseId: string): Promise<DatabaseWindow> {
    const window = new DatabaseWindow();
    const events = await client.database.subscribe({ databaseId });
    const first = await events.next();
    if (first.done || first.value.type !== "snapshot") throw new Error("It didn't open");
    window.#take(first.value.data);
    void window.#follow(events).catch(() => {});
    return window;
  }

  async #follow(events: AsyncIterable<LiveEvent<DatabaseSnapshot, DatabaseDelta>>): Promise<void> {
    for await (const event of events) {
      if (event.type === "delta") this.deltas.push(event.data);
      this.#take(event.data);
    }
  }

  #take({ setup, rows = [] }: DatabaseDelta): void {
    if (setup) this.setup = setup;
    for (const { page, values } of rows) this.#rows.set(page, values);
  }

  /** The names of its Properties, in order. */
  get names(): string[] {
    return this.setup!.properties.map(({ name }) => name);
  }

  /** The same by their ids. */
  values(rowId: string): RowValues {
    return this.#rows.get(rowId) ?? {};
  }

  /** What a row holds, by the names of the Properties. */
  holds(row: { id: string }): Record<string, unknown> {
    const values = this.#rows.get(row.id) ?? {};
    return Object.fromEntries(
      this.setup!.properties.flatMap(({ id, name }) => (id in values ? [[name, values[id]]] : [])),
    );
  }
}
