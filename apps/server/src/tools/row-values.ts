// What the rows of a Database hold, as an agent gives it and reads it: by the
// names of the Properties, in words it can use again. Loom keeps ids.

import { randomUUID } from "node:crypto";
import {
  attachmentIdFrom,
  attachmentNameFrom,
  attachmentUrl,
  counted,
  databaseOf,
  deletedName,
  everyTemplateOf,
  heldFile,
  isTemplate,
  mostDaysOn,
  pageIdFrom,
  pageTitle,
  statusParts,
  templatesOf,
  type ButtonSet,
  type Day,
  type DatabaseSetup,
  type GivenProperty,
  type LoomToolInput,
  type Page,
  type Property,
  type Repeat,
  type RowValues,
  type StoredValue,
  type Rule,
  type TodayWhen,
  type ToolPage,
  type ToolPageChange,
  type PropertyType,
} from "@loom/contract";
import {
  waitsOf,
  askedTitle,
  asLine,
  dueDateOf,
  filesHeld,
  fits,
  fittingValue,
  formulasAmong,
  plansDays,
  hasOptions,
  hasWords,
  isTitleNamed,
  linksToSprints,
  type KnowsSprints,
  heldValue,
  holdsValues,
  isSettable,
  isStamp,
  listIn,
  nameTrouble,
  newProperty,
  tidyPrefix,
  newSetup,
  oneCalled,
  optionNamed,
  optionsOf,
  optionTrouble,
  partName,
  propertiesOf,
  quickEntryOf,
  remindersInWords,
  tidyReminders,
  rulesInWords,
  takesColours,
  tidyRules,
  tidyTodayWhen,
  todayWhenInWords,
  isFollowable,
  isMirror,
  otherSidesOf,
  readValue,
  repeatDateOf,
  eachIn,
  eachOf,
  repeatInWords,
  repeatNames,
  repeatOf,
  setInWords,
  setsInWords,
  setsOf,
  startOf,
  testsOf,
  titleNameOf,
  typeName,
  valueInWords,
  shownType,
  withGives,
  withTitle,
  type Condition,
  type NewProperty,
  type WorkedOut,
  settingFields,
  showsSetting,
  type SettingField,
} from "@loom/databases";
import { ToolRefusal } from "../agents/agent-tool.ts";
import type { Databases } from "../databases/databases.ts";
import { asContent, linkToPage, oneLine } from "./content.ts";
import { formulaGiven, formulaTold, type FormulaHome } from "./formula-lines.ts";
import type { KnownValues } from "./known-pages.ts";
import type { SessionTools } from "./session-tools.ts";
import { goesByUnseen, type Sight } from "./sight.ts";

/** A value for one Property of a row. */
export interface Given {
  property: Property;
  value: StoredValue | null;
}

type GivenValue = NonNullable<LoomToolInput<"edit">["edits"][number]["values"]>[string];

/** What else there is to know to read a value. */
export interface ReadingValues {
  today: Day;
  sight: Sight;
  /** What the row holds now: a link that is there may stay, though the Session doesn't see its Page. */
  held?: RowValues | undefined;
  /** A Template may be without a status, for which a row then gets the first. */
  ofTemplate?: boolean | undefined;
}

/** The Property of this name. A name that isn't there is answered with those that are. */
export function propertyNamed(properties: readonly Property[], name: string): Property {
  const found = oneCalled(properties, name);
  if (found) return found;
  if (properties.length === 0) throw new ToolRefusal("This Database has no Properties yet.");
  const names = properties.map((each) => `- ${each.name} (${typeName(each.type)})`);
  throw new ToolRefusal(
    `This Database has no such Property. It has these:\n${asContent(names.join("\n"))}`,
  );
}

function valueGiven(
  property: Property,
  given: GivenValue,
  { today, sight, held = {} }: ReadingValues,
): StoredValue | null {
  const { name, id } = property;
  const type = shownType(property);
  if (given === null) return null;
  if (type === "pages") {
    const has = listIn(held[id]);
    const ids = [given].flat().map((address) => {
      const linked = pageIdFrom(String(address));
      return linked !== null && has.includes(linked) ? linked : sight.page(String(address)).id;
    });
    const links = fittingValue(property, ids, held[id] ?? null);
    if (links !== undefined) return links;
    throw new ToolRefusal(`This Property links to one Page at most:\n${asContent(name)}`);
  }
  if (type === "files") {
    const files = [given].flat().map((address) => {
      const file = attachmentIdFrom(String(address));
      if (file === null) throw noFileThere(property);
      return heldFile({ id: file, name: attachmentNameFrom(String(address)) ?? "File" });
    });
    return fittingValue(property, files) ?? null;
  }
  if (hasOptions(type)) {
    const names = type === "tags" && Array.isArray(given) ? given : [String(given)];
    const read = names.map((each) => readValue(property, each, today));
    if (read.some((each) => "trouble" in each)) throw noSuchOption(property);
    const ids = read.flatMap((each) => ("value" in each && each.value) || []);
    return fittingValue(property, type === "tags" ? ids.map(String) : (ids[0] ?? null)) ?? null;
  }
  const fitting = fittingValue(property, given);
  if (fitting !== undefined) return fitting;
  const read = readValue(property, String(given), today);
  if ("value" in read) return read.value;
  throw new ToolRefusal(
    `A value doesn't fit its Property, which is a ${typeName(type)}: ${read.trouble}\n${asContent(name)}`,
  );
}

