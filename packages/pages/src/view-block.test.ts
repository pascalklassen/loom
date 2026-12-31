// A View in a text as whoever changes it meets it: two people set it up at once, an
// Undo takes back one setting and not the other, and a copy looks at another Database.

import { viewBlockSettings, type ViewBlockSettings } from "@loom/contract";
import { closeHistory, history, redo, undo as undoOne } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { EditorState, type Command } from "@tiptap/pm/state";
import type { Step } from "@tiptap/pm/transform";
import { collab, getVersion, receiveTransaction, sendableSteps } from "prosemirror-collab";
import { expect, test } from "vitest";
import { pageSchema, readPage } from "./format.ts";
import { stepsBetween } from "./steps-between.ts";
import { takenBack } from "./taken-back.ts";
import {
  blockOfViews,
  everyViewIn,
  setViewBlock,
  viewsIn,
  viewsOfBlock,
  type ViewAttrs,
} from "./view-block.ts";

const id = (letter: string) => `${letter.repeat(8)}-0000-4000-8000-000000000000`;
const [tasks, books, due, state] = ["a", "b", "c", "d"].map(id) as [string, string, string, string];

const view = (settings: Partial<ViewBlockSettings> = {}, database = tasks): ViewAttrs => ({
  database,
  ...viewBlockSettings.parse({ shown: [], ...settings }),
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

/** Windows on one text, as a server without the wire keeps them together. */
function windowsOn(doc: Node, ...names: string[]) {
  const all: { step: Step; by: string }[] = [];
  return names.map((clientID) => {
    let text = EditorState.create({
      doc,
      plugins: [history(), collab({ version: 0, clientID })],
    });
    const receive = () => {
      const news = all.slice(getVersion(text));
      const [steps, by] = [news.map(({ step }) => step), news.map((each) => each.by)];
      text = text.apply(receiveTransaction(text, steps, by));
    };
    const run = (command: Command) =>
      command(text, (tr) => {
        text = text.apply(tr);
      });
    return {
      set: (name: keyof ViewBlockSettings, value: unknown) => {
        text = text.apply(closeHistory(text.tr.setNodeAttribute(0, name, value)));
      },
      erase: () => {
        text = text.apply(closeHistory(text.tr.delete(0, 1)));
      },
      undo: () => run(undoOne),
      redo: () => run(redo),
      receive,
      send: () => {
        receive();
        for (const step of sendableSteps(text)?.steps ?? []) all.push({ step, by: clientID });
        receive();
      },
      get views() {
        return viewsIn(text.doc);
      },
    };
  });
}

test("two windows set up one View at once, and each takes back its own settings one by one", () => {
  const [here, there] = windowsOn(page(view(), "End"), "here", "there");
  const sorts = [{ property: due, down: true }];
  here!.set("layout", "board");
  here!.set("match", "any");
  there!.set("sorts", sorts);
  there!.send();
  here!.send();
  there!.receive();
  expect(there!.views).toEqual([view({ layout: "board", match: "any", sorts })]);
  expect(here!.views).toEqual(there!.views);

  here!.undo();
  expect(here!.views).toEqual([view({ layout: "board", sorts })]);
  here!.undo();
  expect(here!.views).toEqual([view({ sorts })]);
  here!.redo();
  here!.send();
  there!.receive();
  there!.undo();
  expect(there!.views).toEqual([view({ layout: "board" })]);
});

test("one that another window takes out meanwhile comes back with what was set there first", () => {
  const [here, there] = windowsOn(page(view(), "End"), "here", "there");
  here!.erase();
  there!.set("layout", "board");
  there!.send();
  here!.send();
  there!.receive();
  expect([here!.views, there!.views]).toEqual([[], []]);
  there!.undo();
  expect(there!.views).toEqual([]);
  here!.undo();
  here!.send();
  there!.receive();
  expect(there!.views).toEqual([view({ layout: "board" })]);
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

const more = (name: string, settings: object = {}) => {
  const { more: _more, database: _id, ...plain } = view(settings);
  return { ...plain, name };
};

test("a block with one View is as it was, and further ones are read with what Loom got since", () => {
  const { name: _name, more: _more, ...kept } = view({ shown: [due] });
  const old = readPage({ type: "doc", content: [{ type: "view", attrs: kept }] });
  expect(viewsIn(old)).toEqual([view({ shown: [due] })]);

  const { colours: _colours, ...before } = more("Done");
  const later = page({ ...view(), more: [before] } as unknown as ViewAttrs);
  expect(
    everyViewIn(later).map(({ name, colours, database }) => [name, colours, database]),
  ).toEqual([
    [null, [], tasks],
    ["Done", [], tasks],
  ]);
});

test("Views change their places, and only what differs is a step", () => {
  const start = page(view({ shown: [due], more: [more("Done", { match: "any" })] }));
  const { tr } = EditorState.create({ doc: start });
  const [first, second] = viewsOfBlock(viewsIn(start)[0]!);
  setViewBlock(
    tr,
    0,
    blockOfViews([second!, first!], () => "Table"),
  );
  expect(viewsIn(tr.doc)).toEqual([
    view({ name: "Done", match: "any", more: [more("Table", { shown: [due] })] }),
  ]);
  expect(tr.steps.map((step) => (step.toJSON() as { attr: string }).attr).toSorted()).toEqual([
    "match",
    "more",
    "name",
    "shown",
  ]);
});

test("whether its controls are hidden is the block's own, whatever its Views become", () => {
  const start = page(view({ hidesControls: true, more: [more("Done")] }));
  const { tr } = EditorState.create({ doc: start });
  const [first] = viewsOfBlock(viewsIn(start)[0]!);
  expect(first).not.toHaveProperty("hidesControls");
  setViewBlock(
    tr,
    0,
    blockOfViews([{ ...first!, match: "any" }], () => "Table"),
  );
  expect(viewsIn(tr.doc)).toEqual([view({ hidesControls: true, match: "any" })]);
  setViewBlock(tr, 0, { hidesControls: false });
  expect(viewsIn(tr.doc)).toEqual([view({ match: "any" })]);
});

const withA = (attrs: object) => () =>
  readPage({ type: "doc", content: [{ type: "view", attrs: { ...view(), ...attrs } }] });

test("one that isn't a View is refused, whoever writes it", () => {
  expect(withA({})).not.toThrow();
  expect(withA({ database: "Tasks" })).toThrow(/Database/);
  expect(withA({ layout: "pile" })).toThrow(/layout/);
  expect(withA({ filters: [{ property: due, test: "around" }] })).toThrow(/filters/);
  expect(withA({ more: [{ shown: [] }] })).toThrow(/more/);
  expect(withA({ database: undefined })).toThrow(/database/i);
});
