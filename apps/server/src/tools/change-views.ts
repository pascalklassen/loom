// The Views in Claude's Change a Database: made, named, put in order, set up and
// deleted, by the names of the Views and of the Properties. What a View is set to is
// given whole, but for its columns' widths.

import { isDeepStrictEqual } from "node:util";
import {
  day,
  pageIdFrom,
  rowsIn,
  noValueColumn,
  titleColumn,
  type ConditionGroup,
  type ConditionTest,
  type DatabaseSetup,
  type LoomToolInput,
  type Property,
  type View,
  type ViewCondition,
  type ViewPatch,
  type ViewColour,
  type ViewLayout,
  type ViewSort,
} from "@loom/contract";
import {
  asksForDay,
  asksForNumber,
  asksForValue,
  asksForWords,
  asLine,
  columnProperties,
  columnsFrom,
  dayProperties,
  isTitleNamed,
  daysFrom,
  groupOf,
  groupProperties,
  groupsFrom,
  newGroups,
  newView,
  optionNamed,
  askedTitle,
  propertiesOf,
  shownType,
  titleAndProperties,
  totalsOfColumn,
  typeName,
  viewFault,
  viewNamed,
  viewNameTrouble,
  viewsForTiles,
  hasDays,
  hasGroups,
  hasTotals,
  isInLines,
  opensRows,
  viewsOf,
  type GroupedBy,
  type ViewFault,
  conditionsIn,
  canWrap,
} from "@loom/databases";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { addViewTo, changeViewOf, removeViewOf } from "../databases/databases.ts";
import { asContent } from "./content.ts";
import { noSuchOption, propertyNamed } from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";
import { goesByUnseen } from "./sight.ts";
import type { Told } from "./told.ts";

type AskedOfView = NonNullable<LoomToolInput<"change_database">["views"]>[number];
type AskedCondition = Omit<NonNullable<AskedOfView["colours"]>[number], "test" | "colour"> & {
  test: ConditionTest;
};
type AskedGroup = Pick<ConditionGroup, "match"> & { filters: readonly AskedCondition[] };

/** Does what is asked of one View. `knows` is the setup as the agent last read it. */
export function changeView(
  told: Told,
  asked: AskedOfView,
  knows: DatabaseSetup,
  { databases, sight }: Pick<SessionTools, "databases" | "sight">,
): void {
  const { pages, databaseId } = told;
  const setup = () => databases.gives(databaseId, pages.setup(databaseId));
  const idOf = (name: string): string => {
    const found = viewNamed(name, setup());
    if (found) return found.id;
    const names = viewsOf(setup()).map((view) => `- ${view.name}`);
    throw new ToolRefusal(
      `This Database has no such View. It has these:\n${asContent(names.join("\n"))}`,
    );
  };
  const seen = seenBy({ databases, sight }, databaseId);
  const before = asked.before == null ? asked.before : idOf(asked.before);
  const name = asked.name === undefined ? undefined : asLine(asked.name);
  const refuseTaken = (own?: string) => {
    if (name !== undefined && viewNameTrouble(name, setup(), own) !== null) {
      throw new ToolRefusal("This Database has a View of that name already.");
    }
  };

  if (asked.view === undefined) {
    if (!name) throw new ToolRefusal("A new View needs a `name`.");
    if (asked.delete) throw new ToolRefusal("Say which `view` to delete.");
    refuseTaken();
    const settings = settingsGiven(asked, setup(), newView({ name, shown: [] }, 0, ""), seen);
    told.run(() => {
      const { id } = addViewTo(pages, databaseId, { ...settings, name });
      told.changed.add(id);
      if (before) changeViewOf(pages, databaseId, id, { before });
    });
    return;
  }

  const id = idOf(asked.view);
  const view = told.view(id)!;
  // What this call did to it before is no news.
  if (
    !told.changed.has(id) &&
    !isDeepStrictEqual(
      knows.views.find((each) => each.id === id),
      view,
    )
  ) {
    throw new ToolRefusal(
      "One of these Views was changed since you read it. Read the Database again.",
    );
  }
  told.changed.add(id);
  if (asked.delete) return told.run(() => removeViewOf(pages, databaseId, id));
  if (name === "") throw new ToolRefusal("A View needs a name.");
  refuseTaken(id);
  const settings = settingsGiven(asked, setup(), view, seen);
  told.run(() => changeViewOf(pages, databaseId, id, { ...settings, name, before }));
  // Moving one may count the others anew.
  if (before !== undefined) for (const each of setup().views) told.changed.add(each.id);
}