const noFileThere = ({ name }: Property): ToolRefusal =>
  new ToolRefusal(
    `This Property holds files, which only a row is given, by create or edit. Here it can only be empty: null.\n${asContent(name)}`,
  );

/** Answers a value that isn't there with those that are. */
export const noSuchOption = (property: Property): ToolRefusal =>
  new ToolRefusal(
    optionsOf(property).length === 0
      ? `This Property has no values yet. Add some with change_database.\n${asContent(property.name)}`
      : `This Property has no such value. It has these; change_database adds others.\n${asContent(
          `${property.name}: ${optionsInWords(property)}`,
        )}`,
  );

/** Values as an agent gives them, for a row of this Database. */
export function valuesGiven(
  setup: DatabaseSetup,
  values: Readonly<Record<string, GivenValue>>,
  reading: ReadingValues,
): Given[] {
  const properties = propertiesOf(setup);
  return Object.entries(values).map(([name, given]) => {
    const property = propertyNamed(properties, name);
    if (property.type === "button") {
      throw new ToolRefusal(
        `This is a Button, which only the person presses. Give the row the values it sets.\n${asContent(property.name)}`,
      );
    }
    if (property.type === "formula") {
      throw new ToolRefusal(
        `Loom works this value out itself. change_database changes the Formula.\n${asContent(property.name)}`,
      );
    }
    if (property.type === "id") {
      throw new ToolRefusal(
        `This is an ID: Loom gives each row its number itself, and it stays.\n${asContent(property.name)}`,
      );
    }
    if (isStamp(property)) {
      throw new ToolRefusal(
        `Loom notes this by itself, so nothing can be given for it.\n${asContent(property.name)}`,
      );
    }
    if (isMirror(property)) {
      throw new ToolRefusal(
        `This shows which rows link here, and is kept in those: change the link there.\n${asContent(property.name)}`,
      );
    }
    const value = valueGiven(property, given, reading);
    if (value === null && property.type === "status" && !reading.ofTemplate) {
      throw new ToolRefusal("A Task always has a status: give it another one, or leave it out.");
    }
    return { property, value };
  });
}

type Where = NonNullable<LoomToolInput<"find">["where"]>;

/** Whether a row holds what all or any of these conditions ask for, its Formulas' values included. */
export function rowsWhere(
  worked: WorkedOut<DatabaseSetup>,
  { where, match }: { where: Where; match: "all" | "any" },
  reading: ReadingValues,
): (row: Page) => boolean {
  const { setup, valuesOf } = worked;
  const conditions = where.map(({ property: name, is, not, from, to, words }) => {
    const property = isTitleNamed(name, setup)
      ? askedTitle(setup)
      : propertyNamed(propertiesOf(setup), name);
    if ([is, not, from, to, words].every((each) => each === undefined)) {
      throw new ToolRefusal(
        "Say what the values have to be, with `is`, `not`, `from`, `to` or `words`.",
      );
    }
    const type = shownType(property);
    if (type === "button") {
      throw new ToolRefusal(
        `A Button holds no value, so nothing can be asked of it.\n${asContent(property.name)}`,
      );
    }
    if (type === "formula") {
      throw new ToolRefusal(
        `This Formula doesn't work now, so nothing can be asked of it.\n${asContent(property.name)}`,
      );
    }
    if ((from !== undefined || to !== undefined) && !["number", "date", "id"].includes(type)) {
      throw new ToolRefusal("`from` and `to` are for a Number, a Date or an ID.");
    }
    if (words !== undefined && !testsOf(property, false).includes("contains")) {
      throw new ToolRefusal(
        `\`words\` is for a Text, a Web address, files or the title, and this is a ${typeName(type)}. Ask for its value with \`is\`.\n${asContent(property.name)}`,
      );
    }
    // What a Formula gives is read as a value of that type is.
    const asked = { ...property, type };
    const read = (given: GivenValue | undefined) => {
      if (type === "files" && given !== undefined && given !== null) throw noFileThere(property);
      return given === undefined ? undefined : valueGiven(asked, given, reading);
    };
    const bound = (given: GivenValue | undefined) => {
      const value = read(given);
      if (value !== null) return value;
      // It would leave no row out, and so answer with rows nobody asked for.
      throw new ToolRefusal(
        "`from` and `to` need a Number or a day. Leave one out, or ask for the empty ones with `is` and null.",
      );
    };
    const condition: Condition = {
      is: read(is),
      not: read(not),
      from: bound(from),
      to: bound(to),
    };
    return { property, condition, words };
  });
  return (row) => {
    const values = withTitle(valuesOf(row.id), row.title);
    const isSo = ({ property, condition, words }: (typeof conditions)[number]) => {
      if (goesByUnseen(worked, property.id, [row])) {
        throw new ToolRefusal(
          "One of these Formulas reads Pages this chat doesn't see, so rows can't be picked by it.",
        );
      }
      const held = values[property.id] ?? null;
      return fits(held, condition) && (words === undefined || hasWords(property, held, words));
    };
    return match === "any" ? conditions.some(isSo) : conditions.every(isSo);
  };
}

