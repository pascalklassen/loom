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
  type View,
  type ViewSettings,
} from "@loom/contract";
import { ToolRefusal } from "../agents/agent-tool.ts";
import {
  conditionsOf,
  daysFrom,
  rowsAsDrawn,
  rowsOf,
  addsUp,
  hasDays,
  untilOf,
  sortsOf,
  tilesOf,
  toldIn,
  type WorkedOut,
} from "@loom/databases";
import { viewsIn, viewsOfBlock } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { inParts, partLength } from "../text-parts.ts";
import { linkToPage } from "./content.ts";
import type { KnownValues } from "./known-pages.ts";
import { knownValues, rowsAsTable, type LinkOf } from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";
import { goesByUnseen } from "./sight.ts";
import { totalsForAgent } from "./view-totals.ts";
import { databasesSeen } from "./views-in-text.ts";

/** A row that a part of an answer tells of, with what it says the row holds. */
export interface RowTold {
  row: Page;
  /** The Properties it tells of. */
  of: DatabaseSetup["properties"];
  /** Without those whose value was cut. */
  values: KnownValues;
}
interface Parts {
  parts: string[];
  /** The rows each part tells of. */
  shown: RowTold[][];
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
export function rowsOfViews(tools: Tools, page: Page, doc: Node, linkOf: LinkOf): RowsTold[] {
  const blocks = viewsIn(doc);
  if (blocks.length === 0) return [];
  const databaseOf = databasesSeen(tools);
  return blocks.flatMap((block, index) => {
    const it = blocks.length === 1 ? "The View in the text" : `View ${index + 1} in the text`;
    const database = databaseOf(block.database);
    if (!database) {
      return untold(
        `(${it}, of ${pageAddressOf(block.database)}: this chat sees no such Database. ${tools.sight.whyUnseen()})`,
        linkOf,
      );
    }
    return viewsOfBlock(block).map((view, at) =>
      viewTold(tools, view, {
        database: database.page,
        linkOf,
        page,
        which: at > 0 ? `${it}, its tab “${view.name}”` : it,
        isBehind: at > 0,
      }),
    );
  });
}

/** What one View of a Database shows now; of a dashboard each View on it, with what fits both. */
export function rowsOfView(
  tools: Tools,
  { database, setup, view }: { database: Page; setup: DatabaseSetup; view: View },
  linkOf: LinkOf,
): RowsTold[] {
  const told = (each: View, which: string, within?: View) =>
    viewTold(tools, each, { database, linkOf, which, within });
  if (view.layout !== "dashboard") return [told(view, `The View “${view.name}”`)];
  return tilesOf(setup, view).map(({ view: tile }) =>
    told(tile, `On the dashboard “${view.name}” the View “${tile.name}”`, view),
  );
}

type Tools = Pick<SessionTools, "sight" | "databases" | "today">;

const untold = (about: string, linkOf: LinkOf): RowsTold => ({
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

interface AboutView {
  database: Page;
  linkOf: LinkOf;
  /** What it is called where it is told of. */
  which: string;
  /** Whether the person sees it only once they ask for it. */
  isBehind?: boolean;
  /** The Page in whose text it stands. */
  page?: Page;
  /** The dashboard it is on. */
  within?: View | undefined;
}

function viewTold(
  tools: Tools,
  view: ViewSettings,
  { database, linkOf, which, isBehind = false, page, within }: AboutView,
): RowsTold {
  const seen = tools.sight.pages();
  const held = tools.databases.valuesOfRows(database.id);
  const worked = tools.databases.workedOut(database.id, { sees: tools.sight.seeing(), held })!;
  const { setup, valuesOf } = worked;
  const all = rowsIn(seen, database);
  const days = hasDays(view.layout) ? daysFrom(setup, view).on : null;
  const until = view.layout === "timeline" ? untilOf(setup, view) : null;
  const goesBy = [
    ...[
      ...conditionsOf(setup, view),
      ...sortsOf(setup, view),
      ...(within ? conditionsOf(setup, within) : []),
    ].map(({ property }) => property),
    ...[days, until].flatMap((each) => each?.id ?? []),
  ];
  if (goesBy.some((property) => goesByUnseen(worked, property, all))) {
    return untold(
      `(${which}, of ${linkToPage(database)}, goes by a Formula that reads Pages this chat doesn't see, so which rows it shows can't be said.)`,
      linkOf,
    );
  }
  const today = tools.today();
  const among = within
    ? rowsOf(all, { setup, view: { ...within, sorts: [] }, valuesOf, today })
    : all;
  const fitting = rowsOf(among, { setup, view, valuesOf, today, page });
  const isSummed = addsUp(view.layout);
  const rows = isSummed || isBehind ? [] : rowsAsDrawn(fitting, { setup, view, valuesOf });
  const totals = totalsForAgent(view, { worked, today, seen, database, page, over: fitting });
  return {
    about:
      `(${which}, of ${linkToPage(database)}, ${isSummed ? "adds up" : "shows"} ${fitting.length === 0 ? "no rows" : counted(fitting.length, "row")}${tools.sight.asFarAsSeen(database)} now. ${isBehind && !isSummed ? "It stands behind the first tab, so its rows aren't listed here." : page ? "Rows are no part of the text: change one by its own address." : ""}`.trimEnd() +
      `)${totals.map((line) => `\n- ${line}`).join("")}`,
    worked: { ...worked, setup: asShown(setup, view) },
    rows,
    held,
    linkOf,
  };
}

/** The setup with the Properties alone that a View shows, in its order. */
const asShown = (setup: DatabaseSetup, view: ViewSettings): DatabaseSetup => ({
  ...setup,
  properties: toldIn(setup, view).map((property, position) => ({ ...property, position })),
});

/** One of the parts of what was read, counted from 1. */
export function partIn(parts: readonly string[], part: number): string {
  const text = parts[part - 1];
  if (text !== undefined) return text;
  throw new ToolRefusal(
    parts.length === 1
      ? "This Page has only one part."
      : `This Page has only ${parts.length} parts.`,
  );
}