/** What the View goes by already may stay. */
const stays = (had: readonly object[], asked: object) =>
  had.some((each) => isDeepStrictEqual(each, asked));

type RefuseUnseen = (property: Property) => void;

/** What a View may go by, as far as the Session sees it. */
interface Seen {
  databaseId: string;
  refuseUnseen: RefuseUnseen;
  /** The id of the Custom block at an address. */
  blockAt: (address: string) => string;
}

export const seenBy = (
  tools: Pick<SessionTools, "databases" | "sight">,
  databaseId: string,
): Seen => ({
  databaseId,
  refuseUnseen: refusingUnseen(tools, databaseId),
  blockAt: (address) => {
    const page = tools.sight.page(address);
    if (page.block) return page.id;
    throw new ToolRefusal(
      "`block` is the address of a Custom block, and that Page is none. create makes one, with `block`.",
    );
  },
});

/** Refuses to go by what a Formula of this Database gives where some of that isn't told. */
export const refusingUnseen =
  ({ databases, sight }: Pick<SessionTools, "databases" | "sight">, databaseId: string) =>
  ({ id, type, name }: Property): void => {
    if (type !== "formula") return;
    const worked = databases.workedOut(databaseId, {
      sees: sight.seeing(),
      held: databases.valuesOfRows(databaseId),
    })!;
    const rows = rowsIn(sight.pages(), { id: databaseId });
    if (!goesByUnseen(worked, id, rows, { kept: true })) return;
    throw new ToolRefusal(
      `This Formula reads Pages this chat doesn't see, so it can't sort or filter by it, nor take days or colours from it.\n${asContent(name)}`,
    );
  };

/** What an agent may ask of a View in a text, and more than of one with its Database. */
type AskedSettings = Omit<
  AskedOfView,
  "view" | "name" | "before" | "delete" | "filters" | "colours"
> & {
  filters?: readonly (AskedCondition | AskedGroup)[] | undefined;
  colours?: readonly (AskedCondition & Pick<ViewColour, "colour">)[] | undefined;
};

/** What a rule for a colour asks, without the colour. */
export const conditionOf = ({ property, test, value }: ViewCondition): ViewCondition => ({
  property,
  test,
  ...(value === undefined ? {} : { value }),
});

