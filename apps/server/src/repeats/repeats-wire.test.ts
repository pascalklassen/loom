// Templates that make rows by themselves, over the wire and by a clock that is set by hand.
// Which days are planned is tested as a rule (`packages/databases/src/repeats.test.ts`), and
// what Claude does with it in src/tools/repeats-wire.test.ts.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  rowsIn,
  type Day,
  type Page,
  type PropertyType,
  type Repeat,
  type TrashEntry,
} from "@loom/contract";
import { readPage, stepsBetween, type PageDoc } from "@loom/pages";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { line } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let dataDir: string;
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
const morningOf = (day: Day) => new Date(`${day}T08:00:00`);
/** Starts Loom on this day, on what it had before. */
async function start(day: Day) {
  server = await spawnServer([], { dataDir, clock: morningOf(day) });
  loom = await connectClient(server);
}
async function quit() {
  loom.close();
  await server.stop();
}
beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-repeats-"));
  await start("2027-01-10");
  projectId = (await loom.client.project.add({ name: "House" })).id;
});
afterEach(async () => {
  await quit();
  rmSync(dataDir, { recursive: true, force: true });
});

async function now<T>(stream: AsyncIterable<{ type: string; data: unknown }>): Promise<T> {
  for await (const event of stream) if (event.type === "snapshot") return event.data as T;
  throw new Error("The stream ended");
}
const pages = async () => now<Page[]>(await loom.client.page.list());
const trash = async () => now<TrashEntry[]>(await loom.client.trash.list());

const within = (parentId: string | null) => ({ projectId, workspaceId: null, parentId });

type Snapshot = { doc: PageDoc; version: number };
const opened = async (pageId: string) =>
  now<Snapshot>(await loom.client.page.subscribe({ pageId }));
const saysOf = async (pageId: string) => readPage((await opened(pageId)).doc).textContent;
/** Has a Page say this, whatever it said. */
async function write(pageId: string, says: string) {
  const { doc, version } = await opened(pageId);
  const steps = stepsBetween(readPage(doc), readPage({ type: "doc", content: [line(says)] }));
  const written = steps.map((step) => step.toJSON() as { stepType: string });
  await loom.client.page.write({ pageId, client: "test", version, steps: written });
}

/** A Database with a Date, a Number and a Status, and a Template with a text and an amount. */
async function bills() {
  const { client } = loom;
  const { id: databaseId } = await client.page.create({
    ...within(null),
    title: "Bills",
    database: true,
  });
  const add = async (name: string, type: PropertyType) =>
    (await client.database.addProperty({ databaseId, name, type })).property;
  const due = await add("Due", "date");
  const amount = await add("Amount", "number");
  const status = await add("Status", "status");
  const template = await client.page.create({
    ...within(databaseId),
    title: "Water",
    template: true,
  });
  const fill = (page: string, values: Record<string, string | number | null>) =>
    client.database.setValues({ rows: [{ page, values }] });
  await client.page.setIcon({ pageId: template.id, icon: "💧" });
  await write(template.id, "Read the meter");
  await fill(template.id, { [amount.id]: 40 });
  const firsts: Repeat = {
    every: 1,
    unit: "month",
    monthday: 1,
    from: "2027-01-01",
    date: due.id,
    ahead: 60,
  };
  const rows = async () => rowsIn(await pages(), { id: databaseId });
  /** The rows by the day each is due. */
  const byDay = async () => {
    const window = await DatabaseWindow.open(loom, databaseId);
    return new Map((await rows()).map((row) => [String(window.values(row.id)[due.id]), row]));
  };
  return {
    databaseId,
    template,
    ids: { due: due.id, amount: amount.id, status: status.id },
    todo: status.options![0]!.id,
    firsts,
    add,
    fill,
    rows,
    byDay,
    days: async () => [...(await byDay()).keys()],
    holds: async (row: Page) => (await DatabaseWindow.open(loom, databaseId)).values(row.id),
    repeat: (repeat: Repeat | null, of = template.id) =>
      client.database.setRepeat({ databaseId, template: of, repeat }),
  };
}
type Bills = Awaited<ReturnType<typeof bills>>;
const expectDue = ({ days }: Pick<Bills, "days">, ...expected: Day[]) =>
  vi.waitFor(async () => expect((await days()).toSorted()).toEqual(expected), { timeout: 3_000 });

