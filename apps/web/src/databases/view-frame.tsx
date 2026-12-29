// A View of a Database: those of its rows that fit it, in its order, as a table where
// there is room and as a list where there isn't, 50 at first. Over them are Filter,
// Sort, "…" and New. It takes the View and the way to change it, and never asks where
// that is kept, so that one in a Page's text can plug in too.

import { rowsIn, type Day, type Page, type Property, type RowValues } from "@loom/contract";
import { conditionsOf, propertiesOf, rowsOf, shownIn, sortsOf, valuesOfNew } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Ellipsis, Plus } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePages } from "../pages/pages-query.ts";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { makeRow, type OpenDatabase } from "./database-query.ts";
import { titleOf, type Naming } from "./new-row.tsx";
import { usePropertyPanel } from "./property-panel.tsx";
import { useShownRows } from "./shown-rows.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { useNarrow } from "./use-narrow.ts";
import { useRowOrder, type RowOrder } from "./use-row-order.ts";
import { useStayingRow } from "./use-staying-row.ts";
import {
  openValue,
  valueSpot,
  valuesTogether,
  type TypedAhead,
} from "./values/from-value-to-value.ts";
import type { ViewHandle } from "./view-changes.ts";
import { ViewList } from "./view-list.tsx";
import { FilterButton, SortButton } from "./view-panels.tsx";
import type { ViewTabs } from "./view-pills.tsx";
import { ViewTable } from "./view-table.tsx";

/** How many rows show at first, and how many more each time. */
const rowsAtOnce = 50;

/** Marks New, where the caret goes on to from a Database's title. */
const newRowButton = { "data-new-row": "" };
export const toNewRow = () => document.querySelector<HTMLElement>("[data-new-row]")?.focus();

/** What a table and a list draw. */
export interface ShownRows {
  /** What it is called, for a screen reader. */
  label: string;
  rows: readonly Page[];
  /** The Properties the View shows, in its order. */
  properties: readonly Property[];
  valuesOf: (rowId: string) => RowValues;
  today: Day;
  /** The new row on top, while it gets its title. */
  naming: Naming | null;
  order: RowOrder;
}

