// Several rows of a table or a list, picked to change, move or delete them in one act.
// Picking starts with the tick that comes beside a row under the pointer, "Select" in its "…",
// a press with Shift, or Space on its title; from then on each row shows its tick, a press on
// its title picks it instead of what else it does, and a bar says how many there are and what
// can be done with them.

import { mostInOneAct, pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Checkbox } from "@loom/ui/components/checkbox";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  use,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { deletePages } from "../trash/deleting.ts";
import type { OpenDatabase } from "./database-query.ts";
import { titleIn } from "./new-row.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import { SelectionBar } from "./selection-bar.tsx";
import { OnPaper } from "./shown-rows.ts";

interface RowSelection {
  /** Some are picked, so a press picks. */
  isOn: boolean;
  has: (rowId: string) => boolean;
  /** Picks one, or no longer. */
  toggle: (rowId: string) => void;
  /** Picks all from the one that was pressed last to this one, as they stand on the page. */
  upTo: (rowId: string) => void;
  /** How many are picked, and how many can be. */
  count: number;
  most: number;
  /** Picks all there are, or none once all of them are. */
  toggleAll: () => void;
}

/** Null where rows are only opened one at a time. */
export const RowsPicked = createContext<RowSelection | null>(null);

/** Around the rows of one View. */
export function SelectsRows({
  database,
  databaseId,
  viewId,
  rows,
  children,
}: {
  database: OpenDatabase;
  databaseId: string;
  viewId: string;
  /** All that the View has, also those that "Show more" would show. */
  rows: readonly Page[];
  children: ReactNode;
}) {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const last = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const isWithout = [use(OnlyToRead), use(OnPaper)].some(Boolean);
  // One that left the View isn't meant any more.
  const picked = useMemo(() => rows.filter(({ id }) => ids.has(id)), [rows, ids]);
  const selection = useMemo((): RowSelection => {
    const now = new Set(picked.map(({ id }) => id));
    const pick = (next: Iterable<string>) => setIds(new Set([...next].slice(0, mostInOneAct)));
    return {
      isOn: now.size > 0,
      has: (id) => now.has(id),
      toggle: (id) => {
        last.current = id;
        pick(now.has(id) ? [...now].filter((each) => each !== id) : [...now, id]);
      },
      upTo: (id) => {
        const drawn = document.querySelectorAll<HTMLElement>(
          `[data-view-frame="${viewId}"] [data-row]`,
        );
        const order = [...drawn].map(({ dataset }) => dataset["row"]!);
        const from = now.size > 0 && last.current ? order.indexOf(last.current) : -1;
        const ends = [from === -1 ? order.indexOf(id) : from, order.indexOf(id)];
        last.current = id;
        pick([...now, ...order.slice(Math.min(...ends), Math.max(...ends) + 1)]);
      },
      count: now.size,
      most: Math.min(rows.length, mostInOneAct),
      toggleAll: () => {
        const all = rows.slice(0, mostInOneAct).map(({ id }) => id);
        setIds(new Set(now.size === all.length ? [] : all));
      },
    };
  }, [picked, rows, viewId]);
  if (isWithout) return children;
  /** Ends it. The focus goes back to a row, where Space starts it again. */
  const clear = () => {
    const from = picked.find(({ id }) => id === last.current) ?? picked[0];
    if (from) titleIn(viewId, from.id)?.focus({ preventScroll: true });
    setIds(new Set());
  };
  const remove = async () => {
    setIds(new Set());
    const isDone = await deletePages(queryClient, databaseId, picked);
    // They are there again, to try it once more.
    if (!isDone) setIds(new Set(picked.map(({ id }) => id)));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || !selection.isOn) return;
    // A panel or a menu over it closes by itself.
    if (!event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    clear();
  };
  return (
    <RowsPicked value={selection}>
      <div className="contents" onKeyDown={onKeyDown}>
        {children}
        {selection.isOn && (
          <SelectionBar
            database={database}
            databaseId={databaseId}
            viewId={viewId}
            picked={picked}
            most={selection.most}
            pickAll={selection.toggleAll}
            clear={clear}
            remove={() => void remove()}
          />
        )}
      </div>
    </RowsPicked>
  );
}