/** The Property of this name, to be the due date; of a setup with what each Formula gives. */
export function dueDateNamed(properties: readonly Property[], name: string): Property {
  const property = propertyNamed(properties, name);
  if (plansDays(property)) return property;
  throw new ToolRefusal(
    `Only a Date, or a Formula that gives one, can be the due date, and this Property is a ${typeName(property.type)}:\n${asContent(property.name)}`,
  );
}

/** A new Database with these Properties, as an agent names them. */
export function setupGiven(
  { properties, dueDate }: { properties: readonly GivenProperty[]; dueDate?: string | undefined },
  { sight, databases, today }: Pick<SessionTools, "sight" | "databases" | "today">,
): DatabaseSetup {
  const made: Property[] = [];
  const others = databases.everyOne(sight.seeing());
  const own = randomUUID();
  for (const [index, given] of properties.entries()) {
    const home = { database: own, all: [...others, { id: own, name: "", properties: made }] };
    const reading = { sight, today: today() };
    const property = propertyGiven(given, `Property ${index + 1}`, home, reading);
    made.push(newProperty(property, index, randomUUID));
  }
  // With the ids they have, which their Formulas name.
  const setup = newSetup(made, randomUUID, { dueDate });
  // Refuses the name of what can't be one.
  if (dueDate !== undefined) {
    const all = [...others, { id: own, name: "", properties: setup.properties }];
    dueDateNamed(withGives(setup, formulasAmong(all)).properties, dueDate);
  }
  return setup;
}

/** A new Property as an agent asks for it, beside those that are there. */
export function propertyGiven(
  {
    name: words,
    type,
    choices,
    statuses,
    linksTo,
    single,
    sprintsBy,
    otherSideOf,
    look,
    decimals,
    bar,
    prefix,
    formula,
    sets,
    remind,
    setToToday,
    rules,
    filledByClaude,
    hidden,
  }: GivenProperty,
  which: string,
  home: FormulaHome,
  reading: ReadingValues,
): NewProperty {
  const { properties } = home.all.find(({ id }) => id === home.database)!;
  const beside = properties.filter(({ deleted }) => !deleted);
  const name = asLine(words);
  if (name === "") throw new ToolRefusal(`${which} needs a name.`);
  if (
    nameTrouble(name, {
      properties: beside,
      titleName: home.all.find(({ id }) => id === home.database)!.titleName,
    }) !== null
  ) {
    throw new ToolRefusal(
      `${which} can't be called that. No two share a name, none is called as the rows' titles are, and a name can't hold [ ] or ".`,
    );
  }
  if (type === "status" && beside.some((each) => each.type === "status")) {
    throw new ToolRefusal(`${which} can't be a Status: a Database has one at most.`);
  }
  if (type === "formula" && formula === undefined) {
    throw new ToolRefusal(`${which}: a Formula needs its line, in \`formula\`.`);
  }
  if (type === "button" && !sets?.length) {
    throw new ToolRefusal(`${which}: a Button needs what it sets, in \`sets\`.`);
  }
  const worked =
    formula === undefined || type !== "formula" ? null : formulaGiven(formula, which, home);
  const odd =
    notForIt(
      { type },
      {
        linksTo,
        single,
        formula,
        look,
        decimals,
        bar,
        prefix,
        sets,
        remind,
        rules,
        fill: filledByClaude,
        todayWhen: setToToday,
      },
      worked?.gives ?? type,
    ) ||
    (choices && type !== "choice" && type !== "tags" && "`choices` is for a Choice or Tags") ||
    (statuses && type !== "status" && "`statuses` is for a Status") ||
    (sprintsBy !== undefined &&
      (type !== "pages" || linksTo === undefined || otherSideOf !== undefined) &&
      "`sprintsBy` is for Pages, with the Database of the sprints as `linksTo`") ||
    (otherSideOf !== undefined &&
      (type !== "pages" || linksTo === undefined || single) &&
      "`otherSideOf` is for Pages, with the Database it is in as `linksTo` and without `single`");
  if (odd) throw new ToolRefusal(`${which}: ${odd}.`);
  const todayWhen = setToToday && todayWhenGiven(setToToday, beside);
  const options = optionsGiven({ type, choices, statuses }, which);
  const from = linksTo === undefined ? undefined : databaseSeen(linksTo, reading.sight).id;
  return {
    name,
    type,
    ...options,
    ...(rules?.length
      ? { rules: rulesGiven(rules, { type, name, ...options }, beside, reading) }
      : {}),
    ...(from === undefined ? {} : { linksTo: from }),
    ...(from === undefined || otherSideOf === undefined
      ? {}
      : { mirrors: linkNamed(otherSideOf, from, which, home) }),
    ...(single ? { single } : {}),
    ...(from === undefined || sprintsBy === undefined
      ? {}
      : { sprints: sprintDateNamed(sprintsBy, from, home.all) }),
    ...(look === undefined ? {} : { look }),
    ...(decimals === undefined ? {} : { decimals }),
    ...(bar === undefined ? {} : { bar }),
    ...(prefix && tidyPrefix(prefix) ? { prefix: tidyPrefix(prefix)! } : {}),
    ...(worked ? { formula: worked.formula } : {}),
    ...(sets ? { sets: setsGiven(sets, beside, reading) } : {}),
    ...(remind?.length ? { remind: tidyReminders(remind) } : {}),
    ...(todayWhen ? { todayWhen } : {}),
    ...(filledByClaude === undefined ? {} : { fill: { ask: filledByClaude } }),
    ...(hidden ? { hidden } : {}),
  };
}

