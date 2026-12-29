// The Views in Claude's Change a Database: made, named, put in order, set up and
// deleted, by the names of the Views and of the Properties. What a View is set to is
// given whole, but for its columns' widths.

import { isDeepStrictEqual } from "node:util";
import {
  rowsIn,
  noValueColumn,
  titleColumn,
  type ConditionTest,
  type DatabaseSetup,
  type LoomToolInput,
  type Property,
  type View,
  type ViewCondition,
  type ViewPatch,
  type ViewSort,
} from "@loom/contract";
import {
  asksForValue,
  asLine,
  columnProperties,
  columnsFrom,
  isSortable,
  makesColumns,
  newView,
  optionNamed,
  propertiesOf,
  shownType,
  testsFor,
  testsInPage,
  typeNames,
  viewNamed,
  viewsOf,
} from "@loom/databases";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { addViewTo, changeViewOf, removeViewOf } from "../databases/databases.ts";
import { asContent } from "./content.ts";
import { noSuchOption, propertyNamed } from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";
import type { Told } from "./told.ts";

type AskedOfView = NonNullable<LoomToolInput<"change_database">["views"]>[number];
type AskedCondition = Omit<NonNullable<AskedOfView["filters"]>[number], "test"> & {
  test: ConditionTest;
};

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
  const refuseUnseen = refusingUnseen({ databases, sight }, databaseId);
  const before = asked.before == null ? asked.before : idOf(asked.before);
  const name = asked.name === undefined ? undefined : asLine(asked.name);
  const taken = name === undefined ? undefined : viewNamed(name, setup());
  const refuseTaken = (own?: string) => {
    if (taken && taken.id !== own) {
      throw new ToolRefusal("This Database has a View of that name already.");
    }
  };

  if (asked.view === undefined) {
    if (!name) throw new ToolRefusal("A new View needs a `name`.");
    if (asked.delete) throw new ToolRefusal("Say which `view` to delete.");
    refuseTaken();
    const settings = settingsGiven(
      asked,
      setup(),
      newView({ name, shown: [] }, 0, ""),
      refuseUnseen,
    );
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
  const settings = settingsGiven(asked, setup(), view, refuseUnseen);
  told.run(() => changeViewOf(pages, databaseId, id, { ...settings, name, before }));
  // Moving one may count the others anew.
  if (before !== undefined) for (const each of setup().views) told.changed.add(each.id);
}

/** What the View goes by already may stay. */
const stays = (had: readonly object[], asked: object) =>
  had.some((each) => isDeepStrictEqual(each, asked));

type RefuseUnseen = (property: Property) => void;

/** Refuses to go by what a Formula of this Database gives where some of that isn't told. */
export const refusingUnseen =
  ({ databases, sight }: Pick<SessionTools, "databases" | "sight">, databaseId: string) =>
  ({ id, type, name }: Property): void => {
    if (type !== "formula") return;
    const worked = databases.workedOut(databaseId, {
      sees: sight.seeing(),
      held: databases.valuesOfRows(databaseId),
    })!;
    const isHidden =
      worked.namesUnseen(id).problem ||
      rowsIn(sight.pages(), { id: databaseId }).some((row) => worked.failureOf(row.id, id)?.hidden);
    if (!isHidden) return;
    throw new ToolRefusal(
      `This Formula reads Pages this chat doesn't see, so it can't sort or filter by it.\n${asContent(name)}`,
    );
  };

/** What an agent may ask of a View in a text, and more than of one with its Database. */
type AskedSettings = Omit<AskedOfView, "view" | "name" | "before" | "delete" | "filters"> & {
  filters?: readonly AskedCondition[] | undefined;
};