test("a Template makes its rows ahead, each with the day it is for, and says that it did", async () => {
  const those = await bills();
  const { template, ids, firsts, repeat, byDay, holds, todo } = those;
  await repeat(firsts);
  await expectDue(those, "2027-02-01", "2027-03-01");
  const row = (await byDay()).get("2027-02-01")!;
  expect(row).toMatchObject({ title: "Water", icon: "💧" });
  expect(await holds(row)).toEqual({
    [ids.due]: "2027-02-01",
    [ids.amount]: 40,
    [ids.status]: todo,
  });
  expect(await saysOf(row.id)).toBe("Read the meter");
  const { client } = loom;
  expect(await client.database.madeBy({ pageId: row.id })).toEqual({
    template: template.id,
    day: "2027-02-01",
  });
  expect(await client.database.madeBy({ pageId: template.id })).toBeNull();
  const [version] = await client.page.versions({ pageId: row.id });
  expect(version).toMatchObject({
    by: { kind: "loom" },
    reason: { type: "did", what: "Made by the Template “Water”" },
  });
  // At midnight the next one comes, and nothing else.
  await server.setClock(morningOf("2027-01-30"));
  await expectDue(those, "2027-02-01", "2027-03-01");
  await server.setClock(morningOf("2027-02-01"));
  await expectDue(those, "2027-02-01", "2027-03-01", "2027-04-01");
});

test("what was planned while Loom was off is there when it starts", async () => {
  const those = await bills();
  await those.repeat({
    ...those.firsts,
    unit: "week",
    weekdays: [4],
    from: "2027-01-10",
    ahead: 0,
  });
  await quit();
  await start("2027-01-30");
  await expectDue(those, "2027-01-14", "2027-01-21", "2027-01-28");
  const made = await those.rows();
  await quit();
  await start("2027-01-30");
  expect(await those.rows()).toEqual(made);
  // Loom starts three times in it.
}, 20_000);

test("rows to come take over what changes in their Template, but for what someone changed", async () => {
  const those = await bills();
  const { template, ids, firsts, repeat, byDay, fill, holds } = those;
  await repeat(firsts);
  await expectDue(those, "2027-02-01", "2027-03-01");
  const before = await byDay();
  const [first, second] = [before.get("2027-02-01")!, before.get("2027-03-01")!];
  await fill(first.id, { [ids.amount]: 55 });
  await fill(template.id, { [ids.amount]: 42 });
  const { client } = loom;
  await client.page.update({ pageId: template.id, title: "Water and sewage", client: "here" });
  await vi.waitFor(async () => {
    expect((await holds(second))[ids.amount]).toBe(42);
    const titles = (await those.rows()).map(({ title }) => title);
    expect(titles).toEqual(["Water and sewage", "Water and sewage"]);
  });
  expect((await holds(first))[ids.amount]).toBe(55);
  // One that is over stays as it was.
  await server.setClock(morningOf("2027-03-02"));
  await expectDue(those, "2027-02-01", "2027-03-01", "2027-04-01", "2027-05-01");
  await fill(template.id, { [ids.amount]: 43 });
  const next = (await byDay()).get("2027-04-01")!;
  await vi.waitFor(async () => expect((await holds(next))[ids.amount]).toBe(43));
  expect((await holds(second))[ids.amount]).toBe(42);
});