/** The Date of this name in the Database that a Property links to, whose rows are to be sprints by it. */
export function sprintDateNamed(
  name: string,
  linksTo: string | undefined,
  all: FormulaHome["all"],
): string {
  const there = all.find(({ id }) => id === linksTo);
  if (!there) {
    throw new ToolRefusal("`sprintsBy` needs `linksTo`: the Database whose rows are the sprints.");
  }
  const date = propertyNamed(propertiesOf(there), name);
  if (date.type === "date") return date.id;
  throw new ToolRefusal(
    `Only a Date there can say when its sprints are, and this Property is a ${typeName(date.type)}:\n${asContent(date.name)}`,
  );
}

const links = "`linksTo` and `single` are for Pages";
const looks = "`look`, `decimals` and `bar` are for a Number, or a Formula that gives one";
/** Which Properties a setting is for, by what an agent calls it. */
const whatFor: Record<SettingField, string> = {
  linksTo: links,
  single: links,
  sprints: "`sprintsBy` is for Pages",
  look: looks,
  decimals: looks,
  bar: looks,
  prefix: "`prefix` is for an ID",
  formula: "`formula` is for a Formula",
  sets: "`sets` is for a Button",
  remind: "`remind` is for a Date, or a Formula that gives one",
  todayWhen: "`setToToday` is for a Date",
  rules: "`rules` are for a Status, a Choice or a Checkbox",
  fill: "`filledByClaude` is for a Text, a Number, a Date, a web address, a Choice or Tags",
  hidden: "`hidden` is for any Property",
};

/** What is asked of a Property that one like it can't be set to; null when all of it fits. `shown` is what its values are. */
export function notForIt(
  property: Pick<Property, "type" | "mirrors">,
  asked: { [Field in SettingField]?: unknown },
  shown: PropertyType,
): string | null {
  const odd = settingFields.find(
    (field) => asked[field] !== undefined && !showsSetting(property, field, shown),
  );
  return odd === undefined ? null : whatFor[odd];
}

/** The Property of this name in the Database `from`, for a new one that is to show its other side. */
function linkNamed(name: string, from: string, which: string, home: FormulaHome): string {
  const link = propertyNamed(propertiesOf(home.all.find(({ id }) => id === from)!), name);
  if (link.type !== "pages" || link.linksTo !== home.database || isMirror(link)) {
    throw new ToolRefusal(
      `${which}: only a Property for Pages that links to this Database alone has another side here. Give that one \`linksTo\` first.\n${asContent(link.name)}`,
    );
  }
  const [other] = otherSidesOf(home.all, link.id);
  if (!other) return link.id;
  throw new ToolRefusal(
    `${which}: another Property shows the other side of it already.\n${asContent(other.property.name)}`,
  );
}

/** When Loom is to put today in a Date, by the names of these Properties; null for never. */
export function todayWhenGiven(
  { newRows, whenChanged }: NonNullable<GivenProperty["setToToday"]>,
  properties: readonly Property[],
  own?: string,
): TodayWhen | null {
  const changed = whenChanged.map((name) => {
    const property = propertyNamed(properties, name);
    if (!isFollowable(property, { id: own ?? "" })) {
      throw new ToolRefusal(
        `A Date can't go by itself, a Formula, a Button, the other side of a link, or when the row was made or changed.\n${asContent(property.name)}`,
      );
    }
    return property.id;
  });
  return tidyTodayWhen({ made: newRows, changed });
}