/** What this comes to, by ids. `view` is what it is set to until then. */
export function settingsGiven(
  asked: AskedSettings,
  setup: DatabaseSetup,
  view: Pick<
    View,
    | "filters"
    | "sorts"
    | "widths"
    | "wrapped"
    | "layout"
    | "by"
    | "on"
    | "groups"
    | "under"
    | "chart"
    | "gallery"
    | "calendar"
    | "timeline"
    | "tiles"
    | "block"
    | "totals"
    | "colours"
  >,
  { databaseId, refuseUnseen, blockAt }: Seen,
): ViewPatch {
  const { match, filters, sorts, shown, widths, layout, columnsFrom: columns, folded, on } = asked;
  const properties = propertiesOf(setup);
  const idOf = (name: string) => propertyNamed(properties, name).id;
  const columnOf = (name: string) => (isTitleNamed(name, setup) ? titleColumn : idOf(name));
  const given: ViewPatch = {};
  if (match) given.match = match;
  const propertyOf = (id: string) => titleAndProperties(setup).find((each) => each.id === id)!;
  const refuseFault = (to: ViewPatch) => {
    const fault = viewFault(setup, view, to);
    if (fault) throw faulty(fault);
  };
  if (filters) {
    const about = { refuseUnseen, had: conditionsIn(view.filters) };
    const one = (each: AskedCondition) => conditionGiven(setup, each, about);
    given.filters = filters.map((each) =>
      "filters" in each ? { match: each.match, filters: each.filters.map(one) } : one(each),
    );
  }
  if (asked.colours) {
    const about = {
      refuseUnseen,
      had: view.colours.map(conditionOf),
    };
    given.colours = asked.colours.map(({ colour, ...each }) => ({
      ...conditionGiven(setup, each, about),
      colour,
    }));
  }
  if (shown) given.shown = [...new Set(shown.map(idOf))];
  if (sorts) {
    given.sorts = sorts.map(({ property, down = false }): ViewSort => ({
      property: columnOf(property),
      down,
    }));
    refuseFault({ sorts: given.sorts });
    for (const each of given.sorts) {
      if (!stays(view.sorts, each)) refuseUnseen(propertyOf(each.property));
    }
  }
  if (widths) {
    const all: Record<string, number> = { ...view.widths };
    for (const [name, width] of Object.entries(widths)) {
      const column = columnOf(name);
      if (width === null) delete all[column];
      else all[column] = width;
    }
    given.widths = all;
  }
  if (layout) given.layout = layout;
  const drawn = layout ?? view.layout;
  if (asked.wrapped) {
    if (drawn !== "table" && asked.wrapped.length > 0) {
      throw new ToolRefusal("`wrapped` is for a View whose `layout` is “table”.");
    }
    given.wrapped = [...new Set(asked.wrapped.map(columnOf))];
    for (const id of given.wrapped) {
      const property = propertyOf(id);
      if (!view.wrapped.includes(id) && !canWrap(property)) {
        throw new ToolRefusal(`What “${property.name}” holds always fits in one line.`);
      }
    }
  }
  if (!hasDays(drawn)) {
    if (on !== undefined) {
      throw new ToolRefusal("`on` is for a View whose `layout` is “calendar” or “timeline”.");
    }
  } else if (on !== undefined) {
    given.on = idOf(on);
    refuseFault({ on: given.on });
    if (given.on !== view.on) refuseUnseen(propertyOf(given.on));
  } else if (layout && !daysFrom(setup, view).on) {
    const [first] = dayProperties(setup);
    if (!first) {
      throw new ToolRefusal(
        `A ${drawn} needs a Date for its days. change_database can \`add\` one, in the same call too.`,
      );
    }
    given.on = first.id;
    refuseUnseen(first);
  }
  if (drawn !== "board" && columns !== undefined) {
    throw new ToolRefusal("`columnsFrom` is for a View whose `layout` is “board”.");
  }
  const isFigures = drawn === "figures";
  const isChart = drawn === "chart";
  if (!hasGroups(drawn) && asked.groups) {
    throw new ToolRefusal("`groups` is for a View whose `layout` is “table”, “list” or “chart”.");
  }
  if (!isInLines(drawn) && asked.under) {
    throw new ToolRefusal("`under` is for a View whose `layout` is “table” or “list”.");
  }
  if (!hasTotals(drawn) && asked.totals?.length) {
    throw new ToolRefusal(
      "`totals` is for a View whose `layout` is “table”, “list”, “figures” or “chart”.",
    );
  }
  if (!isChart && asked.chart) {
    throw new ToolRefusal("`chart` is for a View whose `layout` is “chart”.");
  }
  if (drawn !== "gallery" && asked.gallery) {
    throw new ToolRefusal("`gallery` is for a View whose `layout` is “gallery”.");
  }
  if (drawn !== "calendar" && asked.calendar) {
    throw new ToolRefusal("`calendar` is for a View whose `layout` is “calendar”.");
  }
  if (drawn !== "timeline" && asked.timeline) {
    throw new ToolRefusal("`timeline` is for a View whose `layout` is “timeline”.");
  }
  if (drawn !== "dashboard" && asked.tiles) {
    throw new ToolRefusal("`tiles` is for a View whose `layout` is “dashboard”.");
  }
  if (drawn !== "custom" && asked.block !== undefined) {
    throw new ToolRefusal("`block` is for a View whose `layout` is “custom”.");
  }
  if (asked.opens !== undefined) {
    if (asked.opens !== null && !opensRows(drawn)) {
      throw new ToolRefusal(
        "`opens` is for a View that shows rows of its own. Those of a dashboard open as each of its `tiles` says.",
      );
    }
    given.opens = asked.opens;
  }
  if (folded?.length && nothingToFold[drawn]) {
    throw new ToolRefusal(`${nothingToFold[drawn]} nothing to fold.`);
  }
  if (isInLines(drawn)) {
    return {
      ...given,
      ...rowsInLines(asked, {
        databaseId,
        setup,
        layout: drawn,
        view,
        idOf,
        columnOf,
        refuseFault,
      }),
    };
  }
  if (isChart) {
    const groups = groupsGiven(asked, { setup, idOf, refuseFault });
    if (asked.groups === null) {
      throw new ToolRefusal("A chart needs `groups`: they are what stands along it.");
    }
    if (layout && !groups.groups && !groupsFrom(setup, view).by) {
      const [first] = groupProperties(setup);
      if (!first) {
        throw new ToolRefusal(
          "A chart needs a Date, a Status, a Choice or a Checkbox to stand along it. change_database can `add` one, in the same call too.",
        );
      }
      groups.groups = newGroups(first);
    }
    const chart = asked.chart && { chart: { ...view.chart, ...withoutLeftOut(asked.chart) } };
    return { ...given, ...groups, ...chart, ...totalsGiven(asked, { columnOf, refuseFault }) };
  }
  if (isFigures) return { ...given, ...totalsGiven(asked, { columnOf, refuseFault }) };
  if (drawn === "feed") return given;
  if (drawn === "calendar") {
    return asked.calendar ? { ...given, calendar: asked.calendar } : given;
  }
  if (drawn === "dashboard") {
    if (!asked.tiles) return given;
    given.tiles = asked.tiles.map(({ view: name, wide = false }) => {
      const tile = viewNamed(name, setup);
      if (tile && tile.layout !== "dashboard") return { view: tile.id, wide };
      const names = viewsForTiles(setup).map((each) => `- ${each.name}`);
      throw new ToolRefusal(
        `A dashboard can show these Views of its Database:\n${asContent(names.join("\n"))}`,
      );
    });
    refuseFault({ tiles: given.tiles });
    return given;
  }
  if (drawn === "timeline") {
    if (!asked.timeline) return given;
    const { until, step = view.timeline.step } = asked.timeline;
    const id = until === undefined ? view.timeline.until : until === null ? null : idOf(until);
    given.timeline = { until: id, step };
    refuseFault({ timeline: given.timeline });
    if (id !== null && id !== view.timeline.until) refuseUnseen(propertyOf(id));
    return given;
  }
  if (drawn === "custom") {
    if (asked.block !== undefined) return { ...given, block: blockAt(asked.block) };
    if (layout && view.block === null) {
      throw new ToolRefusal(
        "A custom View needs in `block` the address of the Custom block that draws its rows. Make that first, with create.",
      );
    }
    return given;
  }
  if (drawn === "gallery") {
    const { gallery } = asked;
    return gallery ? { ...given, gallery: { ...view.gallery, ...withoutLeftOut(gallery) } } : given;
  }
  if (columns !== undefined) {
    given.by = idOf(columns);
    refuseFault({ by: given.by });
  } else if (layout && !columnsFrom(setup, view).by) {
    const [first] = columnProperties(setup);
    if (!first) {
      throw new ToolRefusal(
        "A board needs a Status or a Choice for its columns. change_database can `add` one, in the same call too.",
      );
    }
    given.by = first.id;
  }
  if (folded) {
    const { by } = columnsFrom(setup, { by: given.by ?? view.by });
    if (!by) throw new ToolRefusal("Say with `columnsFrom` where the columns come from.");
    const ids = folded.map((name) => {
      if (name === null) return noValueColumn;
      const option = optionNamed(by, name);
      if (!option) throw noSuchOption(by);
      return option.id;
    });
    given.folded = [...new Set(ids)];
  }
  return given;
}

