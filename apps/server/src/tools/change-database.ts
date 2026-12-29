// Claude's Change a Database: its Properties, and the values a Choice, Tags or a
// Status can have. What its rows hold follows by itself, and it is all undone with
// the turn. Views (#90) and another type for a Property (#89) come into it too.

import { isDeepStrictEqual } from "node:util";
import {
  rowsIn,
  type DatabaseSetup,
  type LoomToolInput,
  type Page,
  type Property,
  type RowValues,
  type SetupEdit,
} from "@loom/contract";
import {
  asLine,
  optionNamed,
  optionOf,
  propertiesOf,
  sameValue,
  setupInWords,
} from "@loom/databases";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import {
  addOptionTo,
  addTo,
  changeOptionOf,
  removeOptionOf,
  showIn,
} from "../databases/databases.ts";
import type { TogetherPages } from "../pages/pages.ts";
import { asContent } from "./content.ts";
import {
  databaseSeen,
  noSuchOption,
  propertiesForAgent,
  propertyGiven,
  propertyNamed,
} from "./row-values.ts";
import { answered, inOneGo, named, part, titlesFor, type SessionTools } from "./session-tools.ts";

type Asked = LoomToolInput<"change_database">;
type AskedOfProperty = NonNullable<Asked["change"]>[number];
type AskedOfOption = NonNullable<AskedOfProperty["choices"]>[number];

export function changeDatabaseTool(tools: SessionTools): AgentTool {
  const { sight, known, databases, wroteOn } = tools;
  return loomTool("change_database", {
    description:
      "Changes how a Database is set up: adds Properties, renames them, limits what a Pages Property links to, and adds, renames, moves or deletes the values of a Choice, Tags or a Status. All of a call is done or none. Read the Database before you change it. It doesn't ask the person first; they see the change at once and can take it back. Its title, its icon and its rows are changed with edit.",
    readOnly: false,
    run: ({ database: address, add = [], change = [] }) => {
      const page = part("The Database", () => sight.pageToChange(address));
      const before = databases.valuesOfRows(page.id);
      const did = part(named(page), () => {
        if (!page.database) throw new ToolRefusal("This Page is no Database.");
        if (add.length === 0 && change.length === 0) {
          throw new ToolRefusal("Say what to change: `add` or `change`.");
        }
        const knows = known.get(page.id)?.setup;
        if (!knows) throw new ToolRefusal("Read this Database first.");
        return inOneGo(tools, (pages) => {
          const told = new Told(pages, page.id, titlesFor(tools));
          for (const asked of change) {
            const property = propertyNamed(propertiesOf(pages.setup(page.id)), asked.property);
            const was = knows.properties.find(({ id }) => id === property.id);
            // What this call did to it before is no news.
            if (!told.changed.has(property.id) && !isDeepStrictEqual(was, property)) {
              throw new ToolRefusal(
                "One of these Properties was changed since you read it. Read the Database again.",
              );
            }
            told.changed.add(property.id);
            changeProperty(told, property, asked, tools);
          }
          for (const [index, given] of add.entries()) {
            const beside = propertiesOf(pages.setup(page.id));
            const property = propertyGiven(given, `New Property ${index + 1}`, beside, sight);
            told.run(() => {
              const added = addTo(told.pages, page.id, property);
              // With several Views, those stay as they are.
              const [view, ...others] = pages.setup(page.id).views;
              if (view && others.length === 0) showIn(told.pages, page.id, view.id, added);
            });
          }
          return told.did;
        });
      });
      const setup = databases.setup(page.id)!;
      rowsFollow(tools, page, setup, before);
      wroteOn([page.id]);
      const seen = sight.pages();
      const answer = answered(
        did.length === 0 ? "It was so already." : "Changed.",
        [{ page, change: { type: "setup", did } }],
        seen,
      );
      return { ...answer, text: `${answer.text}\n${asContent(propertiesForAgent(setup, seen))}` };
    },
  });
}

