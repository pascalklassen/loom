// Test helper: Databases that link to one another, set up by the person's own calls, with
// Formulas read by the names of every Database, as a window reads them.

import type { DatabaseListed, ListDelta, LiveEvent, Property, RowValues } from "@loom/contract";
import { applyListDelta } from "@loom/contract";
import { formulasAmong } from "@loom/databases";
import type { WsClient } from "./ws-client.ts";

/** What every Database is called and has, followed as a window does. */
export class DatabaseList {
  all: DatabaseListed[] = [];

  static async open({ client }: WsClient): Promise<DatabaseList> {
    const list = new DatabaseList();
    const events = await client.database.list();
    const first = await events.next();
    if (first.done || first.value.type !== "snapshot") throw new Error("It didn't open");
    list.all = first.value.data;
    void list.#follow(events).catch(() => {});
    return list;
  }

  async #follow(
    events: AsyncIterable<LiveEvent<DatabaseListed[], ListDelta<DatabaseListed>>>,
  ): Promise<void> {
    for await (const event of events) {
      this.all = event.type === "delta" ? applyListDelta(this.all, event.data) : event.data;
    }
  }

  get(id: string): DatabaseListed | undefined {
    return this.all.find((each) => each.id === id);
  }

  property(databaseId: string, name: string): Property {
    return this.get(databaseId)!.properties.find((each) => each.name === name)!;
  }

  /** A line as it is kept, or what is wrong with it. */
  read(databaseId: string, line: string) {
    return formulasAmong(this.all).read(line, { database: databaseId });
  }

  /** The Formula a Property is, by today's names. */
  formula(databaseId: string, name: string) {
    return formulasAmong(this.all).of(this.property(databaseId, name).id);
  }
}

/** A Database with these Properties. A Formula is given as it is kept, or as a line to read with `list`. */
export async function databaseOf(
  { client }: WsClient,
  projectId: string,
  title: string,
  properties: { name: string; type: Property["type"]; linksTo?: string; single?: true }[],
): Promise<{ id: string; ids: Record<string, string> }> {
  const place = { projectId, workspaceId: null, parentId: null };
  const { id } = await client.page.create({ ...place, title, database: true });
  const ids: Record<string, string> = {};
  for (const { name, type, ...limits } of properties) {
    const { property } = await client.database.addProperty({ databaseId: id, name, type });
    ids[name] = property.id;
    if (limits.linksTo ?? limits.single) {
      await client.database.changeProperty({ databaseId: id, propertyId: property.id, ...limits });
    }
  }
  return { id, ids };
}

/** A row of it, with values by the names of its Properties. */
export async function rowIn(
  { client }: WsClient,
  projectId: string,
  database: { id: string; ids: Record<string, string> },
  title: string,
  values: RowValues = {},
) {
  return client.page.create({
    projectId,
    workspaceId: null,
    parentId: database.id,
    title,
    values: Object.fromEntries(
      Object.entries(values).map(([name, value]) => [database.ids[name]!, value]),
    ),
  });
}