test("rows are called by their own day where the Template's title asks for it, and follow it", async () => {
  const { client } = loom;
  const { databaseId, template, ids, firsts, byDay } = await bills();
  await client.database.setRepeat({ databaseId, template: template.id, repeat: firsts });
  const titles = async () =>
    [...(await byDay())].map(([day, { title }]) => [day, title]).toSorted();
  await vi.waitFor(async () => {
    expect(await titles()).toEqual([
      ["2027-02-01", "Water"],
      ["2027-03-01", "Water"],
    ]);
  });
  const retitle = (pageId: string, title: string) =>
    client.page.update({ pageId, client: "test", title });
  await retitle(template.id, 'Water {TEXT([Due],"mmmm")}: {Amount}');
  await vi.waitFor(async () => {
    expect(await titles()).toEqual([
      ["2027-02-01", "Water February: 40"],
      ["2027-03-01", "Water March: 40"],
    ]);
  });
  // One with a title of its own keeps that, and the others go on with the Template's values.
  const february = (await byDay()).get("2027-02-01")!;
  await retitle(february.id, "Water, as read");
  await client.database.setValues({
    rows: [{ page: template.id, values: { [ids.amount]: 45 } }],
  });
  await vi.waitFor(async () => {
    expect(await titles()).toEqual([
      ["2027-02-01", "Water, as read"],
      ["2027-03-01", "Water March: 45"],
    ]);
  });
});

test("rows that aren't planned any more go, and come back with Undo; a changed one stays", async () => {
  const those = await bills();
  const { firsts, repeat, byDay, ids, fill } = those;
  await repeat({ ...firsts, ahead: 90 });
  await expectDue(those, "2027-02-01", "2027-03-01", "2027-04-01");
  const before = await byDay();
  await fill(before.get("2027-03-01")!.id, { [ids.amount]: 12 });
  const { changes } = await repeat({ ...firsts, monthday: 15, ahead: 30 });
  await expectDue(those, "2027-01-15", "2027-03-01");
  expect((await trash()).map(({ by }) => by)).toEqual([{ kind: "loom" }, { kind: "loom" }]);
  const { client } = loom;
  await client.database.takeBack({ changes });
  await expectDue(those, "2027-02-01", "2027-03-01", "2027-04-01");
  expect((await byDay()).get("2027-02-01")).toMatchObject({ id: before.get("2027-02-01")!.id });
  // One that someone wrote on is changed too.
  await write(before.get("2027-04-01")!.id, "Paid in cash");
  // Without a repeat the same: what someone took back from the Trash is theirs then.
  await repeat(null);
  await expectDue(those, "2027-03-01", "2027-04-01");
  await client.trash.restore({ id: before.get("2027-02-01")!.id });
  await repeat({ ...firsts, monthday: 20, ahead: 0 });
  await server.setClock(morningOf("2027-01-12"));
  await expectDue(those, "2027-02-01", "2027-03-01", "2027-04-01");
});

test("a row somebody deleted isn't made again, not even once it is gone for good", async () => {
  const those = await bills();
  const { firsts, repeat, byDay } = those;
  await repeat(firsts);
  await expectDue(those, "2027-02-01", "2027-03-01");
  const { client } = loom;
  const { id } = (await byDay()).get("2027-02-01")!;
  await client.page.remove({ pageId: id });
  await server.setClock(morningOf("2027-01-11"));
  await expectDue(those, "2027-03-01");
  await client.trash.deleteForGood({ ids: [id] });
  await server.setClock(morningOf("2027-02-01"));
  await expectDue(those, "2027-03-01", "2027-04-01");
  expect((await byDay()).get("2027-02-01")).toBeUndefined();
});

test.each(["Database", "Project", "Template"] as const)(
  "a %s in the Trash makes no rows, and catches up once it is back",
  async (what) => {
    const those = await bills();
    const { firsts, repeat, databaseId, template } = those;
    await repeat({ ...firsts, monthday: 10, ahead: 0 });
    // It has looked by then, and knows from which day on to catch up.
    await expectDue(those, "2027-01-10");
    const { client } = loom;
    const id = { Database: databaseId, Project: projectId, Template: template.id }[what];
    if (what === "Project") await client.project.remove({ id });
    else await client.page.remove({ pageId: id });
    await server.setClock(morningOf("2027-02-12"));
    await client.trash.restore({ id });
    // It is made then, not before.
    await expectDue(those, "2027-01-10", "2027-02-10");
    const row = (await those.byDay()).get("2027-02-10")!;
    expect(row.createdAt).toBeGreaterThanOrEqual(morningOf("2027-02-12").getTime());
  },
);

