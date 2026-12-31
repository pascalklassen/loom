// Another title for a row, typed where the title stands in a table or a list: from the
// pencil beside it, with F2, or by "Rename" in the row's "…". Enter and leaving the field
// keep it, Tab keeps it and goes on, Esc leaves it as it was.

import { maxPageTitle, pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { createContext, use, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { renamePage } from "../pages/pages-query.ts";
import { titleOf } from "./new-row.tsx";
import { OnlyToRead } from "./only-to-read.ts";

interface Renames {
  /** The row whose title is typed now. */
  row: string | null;
  start: (rowId: string) => void;
  end: () => void;
}

/** Null where a row's title isn't changed in place. */
export const RowRenames = createContext<Renames | null>(null);

/** Around the rows of one View. */
export function RenamesRows({ children }: { children: ReactNode }) {
  const [row, setRow] = useState<string | null>(null);
  const renames = useMemo(() => ({ row, start: setRow, end: () => setRow(null) }), [row]);
  return <RowRenames value={use(OnlyToRead) ? null : renames}>{children}</RowRenames>;
}

export const useIsRenamed = (rowId: string): boolean => use(RowRenames)?.row === rowId;

/** Stands in a row (`group/row`), and shows while the pointer is on it. */
export function RenamePencil({ row }: { row: Page }) {
  const renames = use(RowRenames);
  if (!renames) return null;
  return (
    <span className="hidden group-hover/row:flex touch:hidden">
      <Button
        variant="ghost"
        size="icon-xs"
        // Not one more stop in each row: F2 on the title does the same.
        tabIndex={-1}
        aria-label={t("databases.view.renameRow", { row: pageTitle(row) })}
        title={t("databases.view.rename")}
        onClick={() => renames.start(row.id)}
      >
        <Pencil />
      </Button>
    </span>
  );
}

/** In place of the way to it. */
export function RowTitleField({ row }: { row: Page }) {
  const queryClient = useQueryClient();
  const { end } = use(RowRenames)!;
  /** What it was when the field opened: untouched, it may have changed since. */
  const [atFirst] = useState(row.title);
  // Enter keeps it, and so would the field as it goes.
  const over = useRef(false);
  const leave = (title: string | null) => {
    if (over.current) return;
    over.current = true;
    const next = title?.trim();
    if (next !== undefined && next !== atFirst) void renamePage(queryClient, row, next);
    end();
  };
  return (
    <Input
      variant="inPlace"
      autoFocus
      aria-label={t("databases.view.titleOf", { row: pageTitle(row) })}
      placeholder={t("common.untitled")}
      autoCapitalize="sentences"
      enterKeyHint="done"
      maxLength={maxPageTitle}
      defaultValue={atFirst}
      onFocus={(event) => event.target.select()}
      onBlur={(event) => leave(event.target.value)}
      onKeyDown={(event) => {
        // While a word is composed, Enter only takes it.
        if (event.nativeEvent.isComposing) return;
        if (!["Enter", "Escape", "Tab"].includes(event.key)) return;
        const { value } = event.currentTarget;
        // Tab goes on by itself, from the title.
        if (event.key !== "Tab") event.preventDefault();
        // Nothing else that Esc could close closes with it.
        event.stopPropagation();
        flushSync(() => leave(event.key === "Escape" ? null : value));
        titleOf(row.id)?.focus();
      }}
    />
  );
}