const nothingToFold: Partial<Record<ViewLayout, string>> = {
  gallery: "A gallery has",
  calendar: "A calendar has",
  timeline: "A timeline has",
  feed: "A feed has",
  figures: "Figures have",
  chart: "A chart has",
  dashboard: "A dashboard has",
  custom: "A custom View has",
};

const withoutLeftOut = <Of extends object>(given: Of) =>
  Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as {
    [Name in keyof Of]?: Exclude<Of[Name], undefined>;
  };

/** The totals of a table, a list, of figures or of a chart. */
function totalsGiven(
  { totals }: AskedSettings,
  {
    columnOf,
    refuseFault,
  }: { columnOf: (name: string) => string; refuseFault: (to: ViewPatch) => void },
): ViewPatch {
  if (!totals) return {};
  const given = totals.map(({ property, total, label }) => ({
    property: columnOf(property),
    total,
    ...(label === undefined ? {} : { label }),
  }));
  refuseFault({ totals: given });
  return { totals: given };
}

/** What puts the rows of a table or a list in groups, or stands along a chart. */
function groupsGiven(
  { groups }: Pick<AskedSettings, "groups">,
  {
    setup,
    idOf,
    refuseFault,
  }: {
    setup: DatabaseSetup;
    idOf: (name: string) => string;
    refuseFault: (to: ViewPatch) => void;
  },
): Pick<ViewPatch, "groups"> {
  if (!groups) return groups === undefined ? {} : { groups };
  const { step } = groups;
  const property = idOf(groups.property);
  refuseFault({ groups: { property, ...(step ? { step } : {}) } });
  const { step: usual } = newGroups(setup.properties.find(({ id }) => id === property)!);
  const counts = step ?? usual;
  return { groups: { property, ...(counts ? { step: counts } : {}) } };
}

