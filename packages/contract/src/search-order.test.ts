// What Search finds and in which order, for a handful of things.

import { expect, test } from "vitest";
import { fold, searchWords } from "./search-match.ts";
import { findThings, type Findable } from "./search-order.ts";
import type { SearchNarrowing } from "./search.ts";

/** Things by a short name each, with the words of their text. */
const things: (Findable & { text?: string })[] = [
  thing("project", "umzug", "Umzug", { project: null, projectId: "umzug" }),
  thing("project", "loom", "Loom", { project: null, projectId: "loom" }),
  thing("page", "handover", "Wohnungsübergabe", { changedAt: 5 }),
  thing("page", "lease", "Mietvertrag", { text: "Bei Übergabe der Schlüssel", changedAt: 4 }),
  thing("page", "diary", "Montag", { text: "Schlüsselübergabe um 9 Uhr", changedAt: 9 }),
  thing("chat", "asked", "Übergabe an Claude", { in: "loom", closed: true, changedAt: 9 }),
  thing("chat", "talk", "Was fehlt noch?", { in: "loom", text: "die übergabe", changedAt: 10 }),
  thing("workspace", "work", "Datenbank", { in: "loom", text: "neun uhr" }),
];

function thing(
  kind: Findable["kind"],
  id: string,
  name: string,
  more: Partial<Findable> & { in?: string; text?: string } = {},
): Findable & { text?: string } {
  const { in: projectId = "umzug", text, ...rest } = more;
  return {
    kind,
    id,
    name,
    projectId,
    project: projectId === "umzug" ? "Umzug" : "Loom",
    closed: false,
    changedAt: 0,
    ...(text === undefined ? {} : { textKey: id, text: fold(text) }),
    ...rest,
  };
}

const texts = {
  having: (word: string) =>
    new Set(things.filter(({ text }) => text?.includes(word)).map(({ id }) => id)),
  havingAmong: (keys: readonly string[], word: string) =>
    new Set(keys.filter((key) => things.find(({ id }) => id === key)?.text?.includes(word))),
};

const find = (
  typed: string,
  at: { projectId?: string; recent?: string[]; only?: SearchNarrowing } = {},
) =>
  findThings(things, searchWords(typed), texts, {
    projectId: at.projectId ?? null,
    recent: at.recent ?? [],
    only: at.only ?? {},
  }).map(({ thing: { id }, by }) => `${id} by ${by}`);

test("names come before text, Pages' text before chats', and what is closed after its equals", () => {
  expect(find("übergabe")).toEqual([
    "handover by name",
    "asked by name",
    "diary by text",
    "lease by text",
    "talk by text",
  ]);
});

test("among equals the Project the person is in comes first, then what was opened last", () => {
  expect(find("übergabe", { projectId: "loom" }).slice(0, 2)).toEqual([
    // Closed still comes after what is open.
    "handover by name",
    "asked by name",
  ]);
  expect(find("übergabe", { recent: ["page:lease"] }).slice(2, 4)).toEqual([
    "lease by text",
    "diary by text",
  ]);
  expect(find("m", { projectId: "loom", recent: ["page:diary", "page:lease"] })).toEqual([
    "loom by name",
    "diary by name",
    "lease by name",
    "umzug by name",
  ]);
});

test("a chat across all Projects is no nearer than another, wherever the person is", () => {
  const across = thing("chat", "across", "Übergabe", { projectId: null, project: null });
  const near = thing("chat", "near", "Übergabe", { changedAt: 1 });
  for (const projectId of ["umzug", null]) {
    const found = findThings([across, near], searchWords("übergabe"), texts, {
      projectId,
      recent: [],
    });
    expect(found.map((each) => each.thing.id)).toEqual(["near", "across"]);
  }
});

test("a name that is just what was typed comes first", () => {
  expect(find("umzug", { projectId: "loom" })).toEqual(["umzug by name"]);
  const all = [...things, thing("page", "plan", "Loom plan", { in: "loom", changedAt: 99 })];
  expect(
    findThings(all, searchWords("loom"), texts, { projectId: "loom", recent: ["page:plan"] }).map(
      (found) => found.thing.id,
    ),
  ).toEqual(["loom", "plan"]);
});

test("every word has to be there, in the name, the text or the Project's name", () => {
  expect(find("umzug übergabe")).toEqual(["handover by name", "diary by text", "lease by text"]);
  expect(find("schlüssel mietvertrag")).toEqual(["lease by text"]);
  expect(find("übergabe garage")).toEqual([]);
});

test("one or two letters alone are looked for in names, beside a longer word in the text too", () => {
  expect(find("um")).toEqual(["umzug by name"]);
  expect(find("uhr um")).toEqual(["diary by text"]);
  expect(find("9 uhr")).toEqual(["diary by text"]);
});

test("a slip is forgiven in names, not in text", () => {
  expect(find("datenbnk")).toEqual(["work by typo"]);
  expect(find("schlüssl")).toEqual([]);
});

test("nothing typed finds nothing", () => {
  expect(find("  ")).toEqual([]);
});

test.each<[what: string, typed: string, only: SearchNarrowing, found: string[]]>([
  ["one Project", "übergabe", { projectId: "loom" }, ["asked by name", "talk by text"]],
  ["Pages", "schlüssel", { kind: "page" }, ["diary by text", "lease by text"]],
  // A Workspace is its current chat too.
  ["chats", "uhr", { kind: "chat" }, ["work by text"]],
  ["Workspaces", "übergabe", { kind: "workspace" }, []],
  [
    "what was changed since",
    "übergabe",
    { kind: "page", changedSince: 5 },
    ["handover by name", "diary by text"],
  ],
  [
    "all of it at once",
    "übergabe",
    { projectId: "umzug", kind: "page", changedSince: 6 },
    ["diary by text"],
  ],
])("narrowed to %s, “%s” finds only that", (_what, typed, only, found) => {
  expect(find(typed, { only })).toEqual(found);
});

test("narrowed, nothing typed finds all that is left, what was changed last first", () => {
  expect(find("", { only: { projectId: "loom", changedSince: 1 } })).toEqual([
    "talk by name",
    "asked by name",
  ]);
  expect(find("", { only: { kind: "page" } })).toEqual([
    "diary by name",
    "handover by name",
    "lease by name",
  ]);
});

test("words in quotes are found as they stand together, and no slip in them is forgiven", () => {
  expect(find('"um 9 uhr"')).toEqual(["diary by text"]);
  expect(find('"9 um uhr"')).toEqual([]);
  expect(find('"übergabe an"')).toEqual(["asked by name"]);
  expect(find('"übergabe am claude"')).toEqual([]);
});
