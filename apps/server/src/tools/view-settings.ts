// A View in an agent's words, said and read by one table: each setting by its name, with
// the layouts that go by it, how it is said, and how it is read back. `views` in Change a
// Database has these words, and so has a View in a Page's text, as lines.
//
// The two differ in what they do with what they are given. Change a Database changes one
// View: what it doesn't name stays, and a setting of another layout is refused. A text says
// a View whole: a line that is left out is as in a new View, one of another layout counts
// for nothing, and one that reads as before keeps what it stands for, with whatever it
// names that is gone by now.
//
// What isn't told to the Session, neither of them can go by (view-seen.ts).

import { isDeepStrictEqual } from "node:util";
import {
  day,
  noValueColumn,
  pageAddressOf,
  pageIdFrom,
  titleColumn,
  viewInText,
  viewLayouts,
  type DatabaseSetup,
  type Property,
  type ViewColour,
  type ViewCondition,
  type ViewInText,
  type ViewLayout,
  type ViewPatch,
  type ViewSettings,
} from "@loom/contract";
import {
  canWrap,
  columnProperties,
  columnsFrom,
  conditionsIn,
  dayProperties,
  daysFrom,
  foldedOf,
  groupOf,
  groupProperties,
  groupsFrom,
  hasDays,
  hasGroups,
  hasOptions,
  hasTotals,
  isInLines,
  isTitleNamed,
  newGroups,
  opensRows,
  optionNamed,
  optionOf,
  plainView,
  propertiesOf,
  shownAtFirst,
  shownIn,
  shownType,
  sortsOf,
  stepStart,
  tilesOf,
  titleAndProperties,
  titleNameOf,
  totalsShown,
  underOf,
  untilOf,
  viewFault,
  viewNamed,
  viewsForTiles,
  wrappedIn,
  type GroupedBy,
} from "@loom/databases";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { whatIsWrong } from "../agents/wrong-input.ts";
import { asContent } from "./content.ts";
import { noSuchOption, propertyNamed } from "./row-values.ts";
import { conditionGiven, conditionSaid, faulty, isAmong } from "./view-conditions.ts";
import type { SeenByView } from "./view-seen.ts";

export type SettingName = keyof ViewInText;
type Words<Name extends SettingName> = Exclude<ViewInText[Name], undefined>;
/** The settings of one View by their names, each as JSON. */
export type SettingLines = ReadonlyMap<string, string>;

/** What a setting is read with. */
interface Reading {
  setup: DatabaseSetup;
  /** What the View is set to until then. */
  was: ViewSettings;
  /** The layout it has from then on. */
  layout: ViewLayout;
  /** What the settings before this one came to. */
  soFar: Readonly<ViewPatch>;
  seen: SeenByView;
  inPage: boolean;
  idOf: (name: string) => string;
  /** The same, or the title's. */
  columnOf: (name: string) => string;
  propertyOf: (id: string) => Property;
  refuseFault: (to: ViewPatch) => void;
}

interface Setting<Name extends SettingName> {
  /** What a View keeps it as. */
  keptAs: keyof ViewSettings;
  /** Whether a layout goes by it. Without this each of them does. */
  of?: (layout: ViewLayout) => boolean;
  /** Of a layout, but read by itself: nothing else about the layout hangs on it. */
  alone?: true;
  /** Undefined where it goes without saying. */
  say: (view: ViewSettings, setup: DatabaseSetup) => Words<Name> | undefined;
  read: (words: Words<Name>, reading: Reading) => ViewPatch;
  /** What a View starts with that gets such a layout, and isn't told this. */
  atFirst?: (reading: Reading) => ViewPatch;
}
type Settings = { [Name in SettingName]: Setting<Name> };

const isOnly = (layout: ViewLayout) => (other: ViewLayout) => other === layout;