/** What follows from the values of a Property, by the names of these others. */
export function rulesGiven(
  asked: NonNullable<GivenProperty["rules"]>,
  property: Pick<Property, "type" | "name" | "options">,
  beside: readonly Property[],
  reading: ReadingValues,
): Rule[] {
  const rules = asked.map(({ becomes, sets }): Rule => {
    const isTick = property.type === "checkbox";
    const value = isTick ? becomes : optionNamed(property, String(becomes))?.id;
    if (value === undefined || isTick !== (typeof value === "boolean")) {
      throw new ToolRefusal(
        isTick
          ? "`becomes` is true or false for a Checkbox."
          : `There is no such value.\n${asContent(String(becomes))}`,
      );
    }
    return { becomes: value, sets: setsGiven(sets, beside, reading) };
  });
  if (tidyRules(rules).length < rules.length) {
    throw new ToolRefusal("`rules` has one for each value at most.");
  }
  return rules;
}

/** "today" or "today + 7" as a Button sets it; null for any other words. */
function pressDayIn(words: string): { today: true; plus?: number } | null {
  const [found, sign, days] =
    /^\s*today\s*(?:([+-])\s*(\d{1,5})\s*(?:days?)?\s*)?$/i.exec(words) ?? [];
  if (found === undefined) return null;
  const plus = Number(`${sign ?? ""}${days ?? 0}`);
  if (Math.abs(plus) > mostDaysOn) {
    throw new ToolRefusal(`That is ${mostDaysOn} days from today at most.`);
  }
  return { today: true, ...(plus === 0 ? {} : { plus }) };
}

/** What a Button is to set, by the names of these Properties. */
export function setsGiven(
  asked: NonNullable<GivenProperty["sets"]>,
  properties: readonly Property[],
  reading: ReadingValues,
): ButtonSet[] {
  const sets = asked.map(({ property: name, to }): ButtonSet => {
    const property = propertyNamed(properties, name);
    if (!isSettable(property)) {
      throw new ToolRefusal(
        `Nothing sets a Formula, a Button, the other side of a link, or when the row was made or changed.\n${asContent(property.name)}`,
      );
    }
    if (to === null && property.type === "status") {
      throw new ToolRefusal("A Task always has a status, so nothing can empty it.");
    }
    if (typeof to === "object" && to !== null && "add" in to) {
      if (property.type === "number") return { property: property.id, to };
      throw new ToolRefusal(
        `Only to a Number can something be added.\n${asContent(property.name)}`,
      );
    }
    if (property.type === "date" && typeof to === "string") {
      const day = pressDayIn(to);
      if (day) return { property: property.id, to: day };
    }
    if (property.type === "files" && to !== null) throw noFileThere(property);
    return { property: property.id, to: valueGiven(property, to, reading) };
  });
  if (new Set(sets.map(({ property }) => property)).size < sets.length) {
    throw new ToolRefusal("`sets` names each Property once.");
  }
  return sets;
}

const named = (all: readonly Property[]) => all.map(({ name }) => name).join(" and ");

/** What Loom set in a row by itself, for the agent: "Loom put today in Updated". "" for nothing. */
export function followsTold(
  { properties }: Pick<DatabaseSetup, "properties">,
  values: Readonly<Record<string, StoredValue | null>>,
  today: Day,
): string {
  const of = (which: (value: StoredValue | null, property: Property) => boolean) =>
    properties.filter((each) => each.id in values && which(values[each.id]!, each));
  const isToday = (value: StoredValue | null, { type }: Property) =>
    type === "date" && value === today;
  const filled = of(isToday);
  const emptied = of((value) => value === null);
  const others = of((value, property) => value !== null && !isToday(value, property)).map(
    (property) =>
      `${property.name} to ${valueInWords(property, values[property.id]!) || "other Pages"}`,
  );
  return [
    ...(filled.length > 0 ? [`Loom put today in ${named(filled)}`] : []),
    ...(others.length > 0 ? [`Loom set ${others.join(" and ")}`] : []),
    ...(emptied.length > 0 ? [`Loom emptied ${named(emptied)}`] : []),
  ].join(". ");
}

/** The Database at an address, for links to its rows. */
export function databaseSeen(address: string, sight: Sight): Page {
  const page = sight.page(address);
  if (!page.database) throw new ToolRefusal("`linksTo` is the address of a Database.");
  return page;
}

/** The values a new Property starts with. */
function optionsGiven(
  { type, choices = [], statuses = {} }: Pick<GivenProperty, "type" | "choices" | "statuses">,
  which: string,
): Pick<Property, "options"> {
  if (!hasOptions(type)) return {};
  const asked =
    type === "status"
      ? statusParts.flatMap((part) =>
          (statuses[part]?.length ? statuses[part] : [partName(part)]).map((name) => ({
            name,
            part,
          })),
        )
      : choices.map((each) => (typeof each === "string" ? { name: each } : each));
  const property = { ...startOf("choice", randomUUID), type };
  const options = property.options!;
  for (const [position, { name: words, ...more }] of asked.entries()) {
    const name = asLine(words);
    if (name === "") throw new ToolRefusal(`${which}: each value needs a name.`);
    if (optionTrouble(name, property) !== null) {
      throw new ToolRefusal(`${which}: two of its values have the same name.`);
    }
    options.push({ id: randomUUID(), position, name, ...more, deleted: false });
  }
  return { options };
}

// -- for the agent to read

