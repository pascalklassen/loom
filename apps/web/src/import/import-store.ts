// "Import…": which Database a CSV file is for, or where a new one goes. The shell shows the
// dialog, so every menu, Search and "New Database" open the same one.

import type { Page, PagePlace } from "@loom/contract";
import { t } from "@loom/language";
import { create } from "zustand";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { focusedNow } from "../workspaces/workspace-commands.ts";

export type ImportInto =
  /** `view` is the one the person looks at, where new Properties show. */
  | { databaseId: string; view?: string | undefined }
  /** A new Database, there. */
  | { place: PagePlace };

interface ImportState {
  open: boolean;
  into: ImportInto | null;
  /** Counts how often it was opened: each time it starts without a file. */
  times: number;
  /** What had the focus as it was asked for. */
  opener: HTMLElement | null;
}

export const useImport = create<ImportState>()(() => ({
  open: false,
  into: null,
  times: 0,
  opener: null,
}));

export const askToImport = (into: ImportInto): void =>
  useImport.setState(({ times }) => ({
    open: true,
    into,
    times: times + 1,
    opener: focusedNow(),
  }));

/** "Import…" in the menu of a Database. */
export const importItem = (
  { id }: Pick<Page, "id">,
  { view, withheld = null }: { view?: () => string | undefined; withheld?: string | null } = {},
): TreeMenuItem => ({
  label: t("imports.item"),
  run: () => askToImport({ databaseId: id, view: view?.() }),
  withheld,
});