/** In the order they are said and read in: `folded` goes by what makes the columns or groups. */
const settings: Settings = {
  layout: {
    keptAs: "layout",
    say: ({ layout }) => layout,
    read: (layout) => ({ layout }),
  },
  columnsFrom: {
    keptAs: "by",
    of: isOnly("board"),
    say: (view, setup) => columnsFrom(setup, view).by?.name,
    read: (name, { idOf, refuseFault }) => {
      const by = idOf(name);
      refuseFault({ by });
      return { by };
    },
    atFirst: ({ setup, was }) => {
      if (columnsFrom(setup, was).by) return {};
      const [first] = columnProperties(setup);
      if (first) return { by: first.id };
      throw new ToolRefusal(
        "A board needs a Status or a Choice for its columns. change_database can `add` one, in the same call too.",
      );
    },
  },
  groups: {
    keptAs: "groups",
    of: hasGroups,
    say: (view, setup) => {
      const { by, step } = { step: undefined, ...groupsFrom(setup, view) };
      return by ? { property: by.name, ...(step ? { step } : {}) } : undefined;
    },
    read: (groups, { layout, idOf, propertyOf, refuseFault }) => {
      if (groups === null) {
        if (layout !== "chart") return { groups };
        throw new ToolRefusal("A chart needs `groups`: they are what stands along it.");
      }
      const property = idOf(groups.property);
      refuseFault({ groups: { property, ...(groups.step ? { step: groups.step } : {}) } });
      const step = groups.step ?? newGroups(propertyOf(property)).step;
      return { groups: { property, ...(step ? { step } : {}) } };
    },
    atFirst: ({ setup, was, layout }) => {
      if (layout !== "chart" || groupsFrom(setup, was).by) return {};
      const [first] = groupProperties(setup);
      if (first) return { groups: newGroups(first) };
      throw new ToolRefusal(
        "A chart needs a Date, a Status, a Choice or a Checkbox to stand along it. change_database can `add` one, in the same call too.",
      );
    },
  },
  under: {
    keptAs: "under",
    of: isInLines,
    say: (view, setup) => underOf(setup, view)?.name,
    read: (name, { idOf, propertyOf, refuseFault, seen }) => {
      if (name === null) return { under: null };
      const under = idOf(name);
      refuseFault({ under });
      const property = propertyOf(under);
      if (property.linksTo !== seen.databaseId) throw faulty({ is: "under", property });
      return { under };
    },
  },
  chart: {
    keptAs: "chart",
    of: isOnly("chart"),
    say: ({ chart }) => chart,
    read: (chart, { was }) => ({ chart: { ...was.chart, ...withoutLeftOut(chart) } }),
  },
  gallery: {
    keptAs: "gallery",
    of: isOnly("gallery"),
    say: ({ gallery }) => gallery,
    read: (gallery, { was }) => ({ gallery: { ...was.gallery, ...withoutLeftOut(gallery) } }),
  },
  calendar: {
    keptAs: "calendar",
    of: isOnly("calendar"),
    say: ({ calendar }) => calendar,
    read: (calendar) => ({ calendar }),
  },
  timeline: {
    keptAs: "timeline",
    of: isOnly("timeline"),
    say: (view, setup) => ({
      until: untilOf(setup, view)?.name ?? null,
      step: view.timeline.step,
    }),
    read: ({ until: name, step }, { was, idOf, propertyOf, refuseFault, seen }) => {
      const until = name ? idOf(name) : name === null ? null : was.timeline.until;
      const timeline = { until, step: step ?? was.timeline.step };
      refuseFault({ timeline });
      if (until !== null && until !== was.timeline.until) seen.refuseUnseen(propertyOf(until));
      return { timeline };
    },
  },
  tiles: {
    keptAs: "tiles",
    of: isOnly("dashboard"),
    say: (view, setup) =>
      tilesOf(setup, view).map(({ tile: { wide }, view: { name } }) => ({
        view: name,
        ...(wide ? { wide } : {}),
      })),
    read: (asked, { setup, refuseFault }) => {
      const tiles = asked.map(({ view: name, wide = false }) => {
        const tile = viewNamed(name, setup);
        if (tile && tile.layout !== "dashboard") return { view: tile.id, wide };
        const names = viewsForTiles(setup).map((each) => `- ${each.name}`);
        throw new ToolRefusal(
          `A dashboard can show these Views of its Database:\n${asContent(names.join("\n"))}`,
        );
      });
      refuseFault({ tiles });
      return { tiles };
    },
  },
  block: {
    keptAs: "block",
    of: isOnly("custom"),
    say: ({ block }) => (block === null ? undefined : pageAddressOf(block)),
    read: (address, { seen }) => ({ block: seen.blockAt(address) }),
    atFirst: ({ was }) => {
      if (was.block !== null) return {};
      throw new ToolRefusal(
        "A custom View needs in `block` the address of the Custom block that draws its rows. Make that first, with create.",
      );
    },
  },
  totals: {
    keptAs: "totals",
    of: hasTotals,
    // Figures and a chart without any count the rows, which goes without saying.
    say: (view, setup) =>
      view.totals.length === 0
        ? undefined
        : unlessNone(
            totalsShown(setup, view).map(({ property, total, label }) => ({
              property: property?.name ?? titleNameOf(setup),
              total,
              ...(label === undefined ? {} : { label }),
            })),
          ),
    read: (asked, { columnOf, refuseFault }) => {
      const totals = asked.map(({ property, total, label }) => ({
        property: columnOf(property),
        total,
        ...(label === undefined ? {} : { label }),
      }));
      refuseFault({ totals });
      return { totals };
    },
  },
  folded: {
    keptAs: "folded",
    of: (layout) => layout === "board" || isInLines(layout),
    say: (view, setup) => {
      if (view.layout === "board") {
        const { by } = columnsFrom(setup, view);
        if (!by) return undefined;
        return unlessNone(foldedOf(by, view).map(({ option }) => option?.name ?? null));
      }
      const from = groupsFrom(setup, view);
      return from.by ? unlessNone(foldedGroups(from, view.folded)) : undefined;
    },
    read: (names, { setup, was, layout, soFar }) => {
      const now = { ...was, ...soFar };
      if (layout === "board") {
        const { by } = columnsFrom(setup, now);
        if (!by) throw new ToolRefusal("Say with `columnsFrom` where the columns come from.");
        return { folded: [...new Set(names.map((name) => optionGiven(by, name)))] };
      }
      const from = groupsFrom(setup, now);
      if (from.by) return { folded: [...new Set(names.map((name) => groupGiven(from, name)))] };
      if (names.length === 0) return { folded: [] };
      throw new ToolRefusal(`A ${layout} folds only its \`groups\`, and this one has none.`);
    },
  },
  on: {
    keptAs: "on",
    of: hasDays,
    say: (view, setup) => daysFrom(setup, view).on?.name,
    read: (name, { was, idOf, propertyOf, refuseFault, seen }) => {
      const on = idOf(name);
      refuseFault({ on });
      if (on !== was.on) seen.refuseUnseen(propertyOf(on));
      return { on };
    },
    atFirst: ({ setup, was, layout, seen }) => {
      if (daysFrom(setup, was).on) return {};
      const [first] = dayProperties(setup);
      if (!first) {
        throw new ToolRefusal(
          `A ${layout} needs a Date for its days. change_database can \`add\` one, in the same call too.`,
        );
      }
      seen.refuseUnseen(first);
      return { on: first.id };
    },
  },
  match: {
    keptAs: "match",
    say: ({ match }) => (match === "any" ? match : undefined),
    read: (match) => ({ match }),
  },
  filters: {
    keptAs: "filters",
    say: ({ filters }, setup) => {
      const one = (each: ViewCondition) => conditionSaid(setup, each) ?? { skipped: each };
      return unlessNone(
        filters.map((each) =>
          "filters" in each ? { match: each.match, filters: each.filters.map(one) } : one(each),
        ),
      );
    },
    read: (asked, { setup, was, seen: { refuseUnseen }, inPage }) => {
      const had = conditionsIn(was.filters);
      type Asked = Exclude<(typeof asked)[number], { filters: unknown }>;
      const one = (each: Asked): ViewCondition =>
        "skipped" in each
          ? asWas(had, each.skipped)
          : conditionGiven(each, { setup, had, inPage, refuseUnseen });
      return {
        filters: asked.map((each) =>
          "filters" in each ? { match: each.match, filters: each.filters.map(one) } : one(each),
        ),
      };
    },
  },
  colours: {
    keptAs: "colours",
    say: ({ colours }, setup) =>
      unlessNone(
        colours.map((each) => {
          const asked = conditionSaid(setup, each);
          return asked ? { ...asked, colour: each.colour } : { skipped: each };
        }),
      ),
    read: (asked, { setup, was, seen: { refuseUnseen }, inPage }) => {
      const had = was.colours.map(conditionOf);
      return {
        colours: asked.map((each) => {
          if ("skipped" in each) return asWas(was.colours, each.skipped);
          const { colour, ...condition } = each;
          return { ...conditionGiven(condition, { setup, had, inPage, refuseUnseen }), colour };
        }),
      };
    },
  },
  sorts: {
    keptAs: "sorts",
    say: (view, setup) =>
      unlessNone(
        sortsOf(setup, view).map(({ property, down }) => ({
          property: columnNamed(setup, property)!,
          ...(down ? { down } : {}),
        })),
      ),
    read: (asked, { was, columnOf, propertyOf, refuseFault, seen }) => {
      const sorts = asked.map(({ property, down = false }) => ({
        property: columnOf(property),
        down,
      }));
      refuseFault({ sorts });
      for (const each of sorts) {
        if (!isAmong(was.sorts, each)) seen.refuseUnseen(propertyOf(each.property));
      }
      return { sorts };
    },
  },
  shown: {
    keptAs: "shown",
    say: (view, setup) => shownIn(setup, view).map(({ name }) => name),
    read: (names, { idOf }) => ({ shown: [...new Set(names.map(idOf))] }),
  },
  widths: {
    keptAs: "widths",
    say: ({ widths }, setup) => {
      const said = Object.entries(widths).flatMap(([id, width]) => {
        const column = columnNamed(setup, id);
        return column === undefined ? [] : [[column, width] as const];
      });
      return said.length > 0 ? Object.fromEntries(said) : undefined;
    },
    read: (asked, { was, columnOf }) => {
      const widths = { ...was.widths };
      for (const [name, width] of Object.entries(asked)) {
        const column = columnOf(name);
        if (width === null) delete widths[column];
        else widths[column] = width;
      }
      return { widths };
    },
  },
  wrapped: {
    keptAs: "wrapped",
    of: isOnly("table"),
    alone: true,
    say: (view, setup) => unlessNone(wrappedIn(setup, view).map(({ name }) => name)),
    read: (names, { was, columnOf, propertyOf }) => {
      const wrapped = [...new Set(names.map(columnOf))];
      for (const id of wrapped) {
        const property = propertyOf(id);
        if (!was.wrapped.includes(id) && !canWrap(property)) {
          throw new ToolRefusal(`What “${property.name}” holds always fits in one line.`);
        }
      }
      return { wrapped };
    },
  },
  opens: {
    keptAs: "opens",
    of: opensRows,
    alone: true,
    say: ({ opens }) => opens ?? undefined,
    read: (opens) => ({ opens }),
  },
};