/** The longest text that a list of rows says whole; the row has all of it. */
const longestInList = 200;

/** How many values of a Property are named; the others are counted. */
const optionsNamed = 200;

/** "To read, Reading, Read", a Status's by what they count as, and the colours that some have. */
function optionsInWords(property: Property): string {
  const options = optionsOf(property);
  const shown = options.slice(0, optionsNamed);
  const names = (some: typeof options) => some.map(({ name }) => name).join(", ");
  const words =
    property.type === "status"
      ? statusParts
          .map((part) => `${part}: ${names(shown.filter((each) => each.part === part))}`)
          .join("; ")
      : names(shown);
  const more = options.length - shown.length;
  const coloured = takesColours(property)
    ? shown.flatMap(({ name, colour }) => (colour ? [`${name} is ${colour}`] : []))
    : [];
  return [
    more > 0 ? `${words}, and ${more} more` : words,
    ...(coloured.length > 0 ? [`colors: ${coloured.join(", ")}`] : []),
  ].join("; ");
}

type ToldProperties = Pick<WorkedOut<DatabaseSetup>, "setup" | "formulas" | "namesUnseen">;

/** A Database's Properties: each with its type, and what its values can be. */
export function propertiesForAgent(worked: ToldProperties, seen: readonly Page[]): string {
  const each = propertiesOf(worked.setup).map((property) =>
    propertyForAgent(worked, property, seen),
  );
  const { titleName } = worked.setup;
  const titles = titleName === undefined ? "" : `\nThe rows' titles are called ${titleName}`;
  return `Properties: ${each.join(", ") || "none yet"}${titles}${quickForAgent(worked.setup)}`;
}

/** "Due (Date; the due date)". Without `line` a Formula says only what it gives. */
export function propertyForAgent(
  worked: ToldProperties,
  property: Property,
  seen: readonly Page[],
  { line = true }: { line?: boolean } = {},
): string {
  const { id, name, type, linksTo, single, look, decimals, bar } = property;
  const about: string[] = [typeName(type)];
  if (type === "formula") {
    const { line: words, problem } = formulaTold(worked, id);
    if (line) about[0] = `${typeName(type)}: ${words}`;
    about.push(
      problem ? `doesn't work now: ${problem}` : `gives a ${typeName(shownType(property))}`,
    );
  }
  if (type === "id") {
    about.push(`Loom gives each row the next number, such as ${valueInWords(property, 12)}`);
  }
  if (type === "button") about.push(setsForAgent(worked.setup, property, seen));
  if (hasOptions(type)) about.push(optionsInWords(property) || "no values yet");
  if (linksTo !== undefined) {
    const home = seen.find((page) => page.id === linksTo);
    const from = home ? linkToPage(home) : "a Database this chat doesn't see";
    about.push(
      isMirror(property)
        ? `the other side of a link: the rows of ${from} that link here, where it is changed`
        : `only from ${from}`,
    );
  }
  if (single) about.push("one at most");
  if (linksToSprints(property)) about.push(sprintsForAgent(property, seen));
  const waits = linksTo === undefined ? null : waitsOf(worked.setup, linksTo);
  if (waits?.by.id === id) about.push(waitsForAgent(waits));
  if (id === dueDateOf(worked.setup)?.id) about.push("the due date");
  if (property.remind?.length) about.push(`reminds ${remindersInWords(property.remind)}`);
  const today = todayWhenInWords(property, worked.setup.properties);
  if (today) about.push(`Loom sets it to today ${today}`);
  if (property.fill) {
    const { ask } = property.fill;
    about.push(`Claude fills it in by itself${ask ? `: ${JSON.stringify(ask)}` : ""}`);
  }
  const rules = rulesInWords(property, worked.setup.properties, { titleOf: titleFor(seen) });
  if (rules) about.push(rules);
  if (look) about.push(look === "percent" ? "in percent, so 0.15 is 15%" : `in ${look}s`);
  if (decimals !== undefined) about.push(`shown with ${counted(decimals, "decimal")}`);
  if (bar !== undefined) about.push(`with a bar that is full at ${bar}`);
  if (property.hidden) about.push("hidden on a row's page");
  return `${name} (${about.join("; ")})`;
}

/** That a row waits for those it links to, and whether it moves along with them. */
function waitsForAgent({ moves }: NonNullable<ReturnType<typeof waitsOf>>): string {
  const says = "a row waits for those it links to here";
  if (!moves) return says;
  const { from, until } = moves;
  const by = until ? `begins on ${from.name} and ends on ${until.name}` : `goes by ${from.name}`;
  return `${says}: when one of them comes to end later, Loom moves the row on to begin after it. It ${by}`;
}

/** That what it links to are sprints, and which one is the current one and the next. */
function sprintsForAgent(
  { sprintsNow = {} }: Property & KnowsSprints,
  seen: readonly Page[],
): string {
  const titleOf = titleFor(seen);
  const said = (["last", "current", "next"] as const).flatMap((which) => {
    const id = sprintsNow[which];
    return id === undefined ? [] : `the ${which} one is ${titleOf(id)}`;
  });
  return ["these are sprints", ...said].join(", ");
}

