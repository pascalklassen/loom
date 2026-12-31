// A View in a Page's text as an agent reads it and writes it: a block of the language
// "view", with the address of its Database and a line for each setting, by the names of
// the Properties and in the words of `views` in Change a Database.
//
// A Session gets those names only of a Database it sees, and can point no View at
// another (docs/adr/0007-agents-see-one-project.md). One that a text has already stays as it
// is: then its lines say its settings by their ids, and are the same whether its
// Database is in another Project, in the Trash or gone.

import { isDeepStrictEqual } from "node:util";
import {
  day,
  noValueColumn,
  pageAddressOf,
  pageIdFrom,
  titleColumn,
  viewInText,
  type DatabaseSetup,
  type Page,
  type StatusPart,
  type ViewCondition,
  type ViewInText,
} from "@loom/contract";
import {
  titleNameOf,
  asksForValue,
  columnsFrom,
  daysFrom,
  foldedOf,
  groupsFrom,
  hasOptions,
  optionOf,
  plainView,
  propertiesOf,
  shownAtFirst,
  shownIn,
  shownType,
  skippedBecause,
  sortsOf,
  hasGroups,
  hasTotals,
  isInLines,
  stepStart,
  totalsShown,
  type GroupedBy,
} from "@loom/databases";
import { newRowsIn, viewsIn, type NewRowAttrs, type ViewAttrs } from "@loom/pages";
import type { ViewWords } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { whatIsWrong } from "../agents/wrong-input.ts";
import { conditionGiven, conditionOf, refusingUnseen, settingsGiven } from "./change-views.ts";
import { aboutNewRows, newRowWords } from "./new-row-in-text.ts";
import type { SessionTools } from "./session-tools.ts";

export const aboutViews =
  'A View of a Database stands in the text as a block of code in the language “view”. Its first line is “database: /pages/<id>”, and that is all a new one needs: it is a table then, with every Property but the hidden ones. Each further line is a setting and its value as JSON, in the words that `views` has in change_database: layout, columnsFrom, groups, chart, gallery, totals, folded, match, filters, colours, sorts, shown, widths, on; so “layout: "board"” or “filters: [{"property": "Spec", "test": "this-page"}]”. “this-page” is a test that only a View in a Page can have: a Pages Property links to the Page the View stands in. A line that is left out is as in a new View. Its rows are never in the text. ' +
  aboutNewRows;

type Line = keyof ViewInText;
const lineNames = Object.keys(viewInText.shape) as Line[];
const isLine = (name: string): name is Line => (lineNames as string[]).includes(name);
/** They say together how the rows are laid out. */
const layoutLines: readonly Line[] = [
  "layout",
  "columnsFrom",
  "groups",
  "chart",
  "gallery",
  "totals",
  "folded",
  "on",
];

/** The Database a View looks at, while the Session sees it. */
export interface SeenDatabase {
  page: Page;
  setup: DatabaseSetup;
}
type Tools = Pick<SessionTools, "sight" | "databases">;

/** Looks a Database up once for each call: a text may have many Views of one. */
export function databasesSeen({ sight, databases }: Tools): (id: string) => SeenDatabase | null {
  const found = new Map<string, SeenDatabase | null>();
  let seen: ReadonlyMap<string, Page> | undefined;
  return (id) => {
    const known = found.get(id);
    if (known !== undefined) return known;
    seen ??= new Map(sight.pages().map((page) => [page.id, page]));
    const page = seen.get(id);
    const setup = page && databases.setup(id);
    const database = page && setup ? { page, setup: databases.gives(id, setup) } : null;
    found.set(id, database);
    return database;
  };
}

const asText = (lines: ReadonlyMap<string, string>) =>
  [...lines].map(([name, value]) => `${name}: ${value}`).join("\n");

