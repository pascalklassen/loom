// Claude's Change a Database: its Properties, the values a Choice, Tags or a Status
// can have, and its Views (change-views.ts). What its rows hold follows by itself, and
// it is all undone with the turn. No value is lost: another type that some don't fit is
// given only once the agent has said how many may go, and the old ones are in the Trash.

import { isDeepStrictEqual } from "node:util";
import {
  counted,
  rowsAndTemplatesIn,
  titleColumn,
  type DatabaseSetup,
  type LoomToolInput,
  type Page,
  type Property,
  type PropertyFit,
  type PropertyType,
  type Repeat,
  type RepeatedFor,
  type RowValues,
  type TodayWhen,
} from "@loom/contract";
import {
  asLine,
  isQuick,
  isTitleNamed,
  newRepeat,
  optionNamed,
  propertiesOf,
  takesColours,
  takesFill,
  takesRules,
  repeatOf,
  sameValue,
  shownType,
  typeName,
} from "@loom/databases";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import {
  addOptionTo,
  addTo,
  changeOptionOf,
  changeSettings,
  removeOptionOf,
  removePropertyOf,
  renameTitleOf,
  setDueDateOf,
  setQuickEntryOf,
  setWaitsOf,
  showIn,
} from "../databases/databases.ts";
import { changeView } from "./change-views.ts";
import { asContent, neverToTest } from "./content.ts";
import { formulaGiven, howFormulas } from "./formula-lines.ts";
import {
  databaseSeen,
  dueDateNamed,
  noSuchOption,
  propertiesForAgent,
  propertyGiven,
  propertyNamed,
  rulesGiven,
  setsGiven,
  sprintDateNamed,
  todayWhenGiven,
  onlyFills,
  setupSeen,
  templatesForAgent,
} from "./row-values.ts";
import { changedForAgent } from "./setup-effects.ts";
import { answered, inOneGo, named, part, titlesFor, type SessionTools } from "./session-tools.ts";
import { Told } from "./told.ts";
import { viewsForAgent } from "./view-words.ts";

type Asked = LoomToolInput<"change_database">;
type AskedOfProperty = NonNullable<Asked["change"]>[number];
type AskedOfRepeat = NonNullable<Asked["repeats"]>[number];
type AskedOfOption = NonNullable<AskedOfProperty["choices"]>[number];