test("a row that repeats stands for its first day, and stays as it is", async () => {
  const those = await bills();
  const { databaseId, ids, firsts, fill, repeat, byDay, holds } = those;
  const { client } = loom;
  const row = await client.page.create({
    projectId,
    workspaceId: null,
    parentId: databaseId,
    title: "Rent",
  });
  await fill(row.id, { [ids.due]: "2027-01-12", [ids.amount]: 900 });
  const monthly = { ...firsts, monthday: 12, from: "2027-01-12", ahead: 70 };
  const { template, changes } = await client.database.repeatRow({
    pageId: row.id,
    repeat: monthly,
  });
  expect(template).toMatchObject({ title: "Rent", parentId: databaseId, template: template.id });
  await expectDue(those, "2027-01-12", "2027-02-12", "2027-03-12");
  expect(await client.database.madeBy({ pageId: row.id })).toBeNull();
  expect((await holds((await byDay()).get("2027-03-12")!))[ids.amount]).toBe(900);
  // Another plan takes away those Loom made, not the row it began with.
  await repeat({ ...monthly, monthday: 20 }, template.id);
  await expectDue(those, "2027-01-12", "2027-01-20", "2027-02-20", "2027-03-20");
  await repeat(monthly, template.id);
  await expectDue(those, "2027-01-12", "2027-02-12", "2027-03-12");
  // Its Undo, whichever of the two comes first.
  await client.page.remove({ pageId: template.id });
  await client.database.takeBack({ changes });
  await expectDue(those, "2027-01-12");
});

test("a row that repeats gives its time and its end to all that come, and its Template can change them", async () => {
  const those = await bills();
  const { databaseId, template, ids, firsts, fill, repeat } = those;
  const { client } = loom;
  const row = await client.page.create({ ...within(databaseId), title: "Standup" });
  await fill(row.id, { [ids.due]: "2027-01-12T09:00/2027-01-12T09:15" });
  const { template: own } = await client.database.repeatRow({
    pageId: row.id,
    repeat: { ...firsts, monthday: 12, from: "2027-01-12", ahead: 40 },
  });
  await expectDue(those, "2027-01-12T09:00/2027-01-12T09:15", "2027-02-12T09:00/2027-02-12T09:15");
  await fill(own.id, { [ids.due]: "2027-01-12T10:00" });
  await expectDue(those, "2027-01-12T09:00/2027-01-12T09:15", "2027-02-12T10:00");
  await repeat(null, own.id);

  // A Template with a plain day says nothing of a time.
  await fill(template.id, { [ids.due]: "2026-05-05" });
  await repeat({ ...firsts, ahead: 30 });
  await vi.waitFor(async () => expect(await those.days()).toContain("2027-02-01"));
});

test("an option or a Property that goes changes no row in anyone's name", async () => {
  const those = await bills();
  const { databaseId, ids, firsts, repeat, todo } = those;
  await repeat(firsts);
  await expectDue(those, "2027-02-01", "2027-03-01");
  const { client } = loom;
  const { option } = await client.database.addOption({
    databaseId,
    propertyId: ids.status,
    name: "Open",
    part: "todo",
  });
  await client.database.removeOption({ databaseId, propertyId: ids.status, optionId: todo });
  await client.database.removeProperty({ databaseId, propertyId: ids.amount });
  const [row] = await those.rows();
  await vi.waitFor(async () => expect((await those.holds(row!))[ids.status]).toBe(option.id));
  await repeat(null);
  await expectDue(those);
  expect(await trash()).toHaveLength(3);
});

