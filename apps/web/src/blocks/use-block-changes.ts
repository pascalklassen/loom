// What a Custom block may change of the rows of its View, as the person's own act: one
// Ctrl+Z takes back what one press set (docs/adr/0016-a-custom-block-runs-in-a-locked-frame.md).

import type { BlockChange, BlockRows } from "@loom/blocks";
import { pageTitle, rowsIn, type Day, type Page } from "@loom/contract";
import { blockValues, readsElsewhere, type GivenValues } from "@loom/databases";
import { t } from "@loom/language";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { use, useMemo } from "react";
import { type OpenDatabase } from "../databases/database-query.ts";
import { setRows } from "../databases/row-changes.ts";
import { alongInWords, did } from "../databases/ways-back.ts";
import { OnlyToRead } from "../databases/only-to-read.ts";
import { usePages } from "../pages/pages-query.ts";
import { trashQuery } from "../trash/trash-query.ts";

/** Adds a row of this title with these values. */
export type AddRow = (title: string, values: GivenValues) => void;

export function useBlockChanges({
  page,
  database,
  block,
  addRow,
  today,
}: {
  /** The Database's Page. */
  page: Page;
  database: OpenDatabase;
  block: Page;
  addRow: AddRow | null;
  today: Day;
}) {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const isTold = useToldOfElsewhere(page, database);
  const mayChange = !onlyToRead && !isTold;
  const whyNot = (asked: BlockChange): string | null => {
    if (isTold) return t("blocks.otherProject");
    return asked.type === "add" && !addRow ? t("blocks.noNewRows") : null;
  };
  const changeWith =
    (given: BlockRows) =>
    (asked: BlockChange): string | null => {
      const { setup, valuesOf } = database;
      if (asked.type === "add") {
        const read = blockValues(setup, asked.values, { given, today });
        if ("trouble" in read) return read.trouble;
        addRow?.(asked.title.trim(), read.values);
        return null;
      }
      const shown = new Set(given.rows.map(({ id }) => id));
      const rows = [];
      for (const { id, values } of asked.rows) {
        if (!shown.has(id)) return "loom.set needs the id of one of its rows.";
        const read = blockValues(setup, values, { given, held: valuesOf(id), today });
        if ("trouble" in read) return read.trouble;
        if (Object.keys(read.values).length > 0) rows.push({ page: id, values: read.values });
      }
      if (rows.length === 0) return null;
      const failed = t("blocks.notChanged", { block: pageTitle(block) });
      void setRows(queryClient, page.id, rows, failed).then((answer) => {
        const along = alongInWords(answer?.along);
        if (answer && along) did(queryClient, along, answer.changes);
      });
      return null;
    };
  return {
    mayChange,
    mayAdd: mayChange && addRow !== null,
    whyNot,
    /** Undefined where rows are only read. */
    changeWith: onlyToRead ? undefined : changeWith,
  };
}

/** Whether the rows say anything out of another Project than their Database is in. */
function useToldOfElsewhere(page: Page, database: OpenDatabase): boolean {
  const pages = usePages();
  const { data: trash } = useQuery(trashQuery);
  return useMemo(() => {
    const all = pages ?? [];
    const elsewhere = new Set(
      [...(trash ?? []).flatMap((entry) => entry.pages), ...all]
        .filter(({ projectId }) => projectId !== page.projectId)
        .map(({ id }) => id),
    );
    if (elsewhere.size === 0) return false;
    const rows = rowsIn(all, page).map(({ id }) => id);
    return readsElsewhere(database, rows, (id) => elsewhere.has(id));
  }, [pages, trash, page, database]);
}