export function changeDatabaseTool(tools: SessionTools): AgentTool {
  const { sight, known, databases, wroteOn } = tools;
  return loomTool("change_database", {
    description: `Changes how a Database is set up: adds Properties, renames them, gives them another type, deletes them into the Trash, limits what a Pages Property links to, says what a Button sets, says when a Date reminds the person and when Loom puts today in it by itself, says what else a row gets once a Status, a Choice or a Checkbox becomes a value, such as today in a Date when it becomes Done, says which Date is the due date and how rows wait for each other, sets how a Number looks, writes Formulas, adds, renames, moves or deletes the values of a Choice, Tags or a Status, and makes, changes, moves or deletes its Views, each a table or a board with its own filter, sorting and columns, says which of its Templates every new row starts from, has a Template make rows by itself, again and again, also for each row of another Database, and says what Quick note asks for. All of a call is done or none. Read the Database before you change it. ${neverToTest} It doesn't ask the person first; they see the change at once and can take it back. Its title, its icon and its rows are changed with edit. ${howFormulas}`,
    readOnly: false,
    run: ({
      database: address,
      add = [],
      change = [],
      dueDate,
      waits,
      views = [],
      newRowsFrom,
      repeats = [],
      quickNote,
    }) => {
      const page = part("The Database", () => sight.pageToChange(address));
      const before = databases.valuesOfRows(page.id);
      const was = databases.workedOut(page.id, { sees: sight.seeing() })!;
      const did = part(named(page), () => {
        if (!page.database) throw new ToolRefusal("This Page is no Database.");
        const lists = add.length + change.length + views.length + repeats.length;
        const isAboutRows = newRowsFrom !== undefined;
        const settings = [dueDate, waits, newRowsFrom, quickNote];
        if (lists === 0 && settings.every((each) => each === undefined)) {
          throw new ToolRefusal(
            "Say what to change: `add`, `change`, `dueDate`, `waits`, `views`, `newRowsFrom`, `repeats` or `quickNote`.",
          );
        }
        const knows = known.get(page.id)?.setup;
        if (!knows) throw notRead(tools, page);
        return inOneGo(tools, (pages) => {
          const told = new Told(pages, page.id, titlesFor(tools));
          for (const asked of change) {
            if (isTitleNamed(asked.property, pages.setup(page.id))) {
              renameTitle(told, asked, knows);
              continue;
            }
            const property = propertyNamed(propertiesOf(pages.setup(page.id)), asked.property);
            const asRead = knows.properties.find(({ id }) => id === property.id);
            // What this call did to it before is no news.
            if (!told.changed.has(property.id) && !isDeepStrictEqual(asRead, property)) {
              throw new ToolRefusal(
                "One of these Properties was changed since you read it. Read the Database again.",
              );
            }
            told.changed.add(property.id);
            changeProperty(told, property, asked, tools);
          }
          for (const [index, given] of add.entries()) {
            const home = { database: page.id, all: databases.everyOne(sight.seeing(), page.id) };
            const property = propertyGiven(given, `New Property ${index + 1}`, home, {
              sight,
              today: tools.today(),
            });
            told.run(() => {
              const added = addTo(told.pages, page.id, property);
              // With several Views, those stay as they are.
              const [view, ...others] = pages.setup(page.id).views;
              if (!view || others.length > 0) return;
              told.changed.add(view.id);
              showIn(told.pages, page.id, view.id, added);
            });
          }
          if (dueDate !== undefined) markDue(told, dueDate, knows, tools);
          if (waits !== undefined) haveWait(told, waits, knows);
          for (const asked of views) changeView(told, asked, knows, tools);
          if (isAboutRows) {
            if (pages.setup(page.id).everyTemplate !== knows.everyTemplate) {
              throw new ToolRefusal(
                "Which Template every new row starts from was changed since you read it. Read the Database again.",
              );
            }
            const template = newRowsFrom === null ? null : sight.page(newRowsFrom).id;
            told.run(() => databases.startEveryRowFrom(told.pages, page.id, template));
          }
          for (const asked of repeats) changeRepeat(told, asked, knows, tools);
          if (quickNote !== undefined) askInQuickNote(told, quickNote, knows);
          return told.did;
        });
      });
      const setup = databases.setup(page.id)!;
      rowsFollow(tools, page, setup, before);
      wroteOn([page.id]);
      const now = databases.workedOut(page.id, { sees: sight.seeing() })!;
      const answer = answered(
        did.length === 0 ? "It was so already." : "Changed. All else is set up as you know it.",
        [{ page, change: { type: "setup", did } }],
        sight.pages(),
      );
      return {
        ...answer,
        text: `${answer.text}${changedForAgent(tools, page, { did, views, was, now })}`,
      };
    },
  });
}

/** Tells how a Database is set up that the agent hasn't read, so that the same call can follow. */
function notRead(tools: SessionTools, page: Page): ToolRefusal {
  const { sight, known, databases } = tools;
  const worked = databases.workedOut(page.id, { sees: sight.seeing() })!;
  known.set(page.id, {
    ...known.get(page.id),
    title: page.title,
    text: known.get(page.id)?.text ?? null,
    setup: databases.setup(page.id)!,
  });
  return new ToolRefusal(
    `You hadn't read this Database. This is how it is set up now; make the same call again if it is still right:\n${setupForAgent(tools, worked, page)}`,
  );
}

const setupForAgent = (
  tools: SessionTools,
  worked: NonNullable<ReturnType<SessionTools["databases"]["workedOut"]>>,
  page: Page,
): string =>
  asContent(
    `${propertiesForAgent(worked, tools.sight.pages())}\n${viewsForAgent(worked.setup)}${templatesForAgent(tools, worked.setup, page)}`,
  );

