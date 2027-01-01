// The rows of a View as they stand: those that fit its filter and the words looked for, the
// one the person is at where it was, sub-items under their rows, in Groups or in columns,
// as many as show, and the ways to put them in another order. Each step goes by what the
// one before answers, so they are taken here and nowhere else. What the rows stand by
// comes from the View's layout (layout.ts).

import {
  rowsIn,
  type Day,
  type Page,
  type Property,
  type StoredValue,
  type View,
} from "@loom/contract";
import {
  conditionsOf,
  propertiesOf,
  rowsOf,
  shownIn,
  sortsOf,
  underOf,
  type Nested,
  type ThisPage,
} from "@loom/databases";
import { use, useEffect, useEffectEvent, useMemo } from "react";
import type { OpenDatabase } from "./database-query.ts";
import { useFoundRows, useTyped } from "./find-rows.tsx";
import type { Layout, Stands } from "./layout.ts";
import { titleIn } from "./new-row.tsx";
import { RowsBeside, useTellOrder } from "./rows-beside.ts";
import type { StandingRows } from "./rows-in-order.ts";
import { useMost } from "./show-more-rows.tsx";
import { OnPaper, useShownRows } from "./shown-rows.ts";
import { useBoardColumns, type BoardColumns } from "./use-board-columns.ts";
import { useCardMoves, type CardMoves } from "./use-card-moves.ts";
import type { KeepInSight } from "./use-moving-rows.ts";
import { groupRowsAtOnce, useRowGroups, type RowGroups } from "./use-row-groups.ts";
import { useRowOrder, type RowOrder } from "./use-row-order.ts";
import { useStayingRow } from "./use-staying-row.ts";
import { useNesting, useSubItems, type Nesting, type SubItems } from "./use-sub-items.ts";
import type { OnDashboard } from "./view-dashboard.tsx";

/** How many rows show at first, and how many more each time: in a Page the text goes on under them. */
const rowsAtOnce = 50;
export const fewAtOnce = 10;

export interface RowsOfView {
  /** All of the Database's. */
  all: readonly Page[];
  /** Which of them fit isn't known yet, so there are none. */
  unsure: boolean;
  /** What is looked for among them; null while the field for it is shut. */
  typed: string | null;
  /** They are narrowed down to what was typed, */
  isNarrowed: boolean;
  /** and nothing of all that fit has it. */
  noneFound: boolean;
  /** Those that fit, and have what was typed. They are what is counted and added up. */
  fitting: readonly Page[];
  /** The same with the row the person is at, where it was. */
  listed: readonly Page[];
  /** Those that show, where they stand in no Groups and no columns. */
  shown: readonly Page[];
  /** The ids of the others. */
  hidden: readonly string[];
  /** How many of them show at first, and of each Group. */
  atOnce: number;
  inGroupAtOnce: number;
  isSorted: boolean;
  /** The row the person is at. */
  staying: string | undefined;
  /** They are at this new row, in the Group of this value: on top, or right after another. */
  cameToNew: (made: Page, value: StoredValue | null | undefined, after?: string) => void;
  /** Puts sub-items under their rows; null where the View shows none. */
  nesting: Nesting | null;
  /** Where each row stands then, unless they stand in Groups. */
  lines: readonly Nested<Page>[] | null;
  sub: SubItems | null;
  /** Null where they stand in none. */
  groups: RowGroups | null;
  columns: BoardColumns;
  keep: KeepInSight;
  /** Moves one among the others, */
  order: RowOrder;
  /** and here from a column or a Group to another as well. */
  moves: CardMoves;
}