/** What Quick note asks for, where that was picked. */
function quickForAgent(setup: DatabaseSetup): string {
  if (!setup.quickEntry) return "";
  const names = quickEntryOf(setup).map(({ name }) => name);
  return `\nQuick note asks for ${["the title", ...names].join(", ")}`;
}

const titleFor = (seen: readonly Page[]) => (id: string) => {
  const page = seen.find((each) => each.id === id);
  return page ? linkToPage(page) : "a Page this chat doesn't see";
};

/** "sets Status to Done and Watered to the day it is pressed", with what of it is skipped. */
function setsForAgent(setup: DatabaseSetup, button: Property, seen: readonly Page[]): string {
  const titleOf = titleFor(seen);
  const sets = setsOf(setup, button).flatMap(({ set, property, skipped }) =>
    property ? `${setInWords(property, set.to, { titleOf })}${skipped ? ` [${skipped}]` : ""}` : [],
  );
  return sets.length > 0 ? `sets ${setsInWords(sets)} when the person presses it` : "sets nothing";
}

/** A Database's Templates, and which of them every new row starts from; "" for one without. */
export function templatesForAgent(
  tools: Seeing,
  setup: DatabaseSetup,
  { id }: Page,
  which: (templateId: string) => boolean = () => true,
): string {
  const seen = tools.sight.pages();
  const every = everyTemplateOf(seen, id, setup);
  const each = templatesOf(seen, { databaseId: id })
    .filter((page) => which(page.id))
    .map((page) => {
      const repeat = repeatOf(setup, page.id);
      const about = [
        ...(page === every ? ["for every new row"] : []),
        ...(repeat ? [repeatForAgent(tools, setup, repeat)] : []),
      ];
      return `${linkToPage(page)}${about.length > 0 ? ` (${about.join("; ")})` : ""}`;
    });
  return each.length === 0 ? "" : `\nTemplates: ${each.join(", ")}`;
}

type Seeing = Pick<SessionTools, "sight" | "databases">;
/** How a Database is set up, as long as the Session sees it. */
export const setupSeen = (
  { sight, databases }: Seeing,
  databaseId: string | undefined,
): DatabaseSetup | null => {
  if (databaseId === undefined || !sight.seeing()(databaseId)) return null;
  const setup = databases.setup(databaseId);
  return setup && databases.gives(databaseId, setup);
};

/** "makes a row by itself every month on the 1st, from 2027-01-01, with the day in Due" */
export function repeatForAgent(tools: Seeing, setup: DatabaseSetup, repeat: Repeat): string {
  const date = repeatDateOf(setup, repeat);
  const there = setupSeen(tools, eachIn(setup, repeat)) ?? undefined;
  const each = eachOf(setup, repeat, there);
  const takes =
    "trouble" in each ? [] : each.takes.map(({ to, from }) => `${to.name} from ${from.name}`);
  return [
    `makes a row by itself ${repeatInWords(repeat, undefined, repeatNames(repeat, setup, there))}`,
    ...(repeat.each?.begins === undefined ? [`from ${repeat.from}`] : []),
    ...(date ? [`with the day in ${date.name}`] : []),
    ...(takes.length > 0 ? [`taking over ${takes.join(", ")}`] : []),
  ].join(", ");
}

/** ", a Template", or what else a Page has to do with one; "" for any other Page. */
export const asTemplate = (page: Page): string =>
  isTemplate(page) ? ", a Template" : page.template === undefined ? "" : ", in a Template";

/** What a link to a Page says to the Session, by the Page's id. */
export type LinkOf = (pageId: string) => string;

export function linksSeen(sight: Sight): LinkOf {
  // What a Formula gives needn't be linked to by any.
  const linked = new Map([
    ...sight.linked(),
    ...sight.pages().map((page) => [page.id, page] as const),
  ]);
  return (id) => {
    const page = linked.get(id);
    return page ? linkToPage(page) : deletedName.page;
  };
}

/** What a list of rows is told from: what each holds, and what its Formulas give. */
type Rows = Pick<WorkedOut<DatabaseSetup>, "setup" | "valuesOf" | "failureOf">;

