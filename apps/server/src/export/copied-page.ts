// One Page as Markdown for the clipboard: "Copy as Markdown". It reads as its file in an
// export does. There is nothing beside it, so what an export leads to a file with leads
// into Loom here, by the whole address: a program that takes Markdown can open it, and
// pasted into a Page it is a link to the thing itself again.

import { attachmentUrl, linkAddressOf, type LinkTarget, type Page } from "@loom/contract";
import { markdownFile } from "@loom/pages/written-out";
import type { Node } from "@tiptap/pm/model";
import type { FilesNow } from "../files/files-now.ts";
import { databasesIn, pageWritten, type WritingSource } from "./page-written.ts";

export interface CopySource extends WritingSource {
  page: Page;
  /** Null when Loom can't read its text. */
  doc: Node | null;
  files: FilesNow;
  /** Where the window that asks has Loom, "http://localhost:4780". */
  origin: string;
  /** The Project of a Workspace that is there, null for any other. */
  projectOf: (workspaceId: string) => string | null;
}

export function copiedPage(source: CopySource): string {
  const { db, pages, page, doc, files, origin, projectOf } = source;
  const there = new Set(pages.map(({ id }) => id));
  /** Null for what opens nothing: it is in the Trash, or gone. */
  const pathOf = (to: LinkTarget): string | null => {
    switch (to.kind) {
      case "page":
        return there.has(to.id) ? linkAddressOf(to) : null;
      case "workspace": {
        const projectId = projectOf(to.id);
        return projectId && `/projects/${projectId}/workspaces/${to.id}`;
      }
      case "chat":
        return db.get("SELECT 1 FROM sessions WHERE id = ?", to.id) ? linkAddressOf(to) : null;
      case "file":
        return null;
    }
  };
  const whole = (path: string): string => new URL(path, origin).href;
  const blocks = pageWritten(
    source,
    databasesIn(source),
    { page, doc },
    {
      files,
      addressOf: (to) => {
        const path = pathOf(to);
        return path === null ? null : whole(path);
      },
      attachment: ({ id, name }) => whole(attachmentUrl(id, name)),
    },
  );
  return markdownFile(blocks);
}
