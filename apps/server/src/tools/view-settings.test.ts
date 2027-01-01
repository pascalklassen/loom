import {
  viewLayouts,
  type DatabaseSetup,
  type Property,
  type ViewInText,
  type ViewSettings,
} from "@loom/contract";
import { newView, plainView } from "@loom/databases";
import { describe, expect, test } from "vitest";
import { ToolRefusal } from "../agents/agent-tool.ts";
import type { SeenByView } from "./view-seen.ts";
import { settingsGiven, settingsRead, settingsSaid } from "./view-settings.ts";

const block = "00000000-0000-4000-8000-00000000000b";
const database = "00000000-0000-4000-8000-00000000000d";
const gone = "00000000-0000-4000-8000-00000000000a";
const property = (of: Pick<Property, "id" | "name" | "type"> & Partial<Property>): Property => ({
  position: 0,
  hidden: false,
  deleted: false,
  ...of,
});
const setup: DatabaseSetup = {
  properties: [
    property({
      id: "state",
      name: "State",
      type: "status",
      options: [
        { id: "todo", position: 0, name: "To do", part: "todo", deleted: false },
        { id: "done", position: 1, name: "Done", part: "done", deleted: false },
      ],
    }),
    property({ id: "due", name: "Due", type: "date" }),
    property({ id: "ends", name: "Ends", type: "date" }),
    property({ id: "hours", name: "Hours", type: "number" }),
    property({ id: "parent", name: "Parent", type: "pages", linksTo: database, single: true }),
    property({ id: gone, name: "Gone", type: "number", deleted: true }),
  ].map((each, position) => ({ ...each, position })),
  views: [
    newView({ name: "Open", shown: [] }, 0, "open"),
    newView({ name: "Late", shown: [] }, 1, "late"),
  ],
};

const unseen = new Set<string>();
const seen: SeenByView = {
  databaseId: database,
  refuseUnseen: ({ id, name }) => {
    if (unseen.has(id)) throw new ToolRefusal(`unseen: ${name}`);
  },
  blockAt: (address) => address.replace("/pages/", ""),
};

/** Set up for every layout at once, as one that had each of them for a while. */
const full: ViewSettings = {
  ...plainView,
  by: "state",
  on: "due",
  groups: { property: "state" },
  under: "parent",
  chart: { kind: "line", running: true },
  gallery: { size: "large", preview: false },
  calendar: { step: "week" },
  timeline: { until: "ends", step: "quarter" },
  tiles: [{ view: "late", wide: true }],
  block,
  totals: [{ property: "hours", total: "sum", label: "Left" }],
  folded: ["done"],
  match: "any",
  filters: [
    { property: "state", test: "is", value: "done" },
    { match: "all", filters: [{ property: "hours", test: "more-than", value: 2 }] },
    { property: "parent", test: "this-page" },
  ],
  colours: [{ property: "due", test: "before", value: "2027-01-05", colour: "red" }],
  sorts: [{ property: "title", down: true }],
  shown: ["hours", "due"],
  widths: { title: 200, hours: 90 },
  wrapped: ["title"],
  opens: "page",
};

const linesOf = (view: ViewSettings) => new Map<string, string>(settingsSaid(view, setup));
const read = (lines: ReadonlyMap<string, string>, like?: ViewSettings) =>
  settingsRead(lines, {
    setup,
    seen,
    like: like && { view: like, lines: linesOf(like) },
  });
const give = (asked: ViewInText, was: ViewSettings = { ...plainView, shown: [] }) =>
  settingsGiven(asked, { setup, was, seen });

/** What goes with which layout, written out once more on purpose. */
const named: Record<(typeof viewLayouts)[number], string[]> = {
  table: ["groups", "under", "totals", "folded", "wrapped", "opens"],
  list: ["groups", "under", "totals", "folded", "opens"],
  board: ["columnsFrom", "folded", "opens"],
  gallery: ["gallery", "opens"],
  calendar: ["calendar", "on", "opens"],
  timeline: ["timeline", "on", "opens"],
  feed: ["opens"],
  figures: ["totals"],
  chart: ["groups", "chart", "totals"],
  dashboard: ["tiles"],
  custom: ["block", "opens"],
};
const always = ["layout", "match", "filters", "colours", "sorts", "shown", "widths"];

