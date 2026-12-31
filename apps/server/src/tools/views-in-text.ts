// The Views of a Database in a Page's text as an agent reads and writes them: a block of
// the language "view", with the address of the Database and a line for each setting, by the
// names of the Properties and in the words of `views` in Change a Database. A line "tab"
// starts another View of the same block, and has its name.
//
// A Session gets those names only of a Database it sees, and can point no View at
// another (docs/adr/0007-agents-see-one-project.md). One that a text has already stays as it
// is: then its lines say its settings by their ids, and are the same whether its
// Database is in another Project, in the Trash or gone.

import { isDeepStrictEqual } from "node:util";
import {
  day,
  maxViewsInBlock,
  noValueColumn,
  pageAddressOf,
  pageIdFrom,
  titleColumn,
  viewBlockSettings,
  viewInText,
  type DatabaseSetup,
  type Page,
  type StatusPart,
  type ViewCondition,
  type ViewInText,
  type ViewSettings,
} from "@loom/contract";
import {
  titleNameOf,
  askedTitle,
  asksForValue,
  asksForDay,
  asksForWords,
  conditionCounts,
  conditionsIn,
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
  sortsOf,
  wrappedIn,
  hasDays,
  hasGroups,
  hasTotals,
  isInLines,
  opensRows,
  stepStart,
  tilesOf,
  totalsShown,
  viewNamed,
  underOf,
  untilOf,
  type GroupedBy,
} from "@loom/databases";
import {
  customBlocksIn,
  newRowsIn,
  viewsIn,
  viewsOfBlock,
  type CustomBlockAttrs,
  type NewRowAttrs,
  type ViewAttrs,
  type ViewInBlock,
} from "@loom/pages";
import type { ViewWords } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { whatIsWrong } from "../agents/wrong-input.ts";
import { conditionGiven, conditionOf, seenBy, settingsGiven } from "./change-views.ts";
import { aboutBlocksInText, blockSeen, customBlockWords } from "./custom-block-in-text.ts";
import { aboutNewRows, newRowWords } from "./new-row-in-text.ts";
import type { SessionTools } from "./session-tools.ts";

export const aboutViews =
  'A View of a Database stands in the text as a block of code in the language “view”. Its first line is “database: /pages/<id>”, and that is all a new one needs: it is a table then, with every Property but the hidden ones. Each further line is a setting and its value as JSON, in the words that `views` has in change_database: layout, columnsFrom, groups, under, chart, gallery, calendar, timeline, tiles, block, totals, folded, match, filters, colours, sorts, shown, widths, wrapped, opens, on; so “layout: "board"” or “filters: [{"property": "Spec", "test": "this-page"}]”. “this-page” is a test that only a View in a Page can have: a Pages Property links to the Page the View stands in. A line that is left out is as in a new View. One block can have several Views of its Database, as tabs over the rows: “tab: "This month"” starts another one with that name, and the lines after it are its own; “name: "This week"” names the first. “hidesControls: true”, right after the address, shows the rows alone, without the tabs, Filter, Sort and New over them: for a Page that is set up and only to be used. Prefer tabs to several blocks of one Database under each other. The Database\'s name isn\'t shown: where the rows need a title, put a heading before the block. Its rows are never in the text. ' +
  `${aboutNewRows} ${aboutBlocksInText}`;