/** The groups of a table or a list, those that are folded, its sub-items and its totals. */
function rowsInLines(
  { groups, under, totals, folded }: AskedSettings,
  {
    databaseId,
    setup,
    layout,
    view,
    idOf,
    columnOf,
    refuseFault,
  }: {
    databaseId: string;
    setup: DatabaseSetup;
    layout: ViewLayout;
    view: Pick<View, "groups">;
    idOf: (name: string) => string;
    columnOf: (name: string) => string;
    refuseFault: (to: ViewPatch) => void;
  },
): ViewPatch {
  const given: ViewPatch = {
    ...groupsGiven({ groups }, { setup, idOf, refuseFault }),
    ...totalsGiven({ totals }, { columnOf, refuseFault }),
  };
  if (under !== undefined) {
    given.under = under === null ? null : idOf(under);
    refuseFault({ under: given.under });
    const property = setup.properties.find(({ id }) => id === given.under);
    if (property && property.linksTo !== databaseId) throw faulty({ is: "under", property });
  }
  if (folded) {
    const from = groupsFrom(setup, {
      groups: given.groups === undefined ? view.groups : given.groups,
    });
    if (!from.by && folded.length > 0) {
      throw new ToolRefusal(`A ${layout} folds only its \`groups\`, and this one has none.`);
    }
    given.folded = [...new Set(folded.map((name) => (from.by ? groupGiven(from, name) : "")))];
  }
  return given;
}