/** What a press or a key on a row's title does while rows are picked, or to start that. */
export function usePicking(rowId: string) {
  const picked = use(RowsPicked);
  if (!picked) return null;
  return {
    /** Whether it was about picking. */
    press: (event: MouseEvent): boolean => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey) return false;
      if (!event.shiftKey && !picked.isOn) return false;
      event.preventDefault();
      if (event.shiftKey) picked.upTo(rowId);
      else picked.toggle(rowId);
      return true;
    },
    // Shift would mark the words up to there.
    onMouseDown: (event: MouseEvent) => event.shiftKey && event.preventDefault(),
    key: (event: KeyboardEvent) => {
      if (event.key !== " " || event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      if (event.shiftKey) picked.upTo(rowId);
      else picked.toggle(rowId);
    },
  };
}

/** A press with Shift on a tick takes all up to there. */
const upToHere = (picked: RowSelection, rowId: string) => (event: MouseEvent) => {
  if (!event.shiftKey) return;
  event.preventDefault();
  event.stopPropagation();
  picked.upTo(rowId);
};

const Tick = ({ picked, row }: { picked: RowSelection; row: Page }) => (
  <Checkbox
    aria-label={t("databases.selected.row", { row: pageTitle(row) })}
    checked={picked.has(row.id)}
    onCheckedChange={() => picked.toggle(row.id)}
  />
);

/**
 * In the room at the left of the rows, so that nothing in them moves. It is as far from their
 * fill as that is from their words.
 */
const besideRows = "flex w-6 items-center";

/** A row's tick in the room beside its table, which places it. */
export function TickBeside({ row }: { row: Page }) {
  const picked = use(RowsPicked);
  if (!picked) return null;
  return (
    <span className={besideRows} onClickCapture={upToHere(picked, row.id)}>
      <Tick picked={picked} row={row} />
    </span>
  );
}

/** The one for all rows, beside the names of a table's columns. */
export function TickForAll({ className }: { className: string }) {
  const picked = use(RowsPicked);
  if (!picked) return null;
  const { most, count } = picked;
  if (most === 0) return null;
  return (
    <span
      data-tick-beside=""
      className={cn(besideRows, !picked.isOn && underPointer("names"), className)}
    >
      <Checkbox
        aria-label={t("databases.selected.all", { count: most })}
        checked={count === most || (count > 0 && "indeterminate")}
        onCheckedChange={picked.toggleAll}
      />
    </span>
  );
}

/** Never one more stop for Tab: Space on a row's title does the same. */
const underPointer = (of: "names" | "row") =>
  of === "names" ? "invisible group-hover/names:visible" : "invisible group-hover/row:visible";

/**
 * Before a row's title on a touch screen, while rows are picked: there is no pointer to rest on
 * a row, and no room beside it for a thumb.
 */
export function TickInRow({ row }: { row: Page }) {
  const picked = use(RowsPicked);
  if (!picked?.isOn) return null;
  return (
    <span
      className="hidden shrink-0 items-center px-3.5 touch:flex"
      onClickCapture={upToHere(picked, row.id)}
    >
      <Tick picked={picked} row={row} />
    </span>
  );
}

/** Of a row in a list, which holds both: the tick beside it, and the one for a thumb. */
export function ListTick({ row }: { row: Page }) {
  const picked = use(RowsPicked);
  if (!picked) return null;
  return (
    <>
      <span
        data-tick-beside=""
        className={cn(
          besideRows,
          "absolute inset-y-0 -left-8 z-10 group-data-filled/row:-left-6 touch:hidden",
          !picked.isOn && underPointer("row"),
        )}
        onClickCapture={upToHere(picked, row.id)}
      >
        <Tick picked={picked} row={row} />
      </span>
      <TickInRow row={row} />
    </>
  );
}

/** Whether this row is one of those that are picked. */
export const useIsPicked = (rowId: string): boolean => use(RowsPicked)?.has(rowId) ?? false;
