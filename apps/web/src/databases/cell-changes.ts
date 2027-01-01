// What is done to cells that are picked: others are pasted into them, they are filled from
// their neighbours or emptied. Each is one act with one Undo, and a line says what became
// of it where that isn't all to be seen.

import {
  mostInOneAct,
  titleColumn,
  type Page,
  type Property,
  type StoredValue,
} from "@loom/contract";
import {
  emptiedCells,
  givenCells,
  isSettable,
  type CellWords,
  type CopiedCells,
  type GivenCells,
  type GivenValues,
} from "@loom/databases";
import { listed, t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { pagesRetitled } from "../pages/page-changes.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { aheadOf } from "./ahead.ts";
import { atOnce, did, withRows } from "./database-query.ts";
import { setRows } from "./row-changes.ts";

/** A table as far as its cells are changed. */
export interface CellsTable {
  databaseId: string;
  today: string;
  /** What a cell holds now, titles as well. */
  valueOf: (rowId: string, property: Property) => StoredValue | null;
}

/** The cells that something is done to. */
export interface PickedCells {
  rowIds: readonly string[];
  columns: readonly Property[];
}

/** What takes what goes on past the picked ones. */
interface GoesOn {
  /** The rows and columns that come after them. */
  rowIds: readonly string[];
  columns: readonly Property[];
  /** What a row holds that is made for more of it; null where none is made. */
  newRow: (() => GivenValues) | null;
  /** The row that new ones go under. */
  last: string | undefined;
}
const nothingMore: GoesOn = { rowIds: [], columns: [], newRow: null, last: undefined };

/** Pastes cells from the first picked one on, over all that are picked where they fit in evenly. */
export async function pasteCells(
  queryClient: QueryClient,
  table: CellsTable,
  source: CopiedCells | CellWords,
  picked: PickedCells,
  goesOn: GoesOn,
): Promise<void> {
  const given = worked(queryClient, table, source, picked, goesOn);
  const { newRow, last } = goesOn;
  if (given.added.length > 0 && newRow) {
    const holds = newRow();
    given.added = given.added.map(({ title, values }) => ({
      title,
      values: { ...holds, ...values },
    }));
  }
  await give(queryClient, table, given, last);
}

/** Whether its cells are filled and emptied with others: titles aren't, and what is worked out. */
export const isFilledIn = (property: Property): boolean =>
  property.id !== titleColumn && isSettable(property);

/** Has the picked cells hold what the first of them do: those of the first row, or of the first column. */
export async function fillCells(
  queryClient: QueryClient,
  table: CellsTable,
  { rowIds, columns }: PickedCells,
  to: "down" | "right",
  copied: (cells: PickedCells) => CopiedCells,
): Promise<void> {
  const isDown = to === "down";
  const from = isDown
    ? { rowIds: rowIds.slice(0, 1), columns: columns.filter(isFilledIn) }
    : { rowIds, columns: columns.slice(0, 1) };
  const into = isDown
    ? { rowIds: rowIds.slice(1), columns: from.columns }
    : { rowIds, columns: columns.slice(1).filter(isFilledIn) };
  if (into.rowIds.length === 0 || into.columns.length === 0) return;
  await give(queryClient, table, worked(queryClient, table, copied(from), into, nothingMore));
}

/** Empties them, but for titles and a status. */
export async function emptyCells(
  queryClient: QueryClient,
  { databaseId, valueOf }: CellsTable,
  { rowIds, columns }: PickedCells,
): Promise<void> {
  const rows = emptiedCells(columns, rowIds, valueOf);
  if (rows.length === 0) return;
  const count = rows.reduce((sum, { values }) => sum + Object.keys(values).length, 0);
  const answer = await setRows(
    queryClient,
    databaseId,
    rows,
    t("databases.cells.failed", { count }),
  );
  if (!answer || answer.changes.length === 0) return;
  const { changes, along } = answer;
  if (count === 1 && !along) return;
  did(queryClient, t("databases.cells.emptied", { count }), changes, { along });
}

function worked(
  queryClient: QueryClient,
  { today, valueOf }: CellsTable,
  source: CopiedCells | CellWords,
  { rowIds, columns }: PickedCells,
  goesOn: GoesOn,
): GivenCells {
  const pages = new Map(
    queryClient.getQueryData<Page[]>(pagesQuery.queryKey)?.map((page) => [page.id, page]),
  );
  return givenCells(
    source,
    {
      columns: [...columns, ...goesOn.columns],
      rowIds: [...rowIds, ...goesOn.rowIds],
      picked: { columns: columns.length, rows: rowIds.length },
    },
    {
      today,
      valueOf,
      mayLink: ({ linksTo }, ids) =>
        ids.every((id) => {
          const page = pages.get(id);
          if (!page || page.template !== undefined) return false;
          return linksTo === undefined || page.parentId === linksTo;
        }),
      mayRename: (id) => !pages.get(id)?.locked,
      addsRows: goesOn.newRow !== null,
      mostRows: mostInOneAct,
    },
  );
}

/** Sends it, and says what isn't to be seen. */
async function give(
  queryClient: QueryClient,
  { databaseId }: CellsTable,
  given: GivenCells,
  under?: string,
): Promise<void> {
  const { rows, added, options, cells } = given;
  const description = remarks(given);
  if (rows.length === 0 && added.length === 0) {
    if (description) toast(t("databases.cells.nothing"), { description });
    return;
  }
  const giving = new MutationObserver(queryClient, orpc.database.giveCells.mutationOptions(atOnce));
  const titles = rows.flatMap(({ page, title }) =>
    title === undefined ? [] : [[page, title] as const],
  );
  const known = withoutNew(rows, options);
  const answer = await aheadOf(
    queryClient,
    {
      databaseId,
      apply: withRows(known),
      gives: known,
      pages: pagesRetitled(queryClient, new Map(titles)),
      makesRows: added.length > 0,
    },
    () => giving.mutate({ databaseId, options, rows, added, ...(under ? { under } : {}) }),
    t("databases.cells.failed", { count: cells + added.length }),
  );
  if (!answer || answer.changes.length === 0) return;
  const { changes, along } = answer;
  if (cells === 1 && !description && !along) return;
  const words =
    cells === 0
      ? t("databases.cells.addedRows", { count: added.length })
      : t("databases.cells.changed", { count: cells });
  did(queryClient, words, changes, { description, along });
}

/** Without the values that have yet to be made, which show once they are. */
function withoutNew(
  rows: GivenCells["rows"],
  options: GivenCells["options"],
): { page: string; values: GivenValues }[] {
  const isNew = (propertyId: string, value: StoredValue | null) =>
    options.some((each) => each.propertyId === propertyId && [value].flat().includes(each.name));
  return rows.map(({ page, values }) => ({
    page,
    values: Object.fromEntries(Object.entries(values).filter(([id, value]) => !isNew(id, value))),
  }));
}

/** How many new values a line names. */
const mostNamed = 5;

/** A sentence for each thing that isn't to be seen in the cells; "" where there is none. */
function remarks({ added, options, misfits, outside, cells }: GivenCells): string {
  const [first] = misfits;
  const names = options.map(({ name }) => name);
  return [
    added.length > 0 && cells > 0 && t("databases.cells.andRows", { count: added.length }),
    names.length > 0 &&
      (names.length > mostNamed
        ? t("databases.cells.newValuesMany", { count: names.length })
        : t("databases.cells.newValues", { count: names.length, names: listed(names) })),
    first &&
      t("databases.cells.misfits", {
        count: misfits.length,
        words: first.words.length > 40 ? `${first.words.slice(0, 40)}…` : first.words,
        property: first.property.name,
      }),
    outside > 0 && t("databases.cells.outside", { count: outside }),
  ]
    .filter(Boolean)
    .join(" ");
}