test("is refused where it can't work", async () => {
  const those = await bills();
  const { firsts, repeat, ids } = those;
  await expect(repeat({ ...firsts, until: "2026-12-01" })).rejects.toThrow("end before it begins");
  await expect(repeat({ ...firsts, date: ids.amount })).rejects.toThrow("Only a Date");
  const other = (await those.rows())[0]?.id ?? those.databaseId;
  await expect(repeat(firsts, other)).rejects.toThrow("no such Template");
  // A day has one note, and "Today" makes it.
  const { client } = loom;
  const daily = await client.dailyNotes.keepIn({ projectId });
  const note = await client.page.create({ ...within(daily.id), title: "Day", template: true });
  const each: Repeat = { every: 1, unit: "day", from: "2027-01-10", ahead: 0 };
  await expect(
    client.database.setRepeat({ databaseId: daily.id, template: note.id, repeat: each }),
  ).rejects.toThrow("keeps the daily notes");
});

/** Contracts that say when they begin and end and what they cost, and a Template of a bill for each. */
async function contracts(those: Bills) {
  const { client } = loom;
  const { id } = await client.page.create({ ...within(null), title: "Contracts", database: true });
  const add = async (name: string, type: PropertyType) =>
    (await client.database.addProperty({ databaseId: id, name, type })).property.id;
  const its = {
    start: await add("Start", "date"),
    end: await add("End", "date"),
    cost: await add("Cost", "number"),
  };
  const by = (await those.add("Contract", "pages")).id;
  await client.database.changeProperty({
    databaseId: those.databaseId,
    propertyId: by,
    linksTo: id,
  });
  const each = {
    by,
    begins: its.start,
    ends: its.end,
    takes: [{ property: those.ids.amount, from: its.cost }],
  };
  const { monthday: _its, ...firsts } = those.firsts;
  return {
    id,
    its,
    by,
    each,
    monthly: { ...firsts, each } satisfies Repeat,
    contract: async (title: string, values: Record<string, string | number>) => {
      const row = await client.page.create({ ...within(id), title });
      await those.fill(row.id, values);
      return row;
    },
    /** Each row as "title, day, amount". */
    says: async () => {
      const window = await DatabaseWindow.open(loom, those.databaseId);
      return (await those.rows())
        .map((row) => {
          const { [those.ids.due]: day, [those.ids.amount]: amount } = window.values(row.id);
          return [row.title, day, amount].join(", ");
        })
        .toSorted();
    },
  };
}
const expectSays = ({ says }: { says: () => Promise<string[]> }, ...expected: string[]) =>
  vi.waitFor(async () => expect(await says()).toEqual(expected), { timeout: 3_000 });

test("a Template makes rows for each row of another Database, from its first day until its last", async () => {
  const { client } = loom;
  const those = await bills();
  const other = await contracts(those);
  const { its, monthly, by } = other;
  const gym = await other.contract("Gym", { [its.start]: "2026-06-15", [its.cost]: 30 });
  await other.contract("Later", { [its.cost]: 5 });
  await client.page.update({ pageId: those.template.id, client: "test", title: "{Contract} bill" });
  await those.repeat(monthly);
  await expectSays(other, "Gym bill, 2027-01-15, 30", "Gym bill, 2027-02-15, 30");
  const [first] = await those.rows();
  expect((await those.holds(first!))[by]).toEqual([gym.id]);

  // A new one gets its own, and what it says is taken over where the Template says nothing else.
  const phone = await other.contract("Phone", { [its.start]: "2027-02-01" });
  await expectSays(
    other,
    "Gym bill, 2027-01-15, 30",
    "Gym bill, 2027-02-15, 30",
    "Phone bill, 2027-02-01, 40",
    "Phone bill, 2027-03-01, 40",
  );

  // What changes there follows, and what is after its end goes.
  await those.fill(phone.id, { [its.cost]: 12 });
  await those.fill(gym.id, { [its.end]: "2027-01-31" });
  await client.page.update({ pageId: gym.id, client: "test", title: "Fitness" });
  await expectSays(
    other,
    "Fitness bill, 2027-01-15, 30",
    "Phone bill, 2027-02-01, 12",
    "Phone bill, 2027-03-01, 12",
  );

  // In the Trash it takes them along, and brings them back.
  await client.page.remove({ pageId: phone.id });
  await expectSays(other, "Fitness bill, 2027-01-15, 30");
  const [entry] = (await trash()).filter(({ id }) => id === phone.id);
  expect(entry).toBeDefined();
  await client.trash.restore({ id: entry!.id });
  await expectSays(
    other,
    "Fitness bill, 2027-01-15, 30",
    "Phone bill, 2027-02-01, 12",
    "Phone bill, 2027-03-01, 12",
  );

  await those.repeat(null);
  await expectSays(other);
});