/** What this comes to, by ids. `view` is what it is set to until then. */
export function settingsGiven(
  { match, filters, sorts, shown, widths, layout, columnsFrom: columns, folded }: AskedSettings,
  setup: DatabaseSetup,
  view: Pick<View, "filters" | "sorts" | "widths" | "layout" | "by">,
  refuseUnseen: RefuseUnseen,
): ViewPatch {
  const properties = propertiesOf(setup);
  const idOf = (name: string) => propertyNamed(properties, name).id;
  const given: ViewPatch = {};
  if (match) given.match = match;
  const propertyOf = (id: string) => properties.find((each) => each.id === id)!;
  if (filters) {
    const about = { refuseUnseen, had: view.filters };
    given.filters = filters.map((each) => conditionGiven(properties, each, about));
  }
  if (shown) given.shown = [...new Set(shown.map(idOf))];
  if (sorts) {
    given.sorts = sorts.map(({ property: name, down = false }): ViewSort => {
      const property = propertyNamed(properties, name);
      if (!isSortable(property)) {
        throw new ToolRefusal(
          shownType(property) === "pages"
            ? "Rows can't be sorted by a Pages Property."
            : "Rows can't be sorted by a Formula that doesn't work.",
        );
      }
      return { property: property.id, down };
    });
    if (new Set(given.sorts.map(({ property }) => property)).size < sorts.length) {
      throw new ToolRefusal("`sorts` names each Property once.");
    }
    for (const each of given.sorts) {
      if (!stays(view.sorts, each)) refuseUnseen(propertyOf(each.property));
    }
  }
  if (widths) {
    const all: Record<string, number> = { ...view.widths };
    for (const [name, width] of Object.entries(widths)) {
      const column = asLine(name).toLowerCase() === "title" ? titleColumn : idOf(name);
      if (width === null) delete all[column];
      else all[column] = width;
    }
    given.widths = all;
  }
  if (layout) given.layout = layout;
  if ((layout ?? view.layout) !== "board") {
    if (columns === undefined && folded === undefined) return given;
    throw new ToolRefusal("`columnsFrom` and `folded` are for a View whose `layout` is “board”.");
  }
  if (columns !== undefined) {
    const property = propertyNamed(properties, columns);
    if (!makesColumns(property)) {
      throw new ToolRefusal("A board's columns come from a Status or a Choice.");
    }
    given.by = property.id;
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

/** `had` is what the View asks already. */
export function conditionGiven(
  properties: readonly Property[],
  asked: AskedCondition,
  {
    inPage = false,
    had,
    refuseUnseen,
  }: { inPage?: boolean; had: readonly ViewCondition[]; refuseUnseen: RefuseUnseen },
): ViewCondition {
  const condition = conditionOf(properties, asked, inPage);
  if (!stays(had, condition)) refuseUnseen(properties.find(({ id }) => id === condition.property)!);
  return condition;
}

function conditionOf(
  properties: readonly Property[],
  { property: name, test, value, part }: AskedCondition,
  inPage: boolean,
): ViewCondition {
  const property = propertyNamed(properties, name);
  const { id } = property;
  const type = shownType(property);
  if (type === "formula") throw new ToolRefusal("A Formula that doesn't work can't be asked.");
  const tests = inPage ? testsInPage(type) : testsFor[type];
  if (!tests.includes(test)) {
    throw new ToolRefusal(
      `A ${typeNames[type]} is asked one of: ${tests.join(", ")}. find with \`where\`, can ask more.`,
    );
  }
  if (!asksForValue(test)) {
    if (value !== undefined || part !== undefined) {
      throw new ToolRefusal("`value` and `part` are for the tests “is” and “not”.");
    }
    return { property: id, test };
  }
  if ((value === undefined) === (part === undefined)) {
    throw new ToolRefusal(
      "“is” and “not” need the name of a `value`, or of a Status a whole `part`.",
    );
  }
  if (part !== undefined) {
    if (type !== "status") throw new ToolRefusal("Only a Status has parts.");
    return { property: id, test, value: part };
  }
  const option = optionNamed(property, value!);
  if (!option) throw noSuchOption(property);
  return { property: id, test, value: option.id };
}