describe.each(viewLayouts)("the layout %s", (layout) => {
  const view: ViewSettings = { ...full, layout };

  test("is said by the settings its layout goes by", () => {
    expect([...linesOf(view).keys()].toSorted()).toEqual([...always, ...named[layout]].toSorted());
  });

  test("is the same once its lines are read back, and says the same", () => {
    expect(read(linesOf(view), view)).toEqual(view);
    expect(linesOf(read(linesOf(view)))).toEqual(linesOf(view));
  });

  test("keeps what another layout goes by when it gets this one", () => {
    const was: ViewSettings = { ...full, layout: layout === "feed" ? "figures" : "feed" };
    const lines = linesOf(view);
    const back = read(linesOf(was), read(lines, was));
    expect(linesOf(read(lines, was))).toEqual(lines);
    expect(back).toEqual(was);
  });

  test("refuses the settings of another layout in a call, and passes over them in a text", () => {
    const others = viewLayouts.flatMap((other) =>
      settingsSaid({ ...full, layout: other }, setup).filter(
        ([name]) => ![...always, ...named[layout]].includes(name),
      ),
    );
    expect(others.length).toBeGreaterThan(0);
    for (const [name, words] of others) {
      const asked = { [name]: JSON.parse(words) as unknown } as ViewInText;
      expect(() => give(asked, view)).toThrow(`\`${name}\` is for a View`);
      const lines = linesOf(view);
      expect(read(new Map([...lines, [name, words]]), view)).toEqual(view);
    }
  });
});

test("a refusal names the layouts that go by it", () => {
  expect(() => give({ layout: "feed", totals: [{ property: "Title", total: "count" }] })).toThrow(
    "`totals` is for a View whose `layout` is “table”, “list”, “figures” or “chart”.",
  );
  expect(() => give({ gallery: {} })).toThrow(
    "`gallery` is for a View whose `layout` is “gallery”.",
  );
  // There is nothing of it to take away.
  expect(give({ layout: "feed", totals: [], groups: null })).toEqual({ layout: "feed" });
});

test("a layout starts with the first Property it can go by, unless it had one", () => {
  expect(give({ layout: "board" })).toEqual({ layout: "board", by: "state" });
  expect(give({ layout: "timeline" })).toEqual({ layout: "timeline", on: "due" });
  expect(give({ layout: "chart" })).toMatchObject({ groups: { property: "state" } });
  expect(give({ layout: "calendar" }, { ...full, on: "ends" })).toEqual({ layout: "calendar" });
  const bare = { ...setup, properties: [] };
  const was = { ...plainView, shown: [] };
  for (const layout of ["board", "calendar", "chart", "custom"] as const) {
    expect(() => settingsGiven({ layout }, { setup: bare, was, seen })).toThrow(ToolRefusal);
  }
});

test("a call changes what it names, a text says a View whole", () => {
  const was: ViewSettings = { ...full, layout: "chart" };
  expect(give({ chart: { kind: "bars" } }, was)).toEqual({
    chart: { kind: "bars", running: true },
  });
  const lines = new Map([...linesOf(was), ["chart", '{"kind":"bars"}']]);
  expect(read(lines, was).chart).toEqual({ kind: "bars", running: false });
  lines.delete("match");
  expect(read(lines, was).match).toBe("all");
});

test("what a View names that is gone stays while its line does", () => {
  const was: ViewSettings = {
    ...full,
    layout: "table",
    totals: [...full.totals, { property: gone, total: "sum" }],
    shown: [gone, "hours"],
    filters: [{ property: gone, test: "filled" }],
  };
  const lines = linesOf(was);
  expect(lines.get("shown")).toBe('["Hours"]');
  expect(lines.get("filters")).toContain("skipped");
  expect(read(new Map([...lines, ["match", '"all"']]), was)).toEqual({ ...was, match: "all" });
  expect(read(new Map([...lines, ["shown", '["Due"]']]), was).shown).toEqual(["due"]);
  const skipped = lines.get("filters")!;
  expect(() => read(new Map([["filters", skipped]]))).toThrow("`skipped` can only stay");
});

test("neither goes by what the Session isn't told, unless the View did already", () => {
  unseen.add("ends");
  try {
    const asked: ViewInText[] = [
      { sorts: [{ property: "Ends" }] },
      { filters: [{ property: "Ends", test: "filled" }] },
      { colours: [{ property: "Ends", test: "filled", colour: "red" }] },
      { layout: "calendar", on: "Ends" },
      { layout: "timeline", on: "Due", timeline: { until: "Ends" } },
    ];
    for (const each of asked) {
      expect(() => give(each)).toThrow("unseen: Ends");
      const lines = Object.entries(each).map(([name, words]) => [name, JSON.stringify(words)]);
      expect(() => read(new Map(lines as [string, string][]))).toThrow("unseen: Ends");
    }
    const was: ViewSettings = { ...full, sorts: [{ property: "ends", down: false }] };
    expect(give({ sorts: [{ property: "Ends" }] }, was)).toEqual({ sorts: was.sorts });
  } finally {
    unseen.clear();
  }
});

test("only a View in a Page asks for that Page", () => {
  const filters: ViewInText["filters"] = [{ property: "Parent", test: "this-page" }];
  expect(() => give({ filters })).toThrow("only for a View in a Page's text");
  expect(read(new Map([["filters", JSON.stringify(filters)]])).filters).toEqual([
    { property: "parent", test: "this-page" },
  ]);
});