/** `there` are the texts that have Views already: what stands in one of them may stay. */
export function viewWords(tools: Tools, there: () => readonly (Node | null)[]): ViewWords {
  const databaseOf = databasesSeen(tools);
  const linesOf = (view: ViewAttrs): Map<string, string> => {
    const database = databaseOf(view.database);
    const { database: id, ...settings } = view;
    return new Map([
      ["database", pageAddressOf(id)],
      ...(database
        ? settingLines(view, database.setup)
        : ([["kept", JSON.stringify(settings)]] satisfies [string, string][])),
    ]);
  };
  return {
    ...newRowWords(tools, {
      databaseOf,
      named: (address) => named(tools, address, "a button for its rows"),
      there,
    }),
    write: (view) => asText(linesOf(view)),
    read: (text) => {
      const lines = /^\s*database\s*:/.test(text) ? linesIn(text) : null;
      const address = lines?.get("database");
      if (!lines || address === undefined) {
        throw new ToolRefusal(
          "A block in the language “view” is a View of a Database, and starts with “database: /pages/<id>”. For code, name another language.",
        );
      }
      const id = pageIdFrom(address);
      const standing = there()
        .flatMap((doc) => (doc ? viewsIn(doc) : []))
        .filter((view) => view.database === id)
        .map((view) => ({ view, lines: linesOf(view) }));
      const same = standing.find((each) => asText(each.lines) === asText(lines));
      if (same) return same.view;
      const { database, setup } = named(tools, address);
      const like = standing
        .map((each) => ({
          ...each,
          equal: [...lines].filter(([name, value]) => each.lines.get(name) === value).length,
        }))
        .toSorted((a, b) => b.equal - a.equal)[0];
      return { database, ...settingsIn(lines, setup, like, refusingUnseen(tools, database)) };
    },
  };
}

/** Refused as Read refuses it, when the Session doesn't see it. */
function named({ sight, databases }: Tools, address: string, what = "a View of it") {
  const page = sight.page(address);
  const setup = databases.setup(page.id);
  if (!setup) throw new ToolRefusal(`This Page is no Database, so there can't be ${what}.`);
  return { database: page.id, setup: databases.gives(page.id, setup) };
}

const asKept = (view: ViewAttrs | NewRowAttrs) =>
  JSON.stringify(Object.entries(view).toSorted(([a], [b]) => (a < b ? -1 : 1)));

/** Each View and each button for new rows in a text. */
const setUpIn = (text: Node) => [...viewsIn(text), ...newRowsIn(text)];

/**
 * Refuses a text with a View of a Database the Session doesn't see, or Read would give
 * its rows once it does, and one with a button for its rows. One the Page had before the change stays, set up as it was, and
 * there is no second one of it.
 */
export function refuseUnseenViews(tools: Tools, text: Node, before?: Node): void {
  const had = before ? setUpIn(before).map(asKept) : [];
  for (const view of setUpIn(text)) {
    const at = had.indexOf(asKept(view));
    if (at === -1) named(tools, pageAddressOf(view.database));
    else had.splice(at, 1);
  }
}

/** Its lines by their names; what goes on in the next line belongs to the one before. */
function linesIn(text: string): Map<string, string> {
  const lines = new Map<string, string>();
  let last: string | undefined;
  for (const line of text.split("\n")) {
    const [, name, value = ""] = /^\s*([a-zA-Z]+)\s*:\s*(.*?)\s*$/.exec(line) ?? [];
    if (name !== undefined) {
      if (name !== "database" && name !== "kept" && !isLine(name)) throw noSuchLine();
      last = name;
      lines.set(name, value);
    } else if (line.trim() !== "") {
      if (last === undefined) throw noSuchLine();
      lines.set(last, `${lines.get(last)} ${line.trim()}`);
    }
  }
  return lines;
}

const noSuchLine = () =>
  new ToolRefusal(
    `Each line of a View is “database: ” and its address, or one of these with its value as JSON: ${lineNames.join(", ")}.`,
  );

