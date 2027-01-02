// "Import…": where what is in a file goes, be it the lines of a CSV file or the Pages of a
// Loom file. The shell shows the dialog, so every menu, Search, Settings and "New Database"
// open the same one.

import { directlyIn, insideOf, type Page, type PagePlace, type Project } from "@loom/contract";
import { t } from "@loom/language";
import { create } from "zustand";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { focusedNow } from "../workspaces/workspace-commands.ts";

export type ImportInto =
  /** `view` is the one the person looks at, where new Properties show. */
  | { databaseId: string; view?: string | undefined }
  /** A new Database, there, of a CSV file. */
  | { place: PagePlace }
  /** The same, or the Pages of a Loom file. */
  | { place: PagePlace; withPages: true }
  /** The Pages of a Loom file, in new Projects like those they were in. */
  | { projects: "new" };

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

/** "Import…" in the menu of a Page: what comes are rows in a Database, and Pages inside any other. */
export const importItem = (
  page: Page,
  { view, withheld = null }: { view?: () => string | undefined; withheld?: string | null } = {},
): TreeMenuItem => ({
  label: t("imports.item"),
  run: () =>
    askToImport(
      page.database
        ? { databaseId: page.id, view: view?.() }
        : { place: insideOf(page), withPages: true },
    ),
  withheld,
});

/** The same in the menu of a Project. */
export const importIntoProjectItem = ({ id }: Pick<Project, "id">): TreeMenuItem => ({
  label: t("imports.item"),
  run: () => askToImport({ place: directlyIn(id), withPages: true }),
});
