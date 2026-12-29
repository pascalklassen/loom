// @vitest-environment happy-dom
// A Template is found where Templates are, and in no list of Pages.
import type { Page } from "@loom/contract";
import { newSetup } from "@loom/databases";
import { describe, expect, test } from "vitest";
import { mentionChoices } from "../chats/mention-choices.ts";
import { linkChoices, pagesToLink } from "./linked-pages.ts";
import { samplePage } from "./page-samples.ts";
import { viewChoices } from "./view-choices.ts";

const id = (last: number) => `9e000000-0000-4000-8000-00000000000${last}`;
const page = (number: number, title: string, more: Partial<Page> = {}) =>
  samplePage(id(number), title, 1, more);

const checklist = page(1, "Release checklist", { template: id(1) });
const itsNotes = page(2, "Release notes", { parentId: id(1), template: id(1) });
const itsSteps = page(3, "Release steps", { parentId: id(1), template: id(1), database: true });
const other = page(4, "Release party", { template: id(4) });
const pages = [
  page(5, "Release plan"),
  page(6, "Release dates", { database: true }),
  checklist,
  itsNotes,
  itsSteps,
  other,
];

const titles = (choices: readonly { kind: string; page?: Page }[] | null) =>
  (choices ?? []).flatMap((choice) => choice.page?.title ?? []);
const linked = (from: Page) => titles(linkChoices({ pages, workspaces: [] }, from.id, "release"));
const viewed = (from: Page) =>
  titles(
    viewChoices(
      { pages, workspaces: [], setup: newSetup([], () => id(9)) },
      { pageId: from.id, step: { is: "databases" }, words: "release" },
    ),
  );

describe("a Template and what is in it is left out", () => {
  test("of what a Page links to", () => {
    expect(linked(pages[0]!)).toEqual(["Release dates"]);
  });
  test("of the Databases a View in a Page is of", () => {
    expect(viewed(pages[0]!)).toEqual(["Release dates"]);
  });
  test("of what “@” offers in a message", () => {
    const offered = mentionChoices({ pages, paths: [] }, "release", "loom");
    expect(titles(offered as { kind: string; page?: Page }[])).toEqual([
      "Release plan",
      "Release dates",
    ]);
  });
  test("of what a Workspace is made from, and of any other list of Pages by name", () => {
    const offered = pagesToLink(pages, "release", { projectId: "loom" });
    expect(offered.map(({ title }) => title)).toEqual(["Release plan", "Release dates"]);
  });
});

test("in a Template, what is in the same one is there: a Page made from it has its own", () => {
  expect(linked(checklist)).toEqual([
    "Release plan",
    "Release dates",
    "Release notes",
    "Release steps",
  ]);
  expect(viewed(itsNotes)).toEqual(["Release dates", "Release steps"]);
});
