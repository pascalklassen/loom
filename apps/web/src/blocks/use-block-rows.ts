// The rows of a View as the Custom block that draws them is given them.

import type { BlockRows } from "@loom/blocks";
import { pageTitle, type Day, type Page, type RowColour } from "@loom/contract";
import { blockRows } from "@loom/databases";
import { t } from "@loom/language";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { OpenDatabase } from "../databases/database-query.ts";
import { usePages } from "../pages/pages-query.ts";
import { trashQuery } from "../trash/trash-query.ts";

/** Undefined while which rows fit isn't known. */
export function useBlockRows({
  setup,
  valuesOf,
  rows,
  colourOf,
  unsure,
  today,
  mayChange = false,
  mayAdd = false,
}: Pick<OpenDatabase, "setup" | "valuesOf"> & {
  rows: readonly Page[];
  colourOf: (rowId: string) => RowColour | null;
  unsure: boolean;
  today: Day;
  mayChange?: boolean;
  mayAdd?: boolean;
}): BlockRows | undefined {
  const pages = usePages();
  const { data: trash } = useQuery(trashQuery);
  const titles = useMemo(
    () =>
      new Map(
        [...(trash ?? []).flatMap((entry) => entry.pages), ...(pages ?? [])].map((page) => [
          page.id,
          pageTitle(page),
        ]),
      ),
    [pages, trash],
  );
  return useMemo(() => {
    if (unsure) return undefined;
    const titleOf = (id: string) => titles.get(id) ?? t("pages.link.deletedPage");
    return blockRows({ setup, rows, valuesOf, colourOf, titleOf, today, mayChange, mayAdd });
  }, [setup, rows, valuesOf, colourOf, titles, unsure, today, mayChange, mayAdd]);
}