/** A value as the agent can give it again. */
function asGiven(property: Property, value: StoredValue | undefined, linkOf: LinkOf): string {
  const held = heldValue(property, value ?? null);
  if (held === null) return "";
  if (held === true) return "yes";
  // Only a Formula says that it isn't so.
  if (held === false) return "no";
  if (shownType(property) === "pages") return listIn(held).map(linkOf).join(", ");
  if (property.type === "files") {
    return filesHeld(held)
      .map(({ id, name }) => `[${oneLine(name)}](${attachmentUrl(id, name)})`)
      .join(", ");
  }
  const inWords = hasOptions(property.type) || property.type === "id";
  return inWords ? valueInWords(property, held) : String(held);
}
/** A row's value of one Property as it stands in a list; "" for none. */
export const valueInList = (
  { valuesOf, failureOf }: Rows,
  property: Property,
  row: string,
  linkOf: LinkOf,
): string => {
  const failure = failureOf(row, property.id);
  if (failure) return failure.error;
  const value = valuesOf(row)[property.id];
  const words = asGiven(property, value, linkOf);
  // What is picked from a list has no text to cut, nor would half a link lead anywhere.
  return typeof value === "string" && !isWhole(property, value)
    ? `${words.slice(0, longestInList)}…`
    : words;
};
/** Whether a list of rows says all of a value. */
export const isWhole = (property: Property, value: StoredValue | null): boolean =>
  !["text", "web"].includes(shownType(property)) || String(value).length <= longestInList;

/** "Author: Le Guin; Pages: 341", of all that a row holds. */
export function valuesInLine(rows: Rows, row: string, linkOf: LinkOf): string {
  return propertiesOf(rows.setup)
    .filter(holdsValues)
    .flatMap((property) => {
      const words = valueInList(rows, property, row, linkOf);
      return words ? [`${property.name}: ${words}`] : [];
    })
    .join("; ");
}

/** All Properties of a row, one a line, the empty ones too. */
export function valuesAsList({ setup, valuesOf, failureOf }: Rows, row: string, linkOf: LinkOf) {
  const values = valuesOf(row);
  return propertiesOf(setup)
    .filter(holdsValues)
    .map((property) => {
      const failure = failureOf(row, property.id);
      const words = failure
        ? `${failure.error} (${failure.why})`
        : asGiven(property, values[property.id], linkOf);
      return `- ${property.name} (${typeName(property.type)}): ${words || "(empty)"}`;
    })
    .join("\n");
}

/** What a row held once, by the Properties its Database had then; nothing for the empty ones. */
export const valuesThen = (
  properties: readonly Property[],
  values: RowValues,
  linkOf: LinkOf,
): string =>
  properties
    .filter((property) => holdsValues(property) && property.type !== "formula")
    .flatMap((property) => {
      const words = asGiven(property, values[property.id], linkOf);
      return words ? [`- ${property.name} (${typeName(property.type)}): ${words}`] : [];
    })
    .join("\n");

const line = (cells: readonly string[]) =>
  `| ${cells.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |`;

/** A Database's rows as Markdown's table: its head, then a line for each. */
export function rowsAsTable(
  told: Rows,
  rows: readonly Page[],
  linkOf: LinkOf,
): { head: string; lines: string[] } {
  const properties = propertiesOf(told.setup).filter(holdsValues);
  return {
    head: [
      line([titleNameOf(told.setup), ...properties.map(({ name }) => name)]),
      line(["---", ...properties.map(() => "---")]),
    ].join("\n"),
    lines: rows.map((row) =>
      line([
        linkToPage(row),
        ...properties.map((property) => valueInList(told, property, row.id, linkOf)),
      ]),
    ),
  };
}

/**
 * What an agent knows of a row by then, empty values included. With `cut` it was
 * told in a list, which has only the start of a long text.
 */
export function knownValues(
  setup: DatabaseSetup,
  values: RowValues,
  { cut }: { cut: boolean },
): KnownValues {
  return new Map(
    propertiesOf(setup).flatMap((property): [string, StoredValue | null][] => {
      const value = values[property.id] ?? null;
      return !cut || isWhole(property, value) ? [[property.id, value]] : [];
    }),
  );
}

// -- for the chat to show

type Edited = Extract<ToolPageChange, { type: "edited" }>;

/** What a Page is called, for the chat, which the person reads. */
export type TitleOf = (pageId: string) => string;

/** Values as the chat says them, on whichever day it is read. */
export const valuesForChat = (given: readonly Given[], titleOf: TitleOf) =>
  given.flatMap(({ property, value }) =>
    value === null
      ? []
      : [
          {
            property: property.name,
            type: property.type,
            value: valueInWords(property, value, { titleOf, whole: true }),
          },
        ],
  );

export const changeForChat = (
  property: Property,
  from: StoredValue | null,
  to: StoredValue | null,
  titleOf: TitleOf,
): NonNullable<Edited["values"]>[number] => ({
  property: property.name,
  type: property.type,
  from: valueInWords(property, from, { titleOf, whole: true }),
  to: valueInWords(property, to, { titleOf, whole: true }),
});

/** The Database a Page is a row of, for the chat; none for any other Page, a Template too. */
export function rowOf(seen: readonly Page[], page: Page): Pick<ToolPage, "rowOf"> {
  const database = isTemplate(page) ? undefined : databaseOf(seen, page);
  return database ? { rowOf: { id: database.id, title: pageTitle(database) } } : {};
}

/** The setup of the Database a Page is in; undefined when it is no row. */
export function setupAround(
  databases: Databases,
  { parentId }: Pick<Page, "parentId">,
): DatabaseSetup | undefined {
  return (parentId !== null && databases.setup(parentId)) || undefined;
}