/** The agent knows what its own call did to the Database, and to the rows it had read. */
export function rowsFollow(
  { sight, known, databases }: SessionTools,
  database: Page,
  setup: DatabaseSetup,
  before: ReadonlyMap<string, RowValues>,
): void {
  const had = known.get(database.id)!;
  const isNew = (id: string) => !had.setup!.properties.some((each) => each.id === id);
  const after = databases.valuesOfRows(database.id);
  for (const { id: rowId } of rowsAndTemplatesIn(sight.pages(), database)) {
    const row = known.get(rowId);
    if (!row?.values) continue;
    const values = new Map(row.values);
    for (const { id } of propertiesOf(setup)) {
      const was = before.get(rowId)?.[id] ?? null;
      const knew = values.has(id) ? sameValue(values.get(id) ?? null, was) : isNew(id);
      if (knew) values.set(id, after.get(rowId)?.[id] ?? null);
    }
    known.set(rowId, { ...row, values });
  }
  known.set(database.id, { ...had, setup });
}

/** Has the column of the rows' titles go by another name, which is all that can be changed of it. */
function renameTitle(
  told: Told,
  { property: _property, name: words, ...others }: AskedOfProperty,
  knows: DatabaseSetup,
): void {
  const { pages, databaseId } = told;
  if (words === undefined || Object.values(others).some((each) => each !== undefined)) {
    throw new ToolRefusal("The rows' titles can get another `name`, and nothing else.");
  }
  // What this call did to it before is no news.
  if (!told.changed.has(titleColumn) && pages.setup(databaseId).titleName !== knows.titleName) {
    throw new ToolRefusal(
      "The rows' titles were renamed since you read this. Read the Database again.",
    );
  }
  told.changed.add(titleColumn);
  const name = asLine(words);
  if (name === "") throw new ToolRefusal("The rows' titles need a name.");
  told.run(() => renameTitleOf(pages, databaseId, name));
}

/** Has the Property of this name say when the Tasks are due, or none. */
function markDue(
  told: Told,
  name: string | null,
  knows: DatabaseSetup,
  { databases }: SessionTools,
): void {
  const { pages, databaseId } = told;
  const setup = databases.gives(databaseId, pages.setup(databaseId));
  if (setup.dueDate !== knows.dueDate) {
    throw new ToolRefusal(
      "Another Property is the due date since you read this. Read the Database again.",
    );
  }
  const to = name === null ? null : dueDateNamed(propertiesOf(setup), name).id;
  told.run(() => setDueDateOf(pages, databaseId, to));
}

/** Has rows wait for others of the Database by the Property of this name, or by none. */
function haveWait(told: Told, asked: NonNullable<Asked["waits"]> | null, knows: DatabaseSetup) {
  const { pages, databaseId } = told;
  const setup = pages.setup(databaseId);
  if (!isDeepStrictEqual(setup.waits, knows.waits)) {
    throw new ToolRefusal(
      "How rows wait for each other was changed since you read this. Read the Database again.",
    );
  }
  const idOf = (name: string) => propertyNamed(propertiesOf(setup), name).id;
  const { by, starts, ends } = asked ?? {};
  if (ends !== undefined && starts === undefined) {
    throw new ToolRefusal("`waits` has `ends` only with `starts`.");
  }
  const moves =
    starts === undefined
      ? null
      : { from: idOf(starts), until: ends === undefined ? null : idOf(ends) };
  told.run(() => setWaitsOf(pages, databaseId, by === undefined ? null : { by: idOf(by), moves }));
}

/** Has Quick note ask for the Properties of these names, or with null for the first ones. */
function askInQuickNote(told: Told, names: string[] | null, knows: DatabaseSetup): void {
  const { pages, databaseId } = told;
  const setup = pages.setup(databaseId);
  if (!isDeepStrictEqual(setup.quickEntry, knows.quickEntry)) {
    throw new ToolRefusal(
      "What Quick note asks for was changed since you read this. Read the Database again.",
    );
  }
  const to = names?.map((name) => {
    const property = propertyNamed(propertiesOf(setup), name);
    if (isQuick(property)) return property.id;
    throw new ToolRefusal(
      `Quick note can't ask for a ${typeName(property.type)}:\n${asContent(property.name)}`,
    );
  });
  told.run(() => setQuickEntryOf(pages, databaseId, to ? [...new Set(to)] : null));
}

