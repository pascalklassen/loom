// The format of a Page's document: its schema, and the steps that bring a
// document kept in an older format up to this one.
//
// A document is kept with the version of its format. One in an older format is
// migrated as the server starts, before the editor's code reads it, so nothing
// else ever meets an old one. To change what kept documents look like, add a
// migration at the end. Bring a numbered SQL migration that says
// `-- raises-write-floor` with it (apps/server/src/db/migrations): the server
// then backs the database up first, and an older Loom no longer writes to it.
// Never take one out: a Version keeps the format it was made in, and is brought
// up each time it is read. The single changes of the last 30 days are carried
// along once (apps/server/src/pages/page-history.ts).

import { getSchema, type JSONContent } from "@tiptap/core";
import type { Node, Schema } from "@tiptap/pm/model";
import { wordsOfAttachment } from "./attachment-blocks.ts";
import { pageBlocks } from "./blocks.ts";
import { embedIn } from "./embed-block.ts";
import { leafWords } from "./leaf-words.ts";
import type { NameOf } from "./links.ts";
import { withTabNames } from "./tab-blocks.ts";

/** A Page's document as it is kept and sent. */
export type PageDoc = JSONContent & { type: string };

/** Turns a document of one format into one of the next. */
export type PageMigration = (doc: PageDoc) => PageDoc;

/** From format 1 to 2, from 2 to 3, and so on. */
export const pageMigrations: readonly PageMigration[] = [];

/** The format this build writes, given its migrations. */
export const formatAfter = (migrations: readonly PageMigration[]): number => migrations.length + 1;

export const pageFormat = formatAfter(pageMigrations);

export const pageSchema: Schema = getSchema(pageBlocks);

/** The document of a new Page: one empty line. */
export const emptyPage = (): PageDoc => ({ type: "doc", content: [{ type: "paragraph" }] });

/**
 * What a Page, or a block of it, says, a line for each block with text; a picture or a
 * file by its caption and name, a website by its address, a tab by its name over what is in it.
 * `nameOf` says what a link shows.
 */
export function pageText(doc: Node, nameOf: NameOf): string {
  const named = withTabNames(doc);
  return named.textBetween(
    0,
    named.content.size,
    "\n",
    (node) => wordsOfAttachment(node) || embedIn(node)?.address || leafWords(node, nameOf),
  );
}

/** Brings a document from `format` up to the last of `migrations`, or to the format `to`. */
export function migratePage(
  doc: PageDoc,
  format: number,
  migrations: readonly PageMigration[] = pageMigrations,
  to: number = formatAfter(migrations),
): PageDoc {
  return migrations.slice(format - 1, to - 1).reduce((each, migrate) => migrate(each), doc);
}

/** The document as the editor holds it. Throws on one this build can't read. */
export function readPage(doc: unknown): Node {
  const node = pageSchema.nodeFromJSON(doc);
  node.check();
  return node;
}