/** Whether these words, which a Page doesn't have, are a View's: they go by its Database's setup. */
export const areOfView = (words: string): boolean =>
  /^\s*(```+\s*(?:view|new-row)\s*$|database\s*:\s*\/pages\/)/m.test(words) ||
  words.split("\n").some((line) => isLine(/^\s*([a-zA-Z]+)\s*:/.exec(line)?.[1] ?? ""));

/** Whether a View reads otherwise once its Database is set up as `after`. */
export const readsOtherwise = (
  view: ViewAttrs,
  { before, after }: { before: DatabaseSetup; after: DatabaseSetup },
): boolean =>
  JSON.stringify(settingLines(view, before)) !== JSON.stringify(settingLines(view, after));

/** What differs from a plain table, but for its layout and what it shows, which are always said. */
function settingLines(view: ViewAttrs, setup: DatabaseSetup): [Line, string][] {
  const nameOf = (id: string) => propertiesOf(setup).find((each) => each.id === id)?.name;
  const { by } = view.layout === "board" ? columnsFrom(setup, view) : { by: null };
  const isChart = view.layout === "chart";
  const grouped = hasGroups(view.layout) ? groupsFrom(setup, view) : { by: null };
  const { on } = view.layout === "calendar" ? daysFrom(setup, view) : { on: null };
  const folded = by
    ? foldedOf(by, view).map(({ option }) => option?.name ?? null)
    : grouped.by && !isChart
      ? foldedGroups(grouped, view.folded)
      : [];
  // Figures and a chart without any count the rows, which goes without saying.
  const totals = view.totals.length > 0 ? totalsShown(setup, view) : [];
  const widths = Object.entries(view.widths).flatMap(([id, width]) => {
    const column = id === titleColumn ? titleNameOf(setup) : nameOf(id);
    return column === undefined ? [] : [[column, width]];
  });
  const said: ViewInText = {
    layout: view.layout,
    ...(by ? { columnsFrom: by.name } : {}),
    ...(grouped.by
      ? { groups: { property: grouped.by.name, ...(grouped.step ? { step: grouped.step } : {}) } }
      : {}),
    ...(isChart ? { chart: view.chart } : {}),
    ...(view.layout === "gallery" ? { gallery: view.gallery } : {}),
    ...(totals.length > 0
      ? {
          totals: totals.map(({ property, total, label }) => ({
            property: property?.name ?? titleNameOf(setup),
            total,
            ...(label === undefined ? {} : { label }),
          })),
        }
      : {}),
    ...(folded.length > 0 ? { folded } : {}),
    ...(on ? { on: on.name } : {}),
    ...(view.match === "any" ? { match: view.match } : {}),
    ...(view.filters.length > 0
      ? { filters: view.filters.map((each) => conditionSaid(setup, each) ?? { skipped: each }) }
      : {}),
    ...(view.colours.length > 0
      ? {
          colours: view.colours.map((each) => {
            const asked = conditionSaid(setup, each);
            return asked ? { ...asked, colour: each.colour } : { skipped: each };
          }),
        }
      : {}),
    ...(sortsOf(setup, view).length > 0
      ? {
          sorts: sortsOf(setup, view).map(({ property, down }) => ({
            property: nameOf(property)!,
            ...(down ? { down } : {}),
          })),
        }
      : {}),
    shown: shownIn(setup, view).map(({ name }) => name),
    ...(widths.length > 0 ? { widths: Object.fromEntries(widths) } : {}),
  };
  return Object.entries(said).map(([name, value]) => [name as Line, JSON.stringify(value)]);
}

/** A condition by the names of what it asks; null for one that counts for nothing now. */
function conditionSaid(setup: DatabaseSetup, condition: ViewCondition) {
  const { property: id, test, value } = condition;
  const property = setup.properties.find((each) => each.id === id);
  if (!property || skippedBecause(setup, condition)) return null;
  if (typeof value === "number") return { property: property.name, test, number: value };
  const option = asksForValue(test) ? optionOf(property, value ?? null) : undefined;
  return {
    property: property.name,
    test,
    ...(option ? { value: option.name } : {}),
    ...(asksForValue(test) && !option ? { part: value as StatusPart } : {}),
  };
}

/** The folded groups of a table as an agent names them: those that can still be there. */
function foldedGroups({ by, step }: GroupedBy, folded: readonly string[]): (string | null)[] {
  return folded.flatMap((id) => {
    if (id === noValueColumn) return [null];
    if (shownType(by) === "pages") return pageAddressOf(id);
    if (hasOptions(by.type)) return optionOf(by, id)?.name ?? [];
    if (step) return day.safeParse(id).success && stepStart(id, step) === id ? [id] : [];
    return id === "true" || id === "false" ? [id] : [];
  });
}

/** A line's value as JSON; a word alone is that word. */
function valueIn<Name extends Line>(name: Name, written: string): ViewInText[Name] {
  let value: unknown = written;
  try {
    value = JSON.parse(written);
  } catch {
    // `layout: board`, say.
  }
  const schema = viewInText.shape[name];
  const read = schema.safeParse(value);
  if (read.success) return read.data as ViewInText[Name];
  throw new ToolRefusal(
    `In a View, \`${name}\` needs a value as JSON, as \`views\` of change_database takes it.\n${whatIsWrong(read.error, schema)}`,
  );
}