export function useViewRows({
  view,
  database,
  page,
  pages,
  today,
  layout,
  stands,
  narrow,
  finds,
  thisPage,
  tile,
}: {
  view: View;
  database: OpenDatabase;
  /** The Database's Page. */
  page: Page;
  pages: readonly Page[];
  today: Day;
  layout: Layout;
  stands: Stands;
  narrow: boolean;
  /** Whether its rows can be looked through. */
  finds: boolean;
  /** The Page in whose text it stands. */
  thisPage: ThisPage | undefined;
  /** What the dashboard it is a tile of leaves of the rows. */
  tile: Pick<OnDashboard, "rows" | "unsure"> | undefined;
}): RowsOfView {
  const onPaper = use(OnPaper);
  const { setup, valuesOf, waits } = database;
  const { groups: groupedBy, columns: by, asks } = stands;
  const all = useMemo(() => rowsIn(pages, page), [pages, page]);
  // Which rows fit isn't known while a Formula it asks for waits; how they are sorted can come later.
  const unsure =
    tile?.unsure ||
    conditionsOf(setup, view).some(({ property }) => waits(property)) ||
    (asks !== null && waits(asks.id));
  const among = tile?.rows ?? all;
  const inFilter = useMemo(() => {
    if (unsure) return [];
    const sorts = view.sorts.filter(({ property }) => !waits(property));
    return rowsOf(among, { setup, view: { ...view, sorts }, valuesOf, today, page: thisPage });
  }, [among, setup, view, valuesOf, waits, unsure, today, thisPage]);
  const typedNow = useTyped(view.id);
  const typed = finds ? typedNow : null;
  const isNarrowed = typed !== null && typed.trim() !== "";
  const says = useMemo((): Property[] => {
    const also = [view.by, view.on, view.groups?.property, view.timeline.until];
    const shown = shownIn(setup, view);
    return [
      ...shown,
      ...propertiesOf(setup).filter((each) => also.includes(each.id) && !shown.includes(each)),
    ];
  }, [setup, view]);
  const fitting = useFoundRows(inFilter, { typed, properties: says, valuesOf, today });
  const {
    rows: listed,
    stayNew,
    keep,
    staying,
    typed: typedRows,
  } = useStayingRow(fitting, all, view.id);

  const nesting = useNesting({
    viewId: view.id,
    by: underOf(setup, view),
    valuesOf,
    allOpen: onPaper || isNarrowed,
  });
  const lines = nesting && !groupedBy ? nesting.nest(listed) : null;
  const standing = lines ? lines.map(({ row }) => row) : listed;
  const isPart = thisPage !== undefined || tile !== undefined;
  const atOnce = isPart ? fewAtOnce : (layout.atOnce ?? rowsAtOnce);
  const inGroupAtOnce = isPart ? fewAtOnce : groupRowsAtOnce;
  const most = useMost(view.id, atOnce);
  const shown = standing.slice(0, most);
  const hidden = standing.slice(most).map(({ id }) => id);
  const columns = useBoardColumns({ view, by, rows: listed, valuesOf, staying });
  const groups = useRowGroups({
    view,
    setup,
    from: groupedBy,
    rows: listed,
    fitting,
    valuesOf,
    today,
    atOnce: inGroupAtOnce,
    staying,
    typed: typedRows,
    nest: nesting?.nest ?? null,
  });

  const isSorted = sortsOf(setup, view).length > 0;
  const sub = useSubItems({
    nesting,
    lines: groups ? groups.all.map((group) => group.lines) : [lines ?? []],
    isSorted,
    keep,
  });
  const order = useRowOrder({
    rows: shown,
    next: hidden[0] ?? null,
    isSorted,
    keep,
    across: layout.isAcross,
    sub,
  });
  const moves = useCardMoves({
    by: by ?? groupedBy?.by ?? null,
    columns: groups?.all ?? columns.all,
    into: groups?.into ?? columns.into,
    valuesOf,
    isSorted,
    // It stands in the Group of what it holds there.
    keep: (id, place) => {
      const value = groupedBy && place.holds?.values[groupedBy.by.id];
      if (value !== undefined) groups?.hold(id, value);
      return keep(id, place);
    },
    sub: groups ? sub : null,
  });

  useGoneThrough(layout, {
    viewId: view.id,
    listed,
    standing,
    most,
    nest: nesting?.nestToGoThrough ?? null,
    parts: groups?.all ?? (by ? columns.all : null),
    only: narrow && by ? columns.picked : undefined,
    on: stands.on,
    valuesOf,
  });

  return {
    all,
    unsure,
    typed,
    isNarrowed,
    noneFound: isNarrowed && inFilter.length > 0,
    fitting,
    listed,
    shown,
    hidden,
    atOnce,
    inGroupAtOnce,
    isSorted,
    staying,
    cameToNew: (made, value, after) => {
      if (value !== undefined) groups?.hold(made.id, value);
      stayNew(made.id, after);
    },
    nesting,
    lines,
    sub,
    groups,
    columns,
    keep,
    order,
    moves,
  };
}

/** Says in which order they stand, and has the one that is open beside them drawn, however many stand before it. */
function useGoneThrough({ through }: Layout, rows: StandingRows): void {
  const { viewId } = rows;
  useTellOrder(viewId, through.order(rows));
  const open = use(RowsBeside)?.shown;
  const draw = useEffectEvent((rowId: string) => {
    // On a calendar a day of the month before may show it already.
    if (titleIn(viewId, rowId)) return;
    const what = through.toShow(rowId, rows);
    if (!what) return;
    const { show, goTo } = useShownRows.getState();
    if ("day" in what) goTo(viewId, what.day);
    else show(what.of, what.most);
  });
  useEffect(() => {
    if (open !== undefined) draw(open);
  }, [open]);
}