type Line = keyof ViewInText;
const lineNames = Object.keys(viewInText.shape) as Line[];
const isLine = (name: string): name is Line => (lineNames as string[]).includes(name);
/** The line that is the block's own, whichever of its Views shows. */
const hides = "hidesControls";
/** They say together how the rows are laid out. */
const layoutLines: readonly Line[] = [
  "layout",
  "columnsFrom",
  "groups",
  "under",
  "chart",
  "gallery",
  "calendar",
  "timeline",
  "tiles",
  "block",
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

/** The lines of one View by their names; `name` is there where it has one. */
type Lines = ReadonlyMap<string, string>;
/** A block as it is written: what it says of its Database and of itself, and the lines of each of its Views. */
interface Written {
  /** "database", and "kept" where the Session doesn't see that; "hidesControls" where it does. */
  block: Lines;
  views: readonly [Lines, ...Lines[]];
}

const asLines = (lines: Lines, called = "name") =>
  [...lines].map(([name, value]) => `${name === "name" ? called : name}: ${value}`);
const asText = ({ block, views: [first, ...others] }: Written) =>
  [...asLines(block), ...asLines(first), ...others.flatMap((each) => asLines(each, "tab"))].join(
    "\n",
  );

/** The settings by their ids. What the Views are called may be the Database's words, so it isn't said. */
function keptOf({ database: _id, name: _name, more, ...first }: ViewAttrs): string {
  const others = more.map(({ name: _its, ...settings }) => settings);
  return JSON.stringify(others.length > 0 ? { ...first, more: others } : first);
}

/** `there` are the texts that have Views already: what stands in one of them may stay. */
export function viewWords(tools: Tools, there: () => readonly (Node | null)[]): ViewWords {
  const databaseOf = databasesSeen(tools);
  const linesOf = (block: ViewAttrs): Written => {
    const seen = databaseOf(block.database);
    const address = ["database", pageAddressOf(block.database)] as const;
    if (!seen) return { block: new Map([address, ["kept", keptOf(block)]]), views: [new Map()] };
    const [first, ...others] = viewsOfBlock(block).map((view) => viewLines(view, seen.setup));
    const itself = block.hidesControls ? [address, [hides, "true"] as const] : [address];
    return { block: new Map(itself), views: [first!, ...others] };
  };
  return {
    ...newRowWords(tools, {
      databaseOf,
      named: (address) => named(tools, address, "a button for its rows"),
      there,
    }),
    ...customBlockWords(tools, there),
    write: (block) => asText(linesOf(block)),
    read: (text) => {
      const lines = /^\s*database\s*:/.test(text) ? linesIn(text) : null;
      const address = lines?.block.get("database");
      if (!lines || address === undefined) {
        throw new ToolRefusal(
          "A block in the language “view” is a View of a Database, and starts with “database: /pages/<id>”. For code, name another language.",
        );
      }
      const id = pageIdFrom(address);
      const standing = there()
        .flatMap((doc) => (doc ? viewsIn(doc) : []))
        .filter((block) => block.database === id)
        .map((block) => ({ block, lines: linesOf(block) }));
      const same = standing.find((each) => asText(each.lines) === asText(lines));
      if (same) return same.block;
      const { database, setup } = named(tools, address);
      if (lines.block.has("kept")) throw noSuchLine();
      if (lines.views.length > maxViewsInBlock) {
        throw new ToolRefusal(`A block has ${maxViewsInBlock} Views at most.`);
      }
      const known = standing.flatMap((each) =>
        viewsOfBlock(each.block).map((view, index) => ({ view, lines: each.lines.views[index]! })),
      );
      const settings = lines.views.map((asked) => {
        const like = known
          .map((each) => ({
            ...each,
            equal: [...asked].filter(([name, value]) => each.lines.get(name) === value).length,
          }))
          .toSorted((a, b) => b.equal - a.equal)[0];
        return settingsIn(asked, setup, like, seenBy(tools, database));
      });
      const names = namesIn(lines.views);
      const more = settings.slice(1).map((each, index) => ({ ...each, name: names[index + 1]! }));
      const hidesControls = hidesIn(lines.block);
      return { database, ...settings[0]!, name: names[0] ?? null, more, hidesControls };
    },
  };
}

/** Whether a block says that it hides the line over its rows. */
function hidesIn(block: Lines): boolean {
  const written = block.get(hides) ?? "false";
  if (written === "true" || written === "false") return written === "true";
  throw new ToolRefusal(`\`${hides}\` is true or false.`);
}

/** What the Views of a block are called; only the first can be without a name. */
function namesIn(views: readonly Lines[]): (string | null)[] {
  const names = views.map((lines) => {
    const written = lines.get("name");
    if (written === undefined) return null;
    const read = viewBlockSettings.shape.name.safeParse(wordsOf(written));
    if (read.success && read.data !== null) return read.data;
    throw new ToolRefusal("The name of a View is one line of up to 100 letters.");
  });
  for (const [index, name] of names.entries()) {
    const before = names.slice(0, index).flatMap((each) => (each === null ? [] : { name: each }));
    if (name !== null && viewNamed(name, { views: before })) {
      throw new ToolRefusal(`Two Views of one block can't both be called “${name}”.`);
    }
  }
  return names;
}

/** A name as JSON has it, or as it stands there. */
function wordsOf(written: string): string {
  try {
    const value = JSON.parse(written) as unknown;
    if (typeof value === "string") return value.replaceAll(/\s+/g, " ");
  } catch {
    // `tab: This month`, say.
  }
  return written;
}

/** Refused as Read refuses it, when the Session doesn't see it. */
function named({ sight, databases }: Tools, address: string, what = "a View of it") {
  const page = sight.page(address);
  const setup = databases.setup(page.id);
  if (!setup) throw new ToolRefusal(`This Page is no Database, so there can't be ${what}.`);
  return { database: page.id, setup: databases.gives(page.id, setup) };
}

const asKept = (view: ViewAttrs | NewRowAttrs | CustomBlockAttrs) =>
  JSON.stringify(Object.entries(view).toSorted(([a], [b]) => (a < b ? -1 : 1)));

/** Each View, each button for new rows and each Custom block in a text. */
const setUpIn = (text: Node) => [...viewsIn(text), ...newRowsIn(text), ...customBlocksIn(text)];

/**
 * Refuses a text with a View of a Database the Session doesn't see, or Read would give
 * its rows once it does, and one with a button for its rows, or a Custom block it doesn't see. One the Page had before the change stays, set up as it was, and
 * there is no second one of it.
 */
export function refuseUnseenViews(tools: Tools, text: Node, before?: Node): void {
  const had = before ? setUpIn(before).map(asKept) : [];
  for (const view of setUpIn(text)) {
    const at = had.indexOf(asKept(view));
    if (at !== -1) had.splice(at, 1);
    else if ("block" in view && !("database" in view))
      blockSeen(tools.sight, pageAddressOf(view.block));
    else named(tools, pageAddressOf((view as ViewAttrs | NewRowAttrs).database));
  }
}

/** What a block says, View by View; what goes on in the next line belongs to the one before. */
function linesIn(text: string): Written {
  const block = new Map<string, string>();
  const first = new Map<string, string>();
  const others: Map<string, string>[] = [];
  let last: { of: Map<string, string>; name: string } | undefined;
  for (const line of text.split("\n")) {
    const [, said, value = ""] = /^\s*([a-zA-Z]+)\s*:\s*(.*?)\s*$/.exec(line) ?? [];
    if (said !== undefined) {
      if (said === "tab") others.push(new Map());
      const isOfBlock = said === "database" || said === "kept" || said === hides;
      const name = said === "tab" ? "name" : said;
      if (!isOfBlock && name !== "name" && !isLine(name)) throw noSuchLine();
      last = { of: isOfBlock ? block : (others.at(-1) ?? first), name };
      last.of.set(name, value);
    } else if (line.trim() !== "") {
      if (last === undefined) throw noSuchLine();
      last.of.set(last.name, `${last.of.get(last.name)} ${line.trim()}`);
    }
  }
  return { block, views: [first, ...others] };
}

const noSuchLine = () =>
  new ToolRefusal(
    `Each line of a View is “database: ” and its address, or one of these with its value as JSON: ${[hides, "name", ...lineNames, "tab"].join(", ")}.`,
  );

/** Whether these words, which a Page doesn't have, are a View's: they go by its Database's setup. */
export const areOfView = (words: string): boolean =>
  /^\s*(```+\s*(?:view|new-row|custom-block)\s*$|database\s*:\s*\/pages\/)/m.test(words) ||
  words.split("\n").some((line) => {
    const name = /^\s*([a-zA-Z]+)\s*:/.exec(line)?.[1] ?? "";
    return name === hides || isLine(name);
  });

/** Whether a block of Views reads otherwise once its Database is set up as `after`. */
export const readsOtherwise = (
  block: ViewAttrs,
  { before, after }: { before: DatabaseSetup; after: DatabaseSetup },
): boolean =>
  viewsOfBlock(block).some(
    (view) =>
      JSON.stringify(settingLines(view, before)) !== JSON.stringify(settingLines(view, after)),
  );

const viewLines = (view: ViewInBlock, setup: DatabaseSetup): Lines =>
  new Map<string, string>([
    ...(view.name === null ? [] : [["name", JSON.stringify(view.name)] as const]),
    ...settingLines(view, setup),
  ]);

/** What differs from a plain table, but for its layout and what it shows, which are always said. */
function settingLines(view: ViewSettings, setup: DatabaseSetup): [Line, string][] {
  const nameOf = (id: string) => propertiesOf(setup).find((each) => each.id === id)?.name;
  const { by } = view.layout === "board" ? columnsFrom(setup, view) : { by: null };
  const isChart = view.layout === "chart";
  const grouped = hasGroups(view.layout) ? groupsFrom(setup, view) : { by: null };
  const under = underOf(setup, view);
  const { on } = hasDays(view.layout) ? daysFrom(setup, view) : { on: null };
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
  const wrapped = view.layout === "table" ? wrappedIn(setup, view) : [];
  const oneSaid = (each: ViewCondition) => conditionSaid(setup, each) ?? { skipped: each };
  const said: ViewInText = {
    layout: view.layout,
    ...(by ? { columnsFrom: by.name } : {}),
    ...(grouped.by
      ? { groups: { property: grouped.by.name, ...(grouped.step ? { step: grouped.step } : {}) } }
      : {}),
    ...(under ? { under: under.name } : {}),
    ...(isChart ? { chart: view.chart } : {}),
    ...(view.layout === "gallery" ? { gallery: view.gallery } : {}),
    ...(view.layout === "calendar" ? { calendar: view.calendar } : {}),
    ...(view.layout === "timeline"
      ? { timeline: { until: untilOf(setup, view)?.name ?? null, step: view.timeline.step } }
      : {}),
    ...(view.layout === "dashboard"
      ? {
          tiles: tilesOf(setup, view).map(({ tile: { wide }, view: { name } }) => ({
            view: name,
            ...(wide ? { wide } : {}),
          })),
        }
      : {}),
    ...(view.layout === "custom" && view.block !== null
      ? { block: pageAddressOf(view.block) }
      : {}),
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
      ? {
          filters: view.filters.map((each) =>
            "filters" in each
              ? { match: each.match, filters: each.filters.map(oneSaid) }
              : oneSaid(each),
          ),
        }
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
            property: property === titleColumn ? titleNameOf(setup) : nameOf(property)!,
            ...(down ? { down } : {}),
          })),
        }
      : {}),
    shown: shownIn(setup, view).map(({ name }) => name),
    ...(widths.length > 0 ? { widths: Object.fromEntries(widths) } : {}),
    ...(wrapped.length > 0 ? { wrapped: wrapped.map(({ name }) => name) } : {}),
    ...(view.opens !== null && opensRows(view.layout) ? { opens: view.opens } : {}),
  };
  return Object.entries(said).map(([name, value]) => [name as Line, JSON.stringify(value)]);
}

/** A condition by the names of what it asks; null for one that counts for nothing now. */
function conditionSaid(setup: DatabaseSetup, condition: ViewCondition) {
  const { property: id, test, value } = condition;
  const property = [askedTitle(setup), ...setup.properties].find((each) => each.id === id);
  if (!property || !conditionCounts(setup, condition)) return null;
  if (typeof value === "number") return { property: property.name, test, number: value };
  if (asksForWords(test)) return { property: property.name, test, words: String(value) };
  if (asksForDay(test)) return { property: property.name, test, day: String(value) };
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
  lines: Lines,
  setup: DatabaseSetup,
  like: { view: ViewSettings; lines: Lines } | undefined,
  seen: ReturnType<typeof seenBy>,
): ViewSettings {
  const { refuseUnseen } = seen;
  const plain = { ...plainView, shown: shownAtFirst(setup) };
  const { filters: hadLines = [], sorts = [], colours: coloured = [] } = like?.view ?? {};
  const isAsThere = (name: Line) => like !== undefined && like.lines.get(name) === lines.get(name);
  const of = <Name extends Line>(name: Name): ViewInText[Name] => {
    const written = lines.get(name);
    return written === undefined ? undefined : valueIn(name, written);
  };
  /** One setting: as it is kept there, or as it is given, or a plain View's. */
  const setting = <Name extends "match" | "sorts" | "shown" | "widths" | "wrapped" | "opens">(
    name: Name,
  ) =>
    like && isAsThere(name)
      ? like.view[name]
      : (settingsGiven({ [name]: of(name) }, setup, { ...plain, sorts }, seen)[name] ??
        plain[name]);
  const had = conditionsIn(hadLines);
  type WrittenCondition = Exclude<NonNullable<ViewInText["filters"]>[number], { filters: unknown }>;
  const condition = (each: WrittenCondition) =>
    "skipped" in each
      ? asWas(had, each.skipped)
      : conditionGiven(setup, each, { inPage: true, had, refuseUnseen });
  const filters = () =>
    of("filters")?.map((each) =>
      "filters" in each
        ? { match: each.match, filters: each.filters.map(condition) }
        : condition(each),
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
    const {
      by,
      on,
      folded,
      groups,
      under,
      chart,
      gallery,
      calendar,
      timeline,
      tiles,
      block,
      totals,
    } = like?.view ?? plain;
    const layout = of("layout") ?? "table";
    const isFolding = isInLines(layout);
    const isChart = layout === "chart";
    const isGallery = layout === "gallery";
    const isCalendar = layout === "calendar";
    const isTimeline = layout === "timeline";
    const isDashboard = layout === "dashboard";
    const isCustom = layout === "custom";
    const asked = {
      layout,
      ...(layout === "board" ? { columnsFrom: of("columnsFrom"), folded: of("folded") } : {}),
      ...(hasDays(layout) ? { on: of("on") } : {}),
      ...(isFolding ? { groups: of("groups"), under: of("under"), folded: of("folded") } : {}),
      ...(isChart ? { groups: of("groups"), chart: of("chart") } : {}),
      ...(isGallery ? { gallery: of("gallery") } : {}),
      ...(isCalendar ? { calendar: of("calendar") } : {}),
      ...(isTimeline ? { timeline: of("timeline") } : {}),
      ...(isDashboard ? { tiles: of("tiles") } : {}),
      ...(isCustom ? { block: of("block") } : {}),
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
      under: isFolding ? null : under,
      chart: isChart ? plain.chart : chart,
      gallery: isGallery ? plain.gallery : gallery,
      calendar: isCalendar ? plain.calendar : calendar,
      timeline: isTimeline ? plain.timeline : timeline,
      tiles: isDashboard ? plain.tiles : tiles,
      block: isCustom ? plain.block : block,
      totals: hasTotals(layout) ? [] : totals,
      folded: [],
      ...settingsGiven(asked, setup, { ...plain, by, on }, seen),
      ...(isFoldedAsBefore ? { folded } : {}),
    };
  };
  return {
    match: setting("match"),
    sorts: setting("sorts"),
    shown: setting("shown"),
    widths: setting("widths"),
    wrapped: setting("wrapped"),
    opens: setting("opens"),
    filters: like && isAsThere("filters") ? like.view.filters : filters(),
    colours: like && isAsThere("colours") ? like.view.colours : colours(),
    ...(like && layoutLines.every(isAsThere)
      ? {
          layout: like.view.layout,
          by: like.view.by,
          groups: like.view.groups,
          under: like.view.under,
          chart: like.view.chart,
          gallery: like.view.gallery,
          calendar: like.view.calendar,
          timeline: like.view.timeline,
          tiles: like.view.tiles,
          block: like.view.block,
          totals: like.view.totals,
          folded: like.view.folded,
          on: like.view.on,
        }
      : laidOut()),
  } as ViewSettings;
}