/** One that is skipped, which can only be there already. */
const asWas = <Asked extends ViewCondition>(all: readonly Asked[], skipped: Asked): Asked => {
  const there = all.find((one) => isDeepStrictEqual(one, skipped));
  if (there) return there;
  throw new ToolRefusal("`skipped` can only stay as read gave it.");
};

/**
 * What the lines say. One that reads as in `like`, a View that stands there, is as it is
 * kept in that, with whatever it names that is gone by now.
 */
function settingsIn(
  lines: ReadonlyMap<string, string>,
  setup: DatabaseSetup,
  like: { view: ViewAttrs; lines: ReadonlyMap<string, string> } | undefined,
  refuseUnseen: ReturnType<typeof refusingUnseen>,
): Omit<ViewAttrs, "database"> {
  if (lines.has("kept")) throw noSuchLine();
  const plain = { ...plainView, shown: shownAtFirst(setup) };
  const { filters: had = [], sorts = [], colours: coloured = [] } = like?.view ?? {};
  const isAsThere = (name: Line) => like !== undefined && like.lines.get(name) === lines.get(name);
  const of = <Name extends Line>(name: Name): ViewInText[Name] => {
    const written = lines.get(name);
    return written === undefined ? undefined : valueIn(name, written);
  };
  /** One setting: as it is kept there, or as it is given, or a plain View's. */
  const setting = <Name extends "match" | "sorts" | "shown" | "widths">(name: Name) =>
    like && isAsThere(name)
      ? like.view[name]
      : (settingsGiven({ [name]: of(name) }, setup, { ...plain, sorts }, refuseUnseen)[name] ??
        plain[name]);
  const filters = () =>
    of("filters")?.map((each) =>
      "skipped" in each
        ? asWas(had, each.skipped)
        : conditionGiven(setup, each, { inPage: true, had, refuseUnseen }),
    ) ?? [];
  const colours = () =>
    of("colours")?.map((each) => {
      if ("skipped" in each) return asWas(coloured, each.skipped);
      const { colour, ...asked } = each;
      return {
        ...conditionGiven(setup, asked, {
          inPage: true,
          had: coloured.map(conditionOf),
          refuseUnseen,
        }),
        colour,
      };
    }) ?? [];
  const laidOut = () => {
    const { by, on, folded, groups, chart, gallery, totals } = like?.view ?? plain;
    const layout = of("layout") ?? "table";
    const isFolding = isInLines(layout);
    const isChart = layout === "chart";
    const isGallery = layout === "gallery";
    const asked = {
      layout,
      ...(layout === "board" ? { columnsFrom: of("columnsFrom"), folded: of("folded") } : {}),
      ...(layout === "calendar" ? { on: of("on") } : {}),
      ...(isFolding ? { groups: of("groups"), folded: of("folded") } : {}),
      ...(isChart ? { groups: of("groups"), chart: of("chart") } : {}),
      ...(isGallery ? { gallery: of("gallery") } : {}),
      ...(hasTotals(layout) ? { totals: of("totals") } : {}),
    };
    // What is folded of a table's groups is no line where it can't be said.
    const isFoldedAsBefore = isFolding
      ? !lines.has("folded") && !lines.has("groups")
      : layout !== "board";
    return {
      layout,
      // What only another layout goes by is there again once the View has that again.
      by,
      on,
      groups: hasGroups(layout) ? null : groups,
      chart: isChart ? plain.chart : chart,
      gallery: isGallery ? plain.gallery : gallery,
      totals: hasTotals(layout) ? [] : totals,
      folded: [],
      ...settingsGiven(asked, setup, { ...plain, by, on }, refuseUnseen),
      ...(isFoldedAsBefore ? { folded } : {}),
    };
  };
  return {
    match: setting("match"),
    sorts: setting("sorts"),
    shown: setting("shown"),
    widths: setting("widths"),
    filters: like && isAsThere("filters") ? like.view.filters : filters(),
    colours: like && isAsThere("colours") ? like.view.colours : colours(),
    ...(like && layoutLines.every(isAsThere)
      ? {
          layout: like.view.layout,
          by: like.view.by,
          groups: like.view.groups,
          chart: like.view.chart,
          gallery: like.view.gallery,
          totals: like.view.totals,
          folded: like.view.folded,
          on: like.view.on,
        }
      : laidOut()),
  } as Omit<ViewAttrs, "database">;
}