/** Has a Template make rows by itself, or no more. */
function changeRepeat(
  told: Told,
  { template: address, stop, weekdays, date: name, each, ...asked }: AskedOfRepeat,
  knows: DatabaseSetup,
  tools: SessionTools,
): void {
  const { sight, databases, today } = tools;
  const { pages, databaseId } = told;
  const template = sight.page(address).id;
  const setup = pages.setup(databaseId);
  if (!isDeepStrictEqual(repeatOf(setup, template), repeatOf(knows, template))) {
    throw new ToolRefusal(
      "When this Template makes rows was changed since you read it. Read the Database again.",
    );
  }
  if (stop && (Object.keys(asked).length > 0 || weekdays || each || name !== undefined)) {
    throw new ToolRefusal("`stop` goes with nothing but `template`.");
  }
  const { date, monthday: _day, ...first } = newRepeat(setup, asked.from ?? today());
  const its = name == null ? undefined : propertyNamed(propertiesOf(setup), name).id;
  const into = name === undefined ? date : its;
  const to: Repeat | null = stop
    ? null
    : {
        ...first,
        ...asked,
        ...(weekdays ? { weekdays: weekdays.map((on) => 1 + weekdayIds.indexOf(on)) } : {}),
        ...(into === undefined ? {} : { date: into }),
        ...(each ? { each: eachGiven(setup, each, tools) } : {}),
      };
  told.run(() => databases.repeat(pages, databaseId, template, to));
}

/** What rows are made for each of, by the names of what is there. */
function eachGiven(
  setup: DatabaseSetup,
  { by: name, begins, ends, takes }: NonNullable<AskedOfRepeat["each"]>,
  tools: SessionTools,
): RepeatedFor {
  const by = propertyNamed(propertiesOf(setup), name);
  const there = setupSeen(tools, by.linksTo);
  if (by.type !== "pages" || !there) {
    throw new ToolRefusal(
      "`each.by` needs a Property for Pages that links to the rows of one Database you see.",
    );
  }
  const over = (its: string) => propertyNamed(propertiesOf(there), its).id;
  return {
    by: by.id,
    ...(begins === undefined ? {} : { begins: over(begins) }),
    ...(ends === undefined ? {} : { ends: over(ends) }),
    ...(takes === undefined
      ? {}
      : {
          takes: takes.map(({ property, from }) => ({
            property: propertyNamed(propertiesOf(setup), property).id,
            from: over(from),
          })),
        }),
  };
}
const weekdayIds = "monday tuesday wednesday thursday friday saturday sunday".split(" ");