/** The agent knows what its own call did to the rows it had read. */
function rowsFollow(
  { sight, known, databases }: SessionTools,
  database: Page,
  setup: DatabaseSetup,
  before: ReadonlyMap<string, RowValues>,
): void {
  const had = known.get(database.id)!;
  const isNew = (id: string) => !had.setup!.properties.some((each) => each.id === id);
  const after = databases.valuesOfRows(database.id);
  for (const { id: rowId } of rowsIn(sight.pages(), database)) {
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

function changeProperty(
  told: Told,
  { id, name: was }: Property,
  { name: words, linksTo, single, choices = [] }: AskedOfProperty,
  { sight }: SessionTools,
): void {
  const setting = { type: "setup", of: "property", id } as const;
  const { pages, databaseId } = told;
  if (words !== undefined) {
    const to = asLine(words);
    if (to === "") throw new ToolRefusal("A Property needs a name.");
    if (to !== was) told.run(() => pages.setUp(databaseId, { ...setting, field: "name", to }));
  }
  if (linksTo !== undefined) {
    const to = linksTo === null ? null : databaseSeen(linksTo, sight).id;
    if (to !== (told.property(id).linksTo ?? null)) {
      told.run(() => pages.setUp(databaseId, { ...setting, field: "linksTo", to }));
    }
  }
  if (single !== undefined && single !== (told.property(id).single ?? false)) {
    told.run(() => pages.setUp(databaseId, { ...setting, field: "single", to: single }));
  }
  for (const asked of choices) changeOption(told, id, asked);
}

function changeOption(
  told: Told,
  propertyId: string,
  { choice, name, part: to, before: beforeName, delete: goes }: AskedOfOption,
): void {
  const { pages, databaseId } = told;
  const property = told.property(propertyId);
  const idOf = (called: string) => {
    const option = optionNamed(property, called);
    if (!option) throw noSuchOption(property);
    return option.id;
  };
  const before = beforeName == null ? beforeName : idOf(beforeName);
  if (choice === undefined) {
    if (!name?.trim()) throw new ToolRefusal("A new value needs a `name`.");
    if (optionNamed(property, name)) {
      throw new ToolRefusal("This Property has a value of that name already.");
    }
    told.run(() => {
      const { id } = addOptionTo(pages, databaseId, propertyId, { name, part: to });
      if (before) changeOptionOf(pages, databaseId, propertyId, id, { before });
    });
    return;
  }
  const id = idOf(choice);
  told.run(() => {
    if (goes) removeOptionOf(pages, databaseId, propertyId, id);
    else changeOptionOf(pages, databaseId, propertyId, id, { name, part: to, before });
  });
}

/** Makes the changes of a call, and keeps what each of them did in words for the chat. */
class Told {
  readonly did: string[] = [];
  /** The Properties the call has changed so far. */
  readonly changed = new Set<string>();
  readonly databaseId: string;
  readonly pages: TogetherPages;
  readonly #titleOf: (pageId: string) => string;
  #edits: SetupEdit[] = [];

  constructor(pages: TogetherPages, databaseId: string, titleOf: (pageId: string) => string) {
    this.databaseId = databaseId;
    this.#titleOf = titleOf;
    this.pages = {
      ...pages,
      setUp: (id, change) => {
        const edit = pages.setUp(id, change);
        this.#edits.push(edit);
        return edit;
      },
    };
  }

  property(id: string): Property {
    return this.pages.setup(this.databaseId).properties.find((each) => each.id === id)!;
  }

  /** Does one thing, which may take several changes. */
  run(work: () => void): void {
    const before = this.pages.changes().length;
    this.#edits = [];
    work();
    const rows = this.pages.changes().length - before - this.#edits.length;
    // That what is new shows in the View goes without saying.
    const lines = this.#edits.flatMap((edit) => {
      if (edit.of === "view") return [];
      const property = this.property(edit.of === "option" ? edit.in : edit.id);
      const words = setupInWords(edit, {
        property: property.name,
        option: edit.of === "option" ? optionOf(property, edit.id)?.name : undefined,
        titleOf: this.#titleOf,
      });
      return rows > 0 && edit.field === "there" ? `${words}${rowsToo(edit, rows)}` : words;
    });
    this.did.push(...new Set(lines));
  }
}

/** What became of the rows with it. */
const rowsToo = (edit: SetupEdit, rows: number): string => {
  const count = rows === 1 ? "1 row" : `${rows} rows`;
  if (edit.of === "property") return `, so ${count} ${rows === 1 ? "is a Task" : "are Tasks"} now`;
  return `, which ${count} had`;
};
