// The rows Claude's Read gives, as tables, in parts with what is around them: a
// Database's own, and those of the Views in a Page's text, which come after that text
// and are no part of it.

import {
  counted,
  pageAddressOf,
  rowsIn,
  type DatabaseSetup,
  type Page,
  type RowValues,
  type ViewSettings,
} from "@loom/contract";
import {
  conditionsOf,
  daysFrom,
  rowsAsDrawn,
  rowsOf,
  addsUp,
  hasDays,
  untilOf,
  sortsOf,
  toldIn,
  type WorkedOut,
} from "@loom/databases";
import { viewsIn, viewsOfBlock, type ViewInBlock } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { inParts, partLength } from "../text-parts.ts";
import { linkToPage } from "./content.ts";
import type { KnownValues } from "./known-pages.ts";
import { knownValues, rowsAsTable, type LinkOf } from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";
import { goesByUnseen } from "./sight.ts";
import { totalsForAgent } from "./view-totals.ts";
import { databasesSeen, type SeenDatabase } from "./views-in-text.ts";

/** A row that a part of an answer tells of, with what it says the row holds. */
interface Told {
  row: Page;
  /** The Properties it tells of. */
  of: DatabaseSetup["properties"];
  /** Without those whose value was cut. */
  values: KnownValues;
}
interface Parts {
  parts: string[];
  /** The rows each part tells of. */
  shown: Told[][];
}

/** Rows under what is said about them. Without any, `about` stands alone. */
export interface RowsTold {
  about: string;
  /** The Database with what its Formulas give. */
  worked: Pick<WorkedOut<DatabaseSetup>, "setup" | "valuesOf" | "failureOf">;
  rows: readonly Page[];
  /** What the rows hold as it is kept, by their ids. */
  held: ReadonlyMap<string, RowValues>;
  linkOf: LinkOf;
}

/** Goes on in the last part as long as that has room; each further part has a table by itself. */
function addRows(to: Parts, { about, worked, rows, held, linkOf }: RowsTold): void {
  const start = (text: string) => {
    to.parts.push(text);
    to.shown.push([]);
  };
  const add = (text: string) => {
    const last = to.parts.at(-1);
    if (last === undefined || last.length + text.length > partLength) start(text);
    else to.parts[to.parts.length - 1] = last === "" ? text : `${last}\n\n${text}`;
  };
  if (rows.length === 0) return add(about);
  const { head, lines } = rowsAsTable(worked, rows, linkOf);
  for (const [index, line] of lines.entries()) {
    if (index === 0) add(`${about}\n\n${head}\n${line}`);
    else if (to.parts.at(-1)!.length + line.length > partLength) start(`${head}\n${line}`);
    else to.parts[to.parts.length - 1] += `\n${line}`;
    const row = rows[index]!;
    const { setup } = worked;
    const values = knownValues(setup, held.get(row.id) ?? {}, { cut: true });
    to.shown.at(-1)!.push({ row, of: setup.properties, values });
  }
}

/** A Database's rows in parts, after what is said of it. */
export function tableInParts(told: RowsTold): Parts {
  const parts: Parts = { parts: [], shown: [] };
  addRows(parts, told);
  return parts;
}

/** A Page's text in parts, and after it the rows its Views show. */
export function textInParts(text: string, views: readonly RowsTold[]): Parts {
  const texts = inParts(text);
  const parts: Parts = { parts: texts, shown: texts.map(() => []) };
  for (const each of views) addRows(parts, each);
  return parts;
}

/**
 * What the Views in a Page's text show now, in the text's order: of each the rows and
 * the Properties that the person sees there. One behind the first of its block shows once
 * the person asks for it, so of that it says only how many rows it has. Of one whose Database
 * the Session doesn't see it says no more than of one whose Database is gone.
 */
export function rowsOfViews(
  tools: Pick<SessionTools, "sight" | "databases" | "today">,
  page: Page,
  doc: Node,
  linkOf: LinkOf,
): RowsTold[] {
  const blocks = viewsIn(doc);
  if (blocks.length === 0) return [];
  const databaseOf = databasesSeen(tools);
  const seen = tools.sight.pages();
  const seeing = new Set(seen.map(({ id }) => id));
  const sees = (id: string) => seeing.has(id);
  const untold = (about: string): RowsTold => ({
    about,
    worked: {
      setup: { properties: [], views: [] },
      valuesOf: () => ({}),
      failureOf: () => undefined,
    },
    rows: [],
    held: new Map(),
    linkOf,
  });
  return blocks.flatMap((block, index) => {
    const it = blocks.length === 1 ? "The View in the text" : `View ${index + 1} in the text`;
    const database = databaseOf(block.database);
    if (!database) {
      return untold(
        `(${it}, of ${pageAddressOf(block.database)}: this chat sees no such Database. ${tools.sight.whyUnseen()})`,
      );
    }
    return viewsOfBlock(block).map((view, at) => toldOf(view, database, { it, at }));
  });
  function toldOf(
    view: ViewInBlock,
    database: SeenDatabase,
    { it, at }: { it: string; at: number },
  ): RowsTold {
    const isBehind = at > 0;
    const which = isBehind ? `${it}, its tab “${view.name}”` : it;
    const held = tools.databases.valuesOfRows(database.page.id);
    const worked = tools.databases.workedOut(database.page.id, { sees, held })!;
    const { setup, valuesOf } = worked;
    const all = rowsIn(seen, database.page);
    const days = hasDays(view.layout) ? daysFrom(setup, view).on : null;
    const until = view.layout === "timeline" ? untilOf(setup, view) : null;
    const goesBy = [
      ...[...conditionsOf(setup, view), ...sortsOf(setup, view)].map(({ property }) => property),
      ...[days, until].flatMap((each) => each?.id ?? []),
    ];
    if (goesBy.some((property) => goesByUnseen(worked, property, all))) {
      return untold(
        `(${which}, of ${linkToPage(database.page)}, goes by a Formula that reads Pages this chat doesn't see, so which rows it shows can't be said.)`,
      );
    }
    const today = tools.today();
    const fitting = rowsOf(all, { setup, view, valuesOf, today, page });
    const isSummed = addsUp(view.layout);
    const rows = isSummed || isBehind ? [] : rowsAsDrawn(fitting, { setup, view, valuesOf });
    const totals = totalsForAgent(view, { worked, today, seen, database: database.page, page });
    return {
      about: `(${which}, of ${linkToPage(database.page)}, ${isSummed ? "adds up" : "shows"} ${fitting.length === 0 ? "no rows" : counted(fitting.length, "row")}${tools.sight.asFarAsSeen(database.page)} now. ${isBehind && !isSummed ? "It stands behind the first tab, so its rows aren't listed here." : "Rows are no part of the text: change one by its own address."})${totals.map((line) => `\n- ${line}`).join("")}`,
      worked: { ...worked, setup: asShown(setup, view) },
      rows,
      held,
      linkOf,
    };
  }
}

/** The setup with the Properties alone that a View shows, in its order. */
const asShown = (setup: DatabaseSetup, view: ViewSettings): DatabaseSetup => ({
  ...setup,
  properties: toldIn(setup, view).map((property, position) => ({ ...property, position })),
});