export const settingNames = Object.keys(settings) as SettingName[];
export const isSetting = (name: string): name is SettingName => Object.hasOwn(settings, name);

/** Whether a layout goes by a setting. What it doesn't go by stays in the View, for another layout. */
export const goesBy = (layout: ViewLayout, name: SettingName): boolean =>
  settings[name].of?.(layout) ?? true;

/** They say together how the rows are laid out, so they are read again together. */
const laidOutBy: ReadonlySet<SettingName> = new Set(
  settingNames.filter((name) => name === "layout" || (settings[name].of && !settings[name].alone)),
);

/** What a View is set to, but for what is as in a new one; its layout and what it shows are always said. */
export function settingsSaid(view: ViewSettings, setup: DatabaseSetup): [SettingName, string][] {
  return settingNames.flatMap((name): [SettingName, string][] => {
    const words = goesBy(view.layout, name) ? settings[name].say(view, setup) : undefined;
    return words === undefined ? [] : [[name, JSON.stringify(words)]];
  });
}

/** What to set for a View of its Database to be as asked, where the rest of it stays as it `was`. */
export function settingsGiven(
  asked: ViewInText,
  about: { setup: DatabaseSetup; was: ViewSettings; seen: SeenByView },
): ViewPatch {
  const layout = asked.layout ?? about.was.layout;
  for (const name of settingNames) {
    if (!goesBy(layout, name) && asks(name, asked[name])) throw ofAnotherLayout(name);
  }
  return patchOf(asked, { ...about, inPage: false });
}

