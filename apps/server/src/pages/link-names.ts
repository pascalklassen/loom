// What the links in a Page's text show, as the database has it now: the title of what
// one leads to, in the Trash too, and of a file its own name.

import { linkedFileName, pageTitle, type LinkTarget } from "@loom/contract";
import type { Database } from "../db/database.ts";

const tables = { page: "pages", workspace: "workspaces", chat: "sessions" } as const;

/** Null for what was deleted for good, and its name with it. */
export function linkNameIn(db: Pick<Database, "get">, to: LinkTarget): string | null {
  if (to.kind === "file") return linkedFileName(to);
  const row = db.get<{ title: string }>(`SELECT title FROM ${tables[to.kind]} WHERE id = ?`, to.id);
  return row ? pageTitle(row) : null;
}