test("a day that has passed keeps what it cost then, and each goes by a Formula's day too", async () => {
  const { client } = loom;
  const those = await bills();
  const other = await contracts(those);
  const { its, monthly, each } = other;
  const { property } = await client.database.addProperty({
    databaseId: other.id,
    name: "Counts from",
    type: "formula",
    formula: "if([Cost] > 10, [Start])",
  });
  const gym = await other.contract("Gym", { [its.start]: "2026-06-10", [its.cost]: 30 });
  const cheap = await other.contract("Cheap", { [its.start]: "2026-06-10", [its.cost]: 5 });
  await those.repeat({ ...monthly, ahead: 0, each: { ...each, begins: property.id } });
  await expectSays(other, "Water, 2027-01-10, 30");
  await server.setClock(morningOf("2027-01-11"));
  await those.fill(gym.id, { [its.cost]: 35 });
  await server.setClock(morningOf("2027-02-10"));
  await expectSays(other, "Water, 2027-01-10, 30", "Water, 2027-02-10, 35");
  await those.fill(cheap.id, { [its.cost]: 11 });
  await expectSays(
    other,
    "Water, 2027-01-10, 30",
    "Water, 2027-02-10, 11",
    "Water, 2027-02-10, 35",
  );
  expect(await those.rows()).toHaveLength(3);
});

test("two Databases that make rows for each other's rows don't go on for ever", async () => {
  const { client } = loom;
  const those = await bills();
  const other = await contracts(those);
  const back = (
    await client.database.addProperty({ databaseId: other.id, name: "Bill", type: "pages" })
  ).property.id;
  await client.database.changeProperty({
    databaseId: other.id,
    propertyId: back,
    linksTo: those.databaseId,
  });
  const { id: template } = await client.page.create({
    ...within(other.id),
    title: "Again",
    template: true,
  });
  const daily: Repeat = { every: 1, unit: "day", from: "2027-01-10", ahead: 0 };
  await client.database.setRepeat({
    databaseId: other.id,
    template,
    repeat: { ...daily, each: { by: back } },
  });
  await other.contract("Gym", {});
  await those.repeat({ ...daily, date: those.ids.due, each: { by: other.by } });
  await expectSays(other, "Water, 2027-01-10, 40");
  // It is asked again after each of its own changes.
  await new Promise((resolve) => setTimeout(resolve, 800));
  await expectSays(other, "Water, 2027-01-10, 40");
  expect(rowsIn(await pages(), { id: other.id })).toHaveLength(1);
});

test("in a duplicate of its Database a Template goes on beside the rows that were copied", async () => {
  const { client } = loom;
  const those = await bills();
  await those.repeat(those.firsts);
  await expectDue(those, "2027-02-01", "2027-03-01");
  await client.page.remove({ pageId: (await those.byDay()).get("2027-03-01")!.id });
  const copy = await client.page.duplicate({ pageId: those.databaseId });
  const due = async () => {
    const window = await DatabaseWindow.open(loom, copy.id);
    const { id } = window.setup!.properties.find(({ name }) => name === "Due")!;
    return rowsIn(await pages(), copy)
      .map((row) => window.values(row.id)[id])
      .toSorted();
  };
  // It makes no second one, nor what the person had deleted.
  await new Promise((resolve) => setTimeout(resolve, 800));
  expect(await due()).toEqual(["2027-02-01"]);
  await server.setClock(morningOf("2027-02-10"));
  await vi.waitFor(async () => expect(await due()).toEqual(["2027-02-01", "2027-04-01"]));
  await expectDue(those, "2027-02-01", "2027-04-01");
});