/**
 * What the lines of a View in a Page's text set it to. `like` is a View that stands there
 * already, with its lines: what reads as in that is as it is kept in it.
 */
export function settingsRead(
  lines: SettingLines,
  {
    setup,
    like,
    seen,
  }: {
    setup: DatabaseSetup;
    like: { view: ViewSettings; lines: SettingLines } | undefined;
    seen: SeenByView;
  },
): ViewSettings {
  const plain: ViewSettings = { ...plainView, shown: shownAtFirst(setup) };
  const there = like?.view ?? plain;
  const isAsThere = (name: SettingName) =>
    like !== undefined && like.lines.get(name) === lines.get(name);
  const isLaidOutAsThere = [...laidOutBy].every(isAsThere);
  const layout = lineIn("layout", lines) ?? plain.layout;
  const stays = (name: SettingName) =>
    (laidOutBy.has(name) ? isLaidOutAsThere : isAsThere(name)) ||
    // It is there again once the View has a layout again that goes by it.
    !goesBy(layout, name) ||
    // What is folded of groups is no line where it can't be said.
    (name === "folded" && isInLines(layout) && !lines.has("folded") && !lines.has("groups"));

  const [kept, others] = [settingNames.filter(stays), settingNames.filter((name) => !stays(name))];
  const asked = Object.fromEntries(others.map((name) => [name, lineIn(name, lines)])) as ViewInText;
  if (!isLaidOutAsThere) asked.layout = layout;
  const { by, on, filters, sorts, colours } = there;
  return {
    ...plain,
    // A board and a calendar always have one, so without a line it stays.
    by,
    on,
    ...patchOf(asked, {
      setup,
      was: { ...plain, layout, by, on, filters, sorts, colours },
      seen,
      inPage: true,
    }),
    ...Object.fromEntries(
      kept.map((name) => [settings[name].keptAs, there[settings[name].keptAs]]),
    ),
  };
}

