// A View in a text as whoever changes it meets it: two people set it up at once, an
// Undo takes back one setting and not the other, and a copy looks at another Database.

import { viewSettings, type ViewSettings } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import { expect, test } from "vitest";
import { pageSchema, readPage } from "./format.ts";
import { stepsBetween } from "./steps-between.ts";
import { takenBack } from "./taken-back.ts";
import { viewsIn, type ViewAttrs } from "./view-block.ts";

const id = (letter: string) => `${letter.repeat(8)}-0000-4000-8000-000000000000`;
const [tasks, books, due, state] = ["a", "b", "c", "d"].map(id) as [string, string, string, string];

const view = (settings: Partial<ViewSettings> = {}, database = tasks): ViewAttrs => ({
  database,
  ...viewSettings.parse({ shown: [], ...settings }),
});
const page = (...blocks: (string | ViewAttrs)[]): Node =>
  pageSchema.node(
    "doc",
    null,
    blocks.map((block) =>
      typeof block === "string"
        ? pageSchema.node("paragraph", null, pageSchema.text(block))
        : pageSchema.node("view", block),
    ),
  );
const applied = (doc: Node, steps: ReturnType<typeof stepsBetween>) =>
  steps.reduce((now, step) => step.apply(now).doc!, doc);

test("another setting of a View is a step of its own, beside whatever else is changed", () => {
  const before = page("Plan", view({ shown: [due] }), "End");
  const board = page("Plans", view({ shown: [due], layout: "board", by: state }), "End");
  const sorted = page(
    "Plan",
    view({ shown: [due], sorts: [{ property: due, down: true }] }),
    "End",
  );
  const ours = stepsBetween(before, board);
  expect(applied(before, ours).eq(board)).toBe(true);
  expect(viewsIn(applied(sorted, ours))).toEqual([
    view({ shown: [due], layout: "board", by: state, sorts: [{ property: due, down: true }] }),
  ]);
});

test("a View of another Database is another View", () => {
  const [before, after] = [page(view()), page(view({}, books))];
  expect(applied(before, stepsBetween(before, after)).eq(after)).toBe(true);
});

test("Undo puts back each setting that nobody has set again, and names the View otherwise", () => {
  const undo = (now: ViewAttrs) => {
    const claude = view({ layout: "board", by: state, shown: [due] });
    const runs = [
      { ours: true, after: page("Plan", claude) },
      { ours: false, after: page("Plan", now) },
    ];
    const { steps, left } = takenBack(page("Plan", view()), runs, () => "Tasks");
    return { is: viewsIn(applied(page("Plan", now), steps)), left };
  };
  const theirs = { sorts: [{ property: due, down: false }] };
  expect(undo(view({ layout: "board", by: state, shown: [due], ...theirs }))).toEqual({
    is: [view(theirs)],
    left: [],
  });
  expect(undo(view({ layout: "board", by: state, shown: [state] }))).toEqual({
    is: [view({ shown: [state] })],
    left: ["the View of Tasks"],
  });
});

const withA = (attrs: object) => () =>
  readPage({ type: "doc", content: [{ type: "view", attrs: { ...view(), ...attrs } }] });

test("one that isn't a View is refused, whoever writes it", () => {
  expect(withA({})).not.toThrow();
  expect(withA({ database: "Tasks" })).toThrow(/Database/);
  expect(withA({ layout: "calendar" })).toThrow(/layout/);
  expect(withA({ filters: [{ property: due, test: "around" }] })).toThrow(/filters/);
  expect(withA({ database: undefined })).toThrow(/database/i);
});