/** The group an agent names. */
function groupGiven(from: GroupedBy, name: string | null): string {
  if (name === null) return noValueColumn;
  const type = shownType(from.by);
  if (type === "status" || type === "choice") {
    const option = optionNamed(from.by, name);
    if (!option) throw noSuchOption(from.by);
    return option.id;
  }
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

/** What is wrong with a View, in the agent's words. */
function faulty(fault: ViewFault): ToolRefusal {
  const about = (sentence: string) =>
    new ToolRefusal(`${sentence}\n${asContent(fault.property!.name)}`);
  switch (fault.is) {
    case "gone":
      return new ToolRefusal("There is no such Property in this Database.");
    case "this-page":
      return new ToolRefusal("“this-page” is only for a View in a Page's text.");
    case "twice":
      return new ToolRefusal("`sorts` names each Property once.");
    case "broken":
      return about(
        fault.in === "sorts"
          ? "Rows can't be sorted by a Formula that doesn't work."
          : "A Formula that doesn't work can't be asked.",
      );
    case "test": {
      const type = typeName(shownType(fault.property));
      if (fault.tests.length === 0) {
        return about("A Button holds no value, so nothing can be asked of it.");
      }
      return new ToolRefusal(
        `A ${type} is asked one of: ${fault.tests.join(", ")}. find with \`where\`, can ask more.`,
      );
    }
    case "value":
      return noSuchOption(fault.property);
    case "pages":
      return about("Rows can't be sorted by a Pages Property, nor by a Formula that gives Pages.");
    case "files":
      return about("Rows can't be sorted by files.");
    case "button":
      return about("Rows can't be sorted by a Button, which holds no value.");
    case "columns":
      return about("A board's columns come from a Status or a Choice.");
    case "days":
      return about(
        "The days of a calendar or a timeline come from a Date, or a Formula that gives one.",
      );
    case "number":
      return new ToolRefusal("“less-than”, “more-than” and “exactly” need a `number`.");
    case "words":
      return new ToolRefusal("“contains” and “lacks” need `words`.");
    case "day":
      return new ToolRefusal("“on”, “before” and “after” need a `day`.");
    case "groups":
      return about(
        "Rows can't be grouped by this: `groups` takes a Status, a Choice, a Checkbox, a Date, a Pages Property with `single`, or a Formula that gives a Date or a tick.",
      );
    case "under":
      return about(
        "Rows can't stand under each other by this: `under` takes a Pages Property with `linksTo` this same Database and with `single`.",
      );
    case "step":
      return new ToolRefusal("`step` is only for a Date.");
    case "total": {
      const can = totalsOfColumn(fault.property);
      return about(
        can.length === 0 ? "This has no totals." : `The totals of this are: ${can.join(", ")}.`,
      );
    }
    case "total-of-titles":
      return new ToolRefusal("“Title” has only the total “count”.");
    case "tiles":
      return new ToolRefusal("A dashboard shows each of its Views once.");
    case "total-twice":
      return new ToolRefusal("`totals` names each Property once.");
  }
}

/** `had` is what the View asks already. */
export function conditionGiven(
  setup: DatabaseSetup,
  { property: name, test, value, part, number, words, day: picked }: AskedCondition,
  {
    inPage = false,
    had,
    refuseUnseen,
  }: { inPage?: boolean; had: ViewCondition[]; refuseUnseen: RefuseUnseen },
): ViewCondition {
  const property = isTitleNamed(name, setup)
    ? askedTitle(setup)
    : propertyNamed(propertiesOf(setup), name);
  // A value that isn't there leaves none.
  const wanted = asksForNumber(test)
    ? number
    : asksForWords(test)
      ? words
      : asksForDay(test)
        ? picked
        : value === undefined
          ? part
          : optionNamed(property, value)?.id;
  const condition: ViewCondition = {
    property: property.id,
    test,
    ...(wanted === undefined ? {} : { value: wanted }),
  };
  const fault = viewFault(setup, { filters: had, sorts: [] }, { filters: [condition] }, inPage);
  if (fault && fault.is !== "value") throw faulty(fault);
  // `value` and `part` are both about the one value of a condition, so which it is has to be clear.
  if (!asksForValue(test) && (value !== undefined || part !== undefined)) {
    throw new ToolRefusal("`value` and `part` are for the tests “is” and “not”.");
  }
  if (!asksForNumber(test) && number !== undefined) {
    throw new ToolRefusal("`number` is for the tests “less-than”, “more-than” and “exactly”.");
  }
  if (!asksForWords(test) && words !== undefined) {
    throw new ToolRefusal("`words` is for the tests “contains” and “lacks”.");
  }
  if (!asksForDay(test) && picked !== undefined) {
    throw new ToolRefusal("`day` is for the tests “on”, “before” and “after”.");
  }
  if (asksForValue(test) && (value === undefined) === (part === undefined)) {
    throw new ToolRefusal(
      "“is” and “not” need the name of a `value`, or of a Status a whole `part`.",
    );
  }
  if (fault) throw part === undefined ? faulty(fault) : new ToolRefusal("Only a Status has parts.");
  if (!stays(had, condition)) refuseUnseen(property);
  return condition;
}
