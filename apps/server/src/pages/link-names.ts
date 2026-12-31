// What the links in a Page's text show, as the database has it now: the title of what
// one leads to, in the Trash too, with the words of the block that is meant, and of a file its
// own name.

import { linkedFileName, pageTitle, partName, type LinkTarget } from "@loom/contract";
import type { Database } from "../db/database.ts";

const tables = { page: "pages", workspace: "workspaces", chat: "sessions" } as const;

/** Null for what was deleted for good, and its name with it. `titled` says what one without a title is called. */
export function linkNameIn(
  db: Pick<Database, "get">,
  to: LinkTarget,
  titled: (row: { title: string }) => string = pageTitle,
): string | null {
  if (to.kind === "file") return linkedFileName(to);
  const row = db.get<{ title: string }>(`SELECT title FROM ${tables[to.kind]} WHERE id = ?`, to.id);
  if (!row) return null;
  const part =
    to.kind === "page" && to.part !== undefined
      ? db.get<{ words: string }>(
          "SELECT words FROM page_parts WHERE id = ? AND page_id = ?",
          to.part,
          to.id,
        )
      : undefined;
  return partName(titled(row), part?.words ?? "");
}
