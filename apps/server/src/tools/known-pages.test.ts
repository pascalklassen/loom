// What an agent knows of Pages, without a server: which parts it may change, and what it
// knows after its own calls (docs/adr/0008-pages-live-in-looms-database.md).

import type { DatabaseSetup, Property, RowValues, View } from "@loom/contract";
import { newView } from "@loom/databases";
import { docOf, readMarkdown } from "@loom/pages/markdown";
import { beforeEach, expect, test } from "vitest";
import { KnownPages, type Known } from "./known-pages.ts";
import type { DatabaseAt, SetupPart } from "./known-setup.ts";

let known: Known;
beforeEach(() => {
  known = new KnownPages().of("chat");
});

const text = (markdown: string) => docOf(readMarkdown(markdown));
const property = (id: string, name = id): Property => ({
  ...({ id, name, type: "text", position: 0 } as Property),
});
const view = (id: string, name = id): View => ({ ...newView({ name, shown: [] }, 0, ""), id });
const setup = (more: Partial<DatabaseSetup> = {}): DatabaseSetup => ({
  properties: [property("wood"), property("shop")],
  views: [view("table")],
  ...more,
});
const at = (of: DatabaseSetup, rows: DatabaseAt["rows"] = new Map()): DatabaseAt => ({
  setup: of,
  rows,
});
const readDatabase = (of: DatabaseSetup) =>
  known.set("boats", { title: "Boats", text: null, setup: of });

test("another title is refused once the Page is called otherwise than the agent knows", () => {
  known.saw({ id: "page", title: "Plan" });
  known.mayRetitle({ id: "page", title: "Plan" });
  expect(() => known.mayRetitle({ id: "page", title: "Plans" })).toThrow(
    "title was changed since you read it",
  );
});

test("values are refused one by one: what it isn't about may have changed", () => {
  known.saw({ id: "row", title: "Skiff" }, new Map([["wood", "oak"]]));
  known.mayGive("row", ["wood"], { wood: "oak", shop: "theirs" });
  expect(() => known.mayGive("row", ["wood"], { wood: "ash" })).toThrow("changed since you read");
  // One it wasn't told of is taken for empty.
  known.mayGive("row", ["shop"], {});
  expect(() => known.mayGive("row", ["shop"], { shop: "theirs" })).toThrow(
    "changed since you read",
  );
  known.gave("row", { wood: "ash", shop: null });
  known.mayGive("row", ["wood", "shop"], { wood: "ash" });
});

test("a passage is changed in the text as it is now, and only where it stands as it was read", () => {
  known.set("page", { title: "Plan", text: text("One\n\nTwo\n\nThree") });
  const now = text("One\n\nTheirs\n\nThree");
  const write = (old: string | undefined, words: string, about = "") =>
    known.write("page", [{ old, new: words }], { now, about: () => about }).did;
  expect(() => write("Two", "2", "Passage 1: ")).toThrow(
    "Passage 1: This passage was changed since you read it",
  );
  expect(() => write("Four", "4")).toThrow("didn't have these words");
  expect(write("Three", "3").after.textContent).toBe("OneTheirs3");
  expect(known.get("page")!.text!.textContent).toBe("OneTwo3");
  expect(() => write(undefined, " ")).toThrow("Say what to add");
  write(undefined, "End");
  expect(known.get("page")!.text!.textContent).toBe("OneTwo3End");
});

test("what a call learns it forgets when nothing came of the call", () => {
  known.saw({ id: "page", title: "Plan" });
  const call = (fails: boolean) => () =>
    known.inOneGo(() => {
      known.saw({ id: "page", title: "Plans" });
      // The rest of the call goes by it already.
      known.mayRetitle({ id: "page", title: "Plans" });
      if (fails) throw new Error("no");
    });
  expect(call(true)).toThrow("no");
  expect(known.get("page")!.title).toBe("Plan");
  call(false)();
  expect(known.get("page")!.title).toBe("Plans");
});

const waits = { by: "after", moves: null };
const repeat = { template: "weekly", every: 1, unit: "week", from: "2027-01-01" };
const repeats = [repeat] as unknown as DatabaseSetup["repeats"];
test.each<[SetupPart, string | undefined, Partial<DatabaseSetup>]>([
  ["properties", "wood", { properties: [property("wood", "Timber"), property("shop")] }],
  ["views", "table", { views: [view("table", "Mine")] }],
  ["repeats", "weekly", { repeats }],
  ["titleName", undefined, { titleName: "Boat" }],
  ["dueDate", undefined, { dueDate: "shop" }],
  ["waits", undefined, { waits }],
  ["quickEntry", undefined, { quickEntry: ["shop"] }],
  ["everyTemplate", undefined, { everyTemplate: "weekly" }],
])("a Database's %s is refused alone when it was changed", (part, id, theirs) => {
  readDatabase(setup());
  known.mayChange("boats", setup(), part, id);
  expect(() => known.mayChange("boats", setup(theirs), part, id)).toThrow("since you read");
  known.mayChange("boats", setup(theirs), "properties", "shop");
});

test("a call learns what it changed, and not what others had changed before", () => {
  readDatabase(setup({ repeats }));
  const was = setup({
    properties: [property("wood", "Timber"), property("shop"), property("theirs")],
    views: [],
    titleName: "Boat",
    repeats,
  });
  const now = setup({
    properties: [
      property("wood", "Timber"),
      property("shop", "Store"),
      property("theirs"),
      property("new"),
    ],
    views: [view("own")],
    titleName: "Boat",
  });
  expect(known.changed("boats", at(was), at(now))).toBe(false);
  for (const id of ["shop", "new"]) known.mayChange("boats", now, "properties", id);
  known.mayChange("boats", now, "views", "own");
  known.mayChange("boats", now, "repeats", "weekly");
  for (const id of ["wood", "theirs"]) {
    expect(() => known.mayChange("boats", now, "properties", id)).toThrow("since you read");
  }
  expect(() => known.mayChange("boats", now, "views", "table")).toThrow("since you read");
  expect(() => known.mayChange("boats", now, "titleName")).toThrow("since you read");

  readDatabase(was);
  expect(known.changed("boats", at(was), at(now))).toBe(true);
  expect(known.get("boats")!.setup).toEqual(now);
});

test("a call learns what came of it in the rows it had read", () => {
  const was = setup();
  const now = setup({ properties: [...was.properties, property("new")] });
  readDatabase(was);
  known.saw(
    { id: "row", title: "Skiff" },
    new Map([
      ["wood", "oak"],
      ["shop", "read"],
    ]),
  );
  known.saw({ id: "empty", title: "Punt" }, new Map());
  known.saw({ id: "listed", title: "Raft" });
  known.changed(
    "boats",
    at(was, new Map([["row", { wood: "oak", shop: "theirs" }]])),
    at(
      now,
      new Map<string, RowValues>([
        ["row", { wood: "ash", shop: "other", new: "first" }],
        ["empty", {}],
        ["listed", { new: "first" }],
      ]),
    ),
  );
  expect(known.get("row")!.values).toEqual(
    new Map([
      ["wood", "ash"],
      // The person had changed this before the call, which isn't told.
      ["shop", "read"],
      ["new", "first"],
    ]),
  );
  expect(known.get("empty")!.values).toEqual(new Map([["new", null]]));
  expect(known.get("listed")!.values).toBeUndefined();
});