export function ViewFrame({
  page,
  database,
  view,
  change,
  today,
  mayAdd,
  tabs,
}: ViewHandle & {
  /** The Database's Page. */
  page: Page;
  database: OpenDatabase;
  today: Day;
  /** Whether it takes new rows. */
  mayAdd: boolean;
  /** On the Database's own page: its Views, to go to another. */
  tabs?: ViewTabs;
}) {
  const queryClient = useQueryClient();
  const { ref, narrow } = useNarrow();
  const pages = usePages();
  const { setup, valuesOf, waits } = database;
  const all = useMemo(() => rowsIn(pages ?? [], page), [pages, page]);
  // Which rows fit isn't known while a Formula it asks for waits; how they are sorted can come later.
  const unsure = conditionsOf(setup, view).some(({ property }) => waits(property));
  const fitting = useMemo(() => {
    if (unsure) return [];
    const sorts = view.sorts.filter(({ property }) => !waits(property));
    return rowsOf(all, { setup, view: { ...view, sorts }, valuesOf, today });
  }, [all, setup, view, valuesOf, waits, unsure, today]);
  const slow = useAfter(unsure, spinnerAfterMs);
  const { rows: listed, stayOnTop, placed } = useStayingRow(fitting, all, view.id);
  const most = useShownRows((state) => state.most[view.id]) ?? rowsAtOnce;
  const rows = listed.slice(0, most);
  const order = useRowOrder({
    rows,
    next: listed[most]?.id ?? null,
    sorted: sortsOf(setup, view).length > 0,
    placed,
  });
  const properties = shownIn(setup, view);
  const panels = usePropertyPanel({
    databaseId: page.id,
    database,
    view,
    change,
    row: rows[0]?.id,
    // A list has no place for it before a row has a value.
    onMade: ({ name }) => toast(`Every row has the Property “${name}” now.`),
  });
  const more = useRef<HTMLButtonElement>(null);
  const { naming, start } = useNaming(async (title, by) => {
    const made = await makeRow(queryClient, page, title, valuesOfNew(setup, view, today));
    // Whoever left it for something else is at that.
    if (made && by) stayOnTop(made.id);
    return made;
  }, properties[0]);
  // "Show more" goes once all rows show; then the first one it showed takes the focus.
  const firstNew = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = firstNew.current;
    firstNew.current = null;
    if (id && most >= listed.length) titleOf(id)?.focus({ preventScroll: true });
  }, [most, listed.length]);
  const moreRows = Math.min(rowsAtOnce, listed.length - most);

  const filtered = conditionsOf(setup, view).length > 0;
  const working = slow && "Working out which rows fit this filter…";
  const noRows = unsure ? working : filtered ? "No row fits this filter." : "No rows yet.";

  const shown: ShownRows = { label: view.name, rows, properties, valuesOf, today, naming, order };
  return (
    <div ref={ref} className="flex flex-col">
      <div className="flex flex-wrap items-center gap-x-0.5 gap-y-1.5 pb-2.5">
        {tabs?.pills}
        <div className="ml-auto flex items-center gap-0.5">
          {/* The panel of a View that goes meanwhile isn't the next one's. */}
          <FilterButton key={`filter ${view.id}`} setup={setup} view={view} change={change} />
          <SortButton key={`sort ${view.id}`} setup={setup} view={view} change={change} />
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                ref={more}
                variant="ghost"
                size="icon-sm"
                aria-label={`More for the View ${view.name}`}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <TreeDropdownItems
              items={[
                { label: "Properties", run: () => panels.openList(more.current!) },
                ...(tabs?.items ?? []),
              ]}
            />
          </DropdownMenu>
          {mayAdd && (
            <Button
              size="sm"
              className="ml-1.5"
              aria-label="New row"
              {...newRowButton}
              onClick={start}
            >
              New
            </Button>
          )}
        </div>
      </div>
      {panels.panel}
      <div
        {...valuesTogether}
        {...(tabs && { role: "tabpanel", "aria-label": view.name })}
        className="flex flex-col"
      >
        {narrow ? (
          <ViewList {...shown} />
        ) : (
          <ViewTable
            key={view.id}
            {...shown}
            databaseId={page.id}
            database={database}
            view={view}
            change={change}
          />
        )}
        {listed.length === 0 && !naming && noRows && (
          <p className={cn("py-3 text-row text-muted-foreground", !narrow && "px-2")}>{noRows}</p>
        )}
        {/* A table has "+" after its last column; a list has no columns. */}
        {narrow && propertiesOf(setup).length === 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2.5 self-start touch:-ml-3.5"
            aria-expanded={panels.isOpen(null)}
            onClick={(event) => panels.open(null, event.currentTarget)}
          >
            <Plus />
            Add a Property
          </Button>
        )}
        {moreRows > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-1.5 self-start"
            onClick={() => {
              firstNew.current = listed[most]!.id;
              useShownRows.getState().show(view.id, most + rowsAtOnce);
            }}
          >
            Show {moreRows} more
          </Button>
        )}
      </div>
    </div>
  );
}

/** Whether its values are typed where they stand (`TypedValue`). */
const isTyped = ({ type }: Property) => type === "text" || type === "number" || type === "web";

/**
 * The new row that gets its title: nothing is made before that is typed, so Esc
 * leaves nothing behind. `first` is the Property that Tab goes on to.
 */
function useNaming(
  make: (title: string, by: "enter" | "tab" | null) => Promise<Page | null>,
  first: Property | undefined,
): { naming: Naming | null; start: () => void } {
  const [naming, setNaming] = useState<{
    title: string;
    making: boolean;
    goesOn?: boolean;
  } | null>(null);
  /** What was typed for its first value before it was there. */
  const already = useRef<TypedAhead | null>(null);
  /** The row that is there now, and what was pressed at its title's end. */
  const [made, setMade] = useState<{ id: string; by: "enter" | "tab" | null } | null>(null);
  useLayoutEffect(() => {
    if (!made) return;
    if (made.by === "enter") titleOf(made.id)?.focus();
    if (made.by === "tab") {
      if (first) openValue(valueSpot(made.id, first.id), already.current);
      else titleOf(made.id)?.focus();
    }
    setMade(null);
  }, [made, first]);
  return {
    start: () => setNaming({ title: "", making: false }),
    naming: naming && {
      ...naming,
      keep: (title, by) => {
        already.current = null;
        setNaming({
          title,
          making: true,
          goesOn: by === "tab" && first !== undefined && isTyped(first),
        });
        void make(title, by).then((row) => {
          if (!row) return setNaming({ title, making: false });
          // Another New may have been pressed meanwhile.
          setNaming((now) => (now?.making ? null : now));
          setMade({ id: row.id, by });
        });
      },
      ...(naming.goesOn
        ? {
            onWith: (typed: TypedAhead) => {
              already.current = typed;
            },
          }
        : {}),
      cancel: () => {
        toNewRow();
        setNaming(null);
      },
    },
  };
}
