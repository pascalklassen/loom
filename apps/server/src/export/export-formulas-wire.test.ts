// What Formulas give in an export over the wire where that depends on more than the row:
// on Pages of another Database, and on the day the export is made.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { plainView } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseList, databaseOf, rowIn } from "../testing/linked-databases.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
let outside: string;
beforeAll(async () => {
  outside = mkdtempSync(join(tmpdir(), "loom-export-formulas-"));
  server = await spawnServer([], { clock: new Date(2026, 11, 29, 9) });
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  rmSync(outside, { recursive: true, force: true });
});

const table = (row: string) => `| Title | Hours |\n| --- | --- |\n${row}\n`;

/** The text of one Page as an export of it alone has it. */
async function exported(pageId: string, title: string): Promise<string> {
  const folder = mkdtempSync(join(outside, "to-"));
  const started = await loom.client.export.start({
    as: "markdown",
    of: { kind: "page", id: pageId },
    folder,
  });
  if (!started.began) throw new Error("It didn't begin");
  for await (const { data } of await loom.client.export.status()) {
    if (data?.id !== started.status.id || data.state === "running") continue;
    expect(data.state).toBe("done");
    return readFileSync(join(data.folder!, `${title}.md`), "utf8");
  }
  throw new Error("The stream ended");
}

test("A View in a Page goes by Formulas that follow links, as they are on the day of the export", async () => {
  const { client } = loom;
  const list = await DatabaseList.open(loom);
  const { id: projectId } = await client.project.add({ name: "Plans" });
  const { id: elsewhere } = await client.project.add({ name: "Work" });
  const specs = await databaseOf(loom, projectId, "Specs", []);
  const tasks = await databaseOf(loom, elsewhere, "Tasks", [
    { name: "Spec", type: "pages", linksTo: specs.id, single: true },
    { name: "Hours", type: "number" },
    { name: "Due", type: "date" },
  ]);
  await vi.waitFor(() => expect(list.property(tasks.id, "Due")).toBeDefined());
  const formula = async (name: string, line: string) => {
    const read = list.read(specs.id, line);
    if (!read.formula) throw new Error(read.problem.message);
    const { stored } = read.formula;
    const asked = { databaseId: specs.id, name, type: "formula", formula: stored } as const;
    return (await client.database.addProperty(asked)).property.id;
  };
  const hours = await formula("Hours", "SUM([Tasks].[Hours])");
  const late = await formula("Late", "COUNTIF([Tasks].[Due],TODAY()-1)>0");
  const boat = await rowIn(loom, projectId, specs, "Boat");
  const shed = await rowIn(loom, projectId, specs, "Shed");
  const task = (title: string, spec: string, held: number, due: string) =>
    rowIn(loom, elsewhere, tasks, title, { Spec: [spec], Hours: held, Due: due });
  await task("Hull", boat.id, 3, "2026-12-28");
  await task("Mast", boat.id, 4, "2027-01-20");
  await task("Roof", shed.id, 5, "2026-12-29");
  const attrs = {
    database: specs.id,
    ...plainView,
    filters: [{ property: late, test: "ticked" }],
    shown: [hours],
  };
  const page = await writtenPage(loom, { projectId }, "Today", [{ type: "view", attrs }]);

  expect(await exported(page.id, "Today")).toContain(table("| Boat | 7 |"));
  await server.setClock(new Date(2026, 11, 30, 0, 1));
  expect(await exported(page.id, "Today")).toContain(table("| Shed | 5 |"));
});