/** What is asked, by ids, setting by setting. Those of another layout are passed over. */
function patchOf(
  asked: ViewInText,
  {
    setup,
    was,
    seen,
    inPage,
  }: { setup: DatabaseSetup; was: ViewSettings; seen: SeenByView; inPage: boolean },
): ViewPatch {
  const patch: ViewPatch = {};
  const layout = asked.layout ?? was.layout;
  const idOf = (name: string) => propertyNamed(propertiesOf(setup), name).id;
  const reading: Reading = {
    setup,
    was,
    layout,
    soFar: patch,
    seen,
    inPage,
    idOf,
    columnOf: (name) => (isTitleNamed(name, setup) ? titleColumn : idOf(name)),
    propertyOf: (id) => titleAndProperties(setup).find((each) => each.id === id)!,
    refuseFault: (to) => {
      const fault = viewFault(setup, was, to);
      if (fault) throw faulty(fault);
    },
  };
  const read = <Name extends SettingName>(name: Name): ViewPatch | undefined => {
    const setting: Setting<Name> = settings[name];
    const words = asked[name];
    if (words !== undefined) return setting.read(words as Words<Name>, reading);
    return asked.layout && setting.atFirst?.(reading);
  };
  for (const name of settingNames) if (goesBy(layout, name)) Object.assign(patch, read(name));
  return patch;
}

/** A line's value as JSON; a word alone is that word. */
function lineIn<Name extends SettingName>(name: Name, lines: SettingLines): ViewInText[Name] {
  const written = lines.get(name);
  if (written === undefined) return undefined;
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

/** Null and an empty list ask nothing of a layout that has no such thing. Even no `tiles` are a dashboard's alone. */
const asks = (name: SettingName, words: unknown): boolean =>
  words !== undefined &&
  words !== null &&
  (name === "tiles" || !Array.isArray(words) || words.length > 0);

function ofAnotherLayout(name: SettingName): ToolRefusal {
  if (name === "opens") {
    return new ToolRefusal(
      "`opens` is for a View that shows rows of its own. Those of a dashboard open as each of its `tiles` says.",
    );
  }
  const layouts = viewLayouts.filter((layout) => goesBy(layout, name)).map((each) => `“${each}”`);
  const last = layouts.pop()!;
  const all = layouts.length > 0 ? `${layouts.join(", ")} or ${last}` : last;
  return new ToolRefusal(`\`${name}\` is for a View whose \`layout\` is ${all}.`);
}

const unlessNone = <Of>(all: Of[]): Of[] | undefined => (all.length > 0 ? all : undefined);

const withoutLeftOut = <Of extends object>(all: Of) =>
  Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined)) as {
    [Name in keyof Of]?: Exclude<Of[Name], undefined>;
  };

const columnNamed = (setup: DatabaseSetup, id: string): string | undefined =>
  id === titleColumn
    ? titleNameOf(setup)
    : propertiesOf(setup).find((each) => each.id === id)?.name;

/** What a rule for a colour asks, without the colour. */
const conditionOf = ({ property, test, value }: ViewColour): ViewCondition => ({
  property,
  test,
  ...(value === undefined ? {} : { value }),
});

/** One that is skipped, which can only be there already. */
const asWas = <Asked extends ViewCondition>(all: readonly Asked[], skipped: Asked): Asked => {
  const there = all.find((one) => isDeepStrictEqual(one, skipped));
  if (there) return there;
  throw new ToolRefusal("`skipped` can only stay as read gave it.");
};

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

function optionGiven(by: Property, name: string | null): string {
  if (name === null) return noValueColumn;
  const option = optionNamed(by, name);
  if (!option) throw noSuchOption(by);
  return option.id;
}

/** The group an agent names. */
function groupGiven(from: GroupedBy, name: string | null): string {
  const type = shownType(from.by);
  if (name === null || type === "status" || type === "choice") return optionGiven(from.by, name);
  const held =
    type === "checkbox"
      ? ({ true: true, false: false } as Record<string, boolean>)[name]
      : type === "date"
        ? day.safeParse(name).data
        : [pageIdFrom(name) ?? []].flat();
  if (held === undefined || (Array.isArray(held) && held.length === 0)) {
    throw new ToolRefusal(
      "`folded` names a group by a day in it, by “true” or “false”, or by the address of its Page.",
    );
  }
  return groupOf(from, held);
}
