// What a Date in a Page's text reminds of, over the wire and by a clock that is set by hand.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Reminded } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { PageWindow } from "../testing/page-window.ts";
import { lineOf, linkTo, styled, writtenPage, type Block } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let dataDir: string;
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
const at = (moment: string) => new Date(`${moment}:00`);
beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-text-reminders-"));
  server = await spawnServer([], { dataDir, clock: at("2027-01-10T08:00") });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "House" })).id;
});
afterEach(async () => {
  loom.close();
  await server.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

const date = (value: string): Block => ({ type: "date", attrs: { value } });
const todo = (checked: boolean, ...content: Block[]): Block => ({
  type: "taskList",
  content: [{ type: "taskItem", attrs: { checked }, content: [lineOf(...content)] }],
});
/** What an open Loom shows. */
async function open(): Promise<Reminded[]> {
  for await (const event of await loom.client.reminder.open()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The stream ended");
}
const titles = async () => (await open()).flatMap(({ rows }) => rows.map(({ title }) => title));
const told = () => server.reminded.map(({ title, body }) => [title, body]);

test("a line says itself at its time, once, and leads to its Page", async () => {
  const beans = await writtenPage(loom, { projectId }, "Beans");
  const plan = await writtenPage(loom, { projectId }, "Plan", [
    lineOf(
      styled("Sow the "),
      linkTo(beans.id),
      styled(" "),
      date("2027-01-10T14:30 -30m"),
      styled("."),
    ),
    // It says no reminder, so it is only a day.
    lineOf(styled("Rest "), date("2027-01-10")),
  ]);
  await server.setClock(at("2027-01-10T13:59"));
  expect(told()).toEqual([]);
  await server.setClock(at("2027-01-10T14:00"));
  expect(told()).toEqual([["Today, 14:30: Sow the Beans.", "Plan"]]);
  expect(server.reminded[0]).toMatchObject({ path: `/pages/${plan.id}` });
  await server.setClock(at("2027-01-10T14:10"));
  expect(told()).toHaveLength(1);
  const [shown] = await open();
  expect(shown).toMatchObject({ in: { id: plan.id, title: "Plan" }, day: "2027-01-10" });
  await loom.client.reminder.seen({ id: shown!.id });
  expect(await open()).toEqual([]);
});

test("what one text says at once is one message, and a checked to-do says nothing", async () => {
  await writtenPage(loom, { projectId }, "Tomorrow", [
    todo(false, styled("Pack "), date("2027-01-11 -1dT18:00")),
    todo(true, styled("Pay "), date("2027-01-11 -1dT18:00")),
    // Without words of its own it goes by its Page.
    lineOf(date("2027-01-11T07:00 -780m")),
  ]);
  await server.setClock(at("2027-01-10T18:00"));
  expect(told()).toEqual([["2 for tomorrow", "Pack, 07:00 Tomorrow"]]);
});

test("one that is taken out, or whose Page is in the Trash, goes from every window", async () => {
  const plan = await writtenPage(loom, { projectId }, "Plan", [
    lineOf(styled("Call Ada "), date("2027-01-10 -0dT09:00")),
  ]);
  const other = await writtenPage(loom, { projectId }, "Other", [
    lineOf(styled("Call Ben "), date("2027-01-10 -0dT09:00")),
  ]);
  await server.setClock(at("2027-01-10T09:00"));
  expect((await titles()).toSorted()).toEqual(["Call Ada", "Call Ben"]);
  await loom.client.page.remove({ pageId: other.id });
  await vi.waitFor(async () => expect(await titles()).toEqual(["Call Ada"]));
  const window = new PageWindow(loom, plan.id);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  window.eraseDate();
  await vi.waitFor(async () => expect(await titles()).toEqual([]));
  window.sync.close();
});

test("a line in a synced block says itself once, for the first of its Pages", async () => {
  const synced: Block = {
    type: "synced",
    attrs: { id: "11111111-1111-4111-8111-111111111111" },
    content: [lineOf(styled("Call the plumber "), date("2027-01-10T14:30 -30m"))],
  };
  const plan = await writtenPage(loom, { projectId }, "Plan", [synced]);
  const calls = await writtenPage(loom, { projectId }, "Calls", [synced]);
  await server.setClock(at("2027-01-10T14:00"));
  await vi.waitFor(async () => expect(await titles()).toEqual(["Call the plumber"]));
  expect((await open()).map((each) => each.in.id)).toEqual([plan.id]);
  // Where it also stands by itself, that says itself too.
  const own = lineOf(styled("Pay "), date("2027-01-10T16:00 -30m"));
  await writtenPage(loom, { projectId }, "Bills", [own]);
  await server.setClock(at("2027-01-10T15:30"));
  await vi.waitFor(async () => expect(await titles()).toEqual(["Call the plumber", "Pay"]));
  expect(calls.id).not.toBe(plan.id);
});