function changeProperty(
  told: Told,
  { id, name: was }: Property,
  {
    name: words,
    type,
    emptying = 0,
    delete: goes,
    linksTo,
    sprintsBy,
    choices = [],
    formula: line,
    sets: asked,
    setToToday,
    rules: askedRules,
    filledByClaude,
    ...settings
  }: AskedOfProperty,
  { sight, databases, today }: SessionTools,
): void {
  const setting = { type: "setup", of: "property", id } as const;
  const { pages, databaseId } = told;
  if (goes) {
    told.run(() => removePropertyOf(pages, databaseId, id));
    return;
  }
  if (words !== undefined) {
    const to = asLine(words);
    if (to === "") throw new ToolRefusal("A Property needs a name.");
    if (to !== was) told.run(() => pages.setUp(databaseId, { ...setting, field: "name", to }));
  }
  if (type !== undefined) {
    told.run(() => {
      const { asks } = databases.giveType(pages, { databaseId, propertyId: id, type, emptying });
      if (asks) throw losing(told.property(id), type, asks);
    });
  }
  const to = linksTo ? databaseSeen(linksTo, sight).id : linksTo;
  const sprints = sprintsBy
    ? sprintDateNamed(
        sprintsBy,
        to === undefined ? told.property(id).linksTo : (to ?? undefined),
        databases.everyOne(sight.seeing(), databaseId),
      )
    : sprintsBy;
  const formula =
    line === undefined
      ? undefined
      : formulaGiven(
          line,
          "`formula`",
          { database: databaseId, all: databases.everyOne(sight.seeing(), databaseId) },
          id,
        ).formula;
  if (asked && told.property(id).type !== "button") {
    throw new ToolRefusal("`sets` is for a Button.");
  }
  const beside = propertiesOf(pages.setup(databaseId));
  const sets = asked && setsGiven(asked, beside, { sight, today: today() });
  const todayWhen = setToToday && (todayWhenGiven(setToToday, beside, id) ?? never);
  const typed = told.property(id);
  if (settings.prefix !== undefined && typed.type !== "id") {
    throw new ToolRefusal("`prefix` is for an ID.");
  }
  if (askedRules && !takesRules(typed)) {
    throw new ToolRefusal("`rules` are for a Status, a Choice or a Checkbox.");
  }
  const rules = askedRules && rulesGiven(askedRules, typed, beside, { sight, today: today() });
  if (filledByClaude != null && !takesFill(typed)) throw new ToolRefusal(`${onlyFills}.`);
  const fill = filledByClaude == null ? filledByClaude : { ask: filledByClaude };
  told.run(() => {
    const kept = { linksTo: to, sprints, ...settings, formula, sets, todayWhen, rules, fill };
    changeSettings(pages, databaseId, id, kept);
    const now = databases.gives(databaseId, pages.setup(databaseId)).properties;
    const gives = shownType(now.find((each) => each.id === id)!);
    // Another kind of value would never show it.
    if ((settings.look || settings.decimals != null || settings.bar) && gives !== "number") {
      throw new ToolRefusal(
        "`look`, `decimals` and `bar` are for a Number, or a Formula that gives one.",
      );
    }
  });
  for (const each of choices) changeOption(told, id, each);
}

const never: TodayWhen = { made: false, changed: [] };

/** What another type would lose, for the agent to decide whether that is right. */
function losing(
  { name, type: was }: Property,
  type: PropertyType,
  { values, misfits, examples }: PropertyFit,
): ToolRefusal {
  return new ToolRefusal(
    `${misfits} of ${counted(values, "value")} ${misfits === 1 ? "doesn't" : "don't"} fit ${typeName(type)}. ${misfits === 1 ? "It" : "They"} would be empty, and the Property as it is now (${typeName(was)}) would be kept in the Trash. If that is right, call again with \`emptying\`: ${misfits}.\n${asContent(`${name}: ${examples.map((each) => `“${each}”`).join(", ")}`)}`,
  );
}

function changeOption(
  told: Told,
  propertyId: string,
  { choice, name, part: to, colour, before: beforeName, delete: goes }: AskedOfOption,
): void {
  const { pages, databaseId } = told;
  const property = told.property(propertyId);
  const idOf = (called: string) => {
    const option = optionNamed(property, called);
    if (!option) throw noSuchOption(property);
    return option.id;
  };
  const before = beforeName == null ? beforeName : idOf(beforeName);
  if (colour && !takesColours(property)) {
    throw new ToolRefusal("Only the values of a Choice or of Tags can be given a color.");
  }
  if (choice === undefined) {
    if (!name?.trim()) throw new ToolRefusal("A new value needs a `name`.");
    if (optionNamed(property, name)) {
      throw new ToolRefusal("This Property has a value of that name already.");
    }
    told.run(() => {
      const { id } = addOptionTo(pages, databaseId, propertyId, {
        name,
        part: to,
        colour: colour ?? undefined,
      });
      if (before) changeOptionOf(pages, databaseId, propertyId, id, { before });
    });
    return;
  }
  const id = idOf(choice);
  told.run(() => {
    if (goes) removeOptionOf(pages, databaseId, propertyId, id);
    else changeOptionOf(pages, databaseId, propertyId, id, { name, part: to, colour, before });
  });
}
