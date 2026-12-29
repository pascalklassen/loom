// A View of a Database: its rows, as a table where there is room and as a list where
// there isn't, 50 at first, and New over them. It takes the View and never asks where
// that is kept, so that one in a Page's text can plug in too.

import {
  rowsIn,
  type Day,
  type Page,
  type Property,
  type RowValues,
  type View,
} from "@loom/contract";
import { shownIn } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePages } from "../pages/pages-query.ts";
import { makeRow, type OpenDatabase } from "./database-query.ts";
import { titleOf, type Naming } from "./new-row.tsx";
import { usePropertyPanel } from "./property-panel.tsx";
import { useShownRows } from "./shown-rows.ts";
import { useNarrow } from "./use-narrow.ts";
import { openValue, valueSpot, valuesTogether } from "./values/from-value-to-value.ts";
import { ViewList } from "./view-list.tsx";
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
}

export function ViewFrame({
  page,
  database,
  view,
  today,
  mayAdd,
}: {
  /** The Database's Page. */
  page: Page;
  database: OpenDatabase;
  view: View;
  today: Day;
  /** Whether it takes new rows. */
  mayAdd: boolean;
}) {
  const queryClient = useQueryClient();
  const { ref, narrow } = useNarrow();
  const pages = usePages();
  const all = useMemo(() => rowsIn(pages ?? [], page), [pages, page]);
  const most = useShownRows((state) => state.most[view.id]) ?? rowsAtOnce;
  const rows = all.slice(0, most);
  const properties = shownIn(database.setup, view);
  const panels = usePropertyPanel({
    databaseId: page.id,
    database,
    view,
    // A list has no place for it before a row has a value.
    onMade: ({ name }) => toast(`Every row has the Property “${name}” now.`),
  });
  const { naming, start } = useNaming((title) => makeRow(queryClient, page, title), properties[0]);
  // "Show more" goes once all rows show; then the first one it showed takes the focus.
  const firstNew = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = firstNew.current;
    firstNew.current = null;
    if (id && most >= all.length) titleOf(id)?.focus({ preventScroll: true });
  }, [most, all.length]);
  const more = Math.min(rowsAtOnce, all.length - most);

  const shown: ShownRows = {
    label: view.name,
    rows,
    properties,
    valuesOf: database.valuesOf,
    today,
    naming,
  };
  return (
    <div ref={ref} {...valuesTogether} className="flex flex-col">
      {(mayAdd || narrow) && (
        <div className="flex min-h-9 items-center pb-1.5">
          {/* A table has "+" after its last column; a list has no columns. */}
          {narrow && (
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2.5 touch:-ml-3.5"
              aria-expanded={panels.isOpen(null)}
              onClick={(event) => panels.open(null, event.currentTarget)}
            >
              <Plus />
              Add a Property
            </Button>
          )}
          {mayAdd && (
            <Button
              size="sm"
              className="ml-auto"
              aria-label="New row"
              {...newRowButton}
              onClick={start}
            >
              New
            </Button>
          )}
        </div>
      )}
      {narrow && panels.panel}
      {narrow ? (
        <ViewList {...shown} />
      ) : (
        <ViewTable {...shown} databaseId={page.id} database={database} view={view} />
      )}
      {all.length === 0 && !naming && (
        <p className={cn("py-3 text-row text-muted-foreground", !narrow && "px-2")}>No rows yet.</p>
      )}
      {more > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1.5 self-start"
          onClick={() => {
            firstNew.current = all[most]!.id;
            useShownRows.getState().show(view.id, most + rowsAtOnce);
          }}
        >
          Show {more} more
        </Button>
      )}
    </div>
  );
}

/**
 * The new row that gets its title: nothing is made before that is typed, so Esc
 * leaves nothing behind. `first` is the Property that Tab goes on to.
 */
function useNaming(
  make: (title: string) => Promise<Page | null>,
  first: Property | undefined,
): { naming: Naming | null; start: () => void } {
  const [naming, setNaming] = useState<{ title: string; making: boolean } | null>(null);
  /** The row that is there now, and what was pressed at its title's end. */
  const [made, setMade] = useState<{ id: string; by: "enter" | "tab" | null } | null>(null);
  useLayoutEffect(() => {
    if (!made) return;
    if (made.by === "enter") titleOf(made.id)?.focus();
    if (made.by === "tab") {
      if (first) openValue(valueSpot(made.id, first.id));
      else titleOf(made.id)?.focus();
    }
    setMade(null);
  }, [made, first]);
  return {
    start: () => setNaming({ title: "", making: false }),
    naming: naming && {
      ...naming,
      keep: (title, by) => {
        setNaming({ title, making: true });
        void make(title).then((row) => {
          if (!row) return setNaming({ title, making: false });
          // Another New may have been pressed meanwhile.
          setNaming((now) => (now?.making ? null : now));
          setMade({ id: row.id, by });
        });
      },
      cancel: () => {
        toNewRow();
        setNaming(null);
      },
    },
  };
}
