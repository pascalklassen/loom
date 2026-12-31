// The blocks that links lead to, kept beside the text that has them
// (docs/adr/0022-links-to-a-block-are-kept-beside-the-text.md).

import { randomUUID } from "node:crypto";
import type { PagePart, PartPlace } from "@loom/contract";
import { blockAt, findPart, followPart, pageSchema, wordsOfPart, type NameOf } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { Mapping, Step } from "@tiptap/pm/transform";
import type { Database, WriteTransaction } from "../db/database.ts";
import { linkNameIn } from "./link-names.ts";

/** One as it is kept; without a place it is gone, and `words` is what it said last. */
export interface KeptPart {
  id: string;
  at: number | null;
  words: string;
}

/** What `pages` lists of a Page's parts, as JSON; null where it has none. */
export const partsOfPage = `(SELECT json_group_array(json_object('id', id, 'at', at, 'words', words) ORDER BY id)
  FROM page_parts WHERE page_id = pages.id HAVING count(*) > 0)`;

export function partsFrom(json: string | null): { parts?: PagePart[] } {
  if (json === null) return {};
  const parts = JSON.parse(json) as KeptPart[];
  return {
    parts: parts.map(({ id, at, words }) => ({
      id,
      words,
      ...(at === null ? { gone: true } : {}),
    })),
  };
}

export const partsOf = (db: Pick<Database, "all">, pageId: string): KeptPart[] =>
  db.all<KeptPart>("SELECT id, at, words FROM page_parts WHERE page_id = ?", pageId);

/** Gives a Page that has just been made as a copy what links in the copy lead to. */
export function putParts(tx: WriteTransaction, pageId: string, parts: readonly KeptPart[]): void {
  for (const { id, at, words } of parts) {
    tx.run(
      "INSERT INTO page_parts (id, page_id, at, words) VALUES (?, ?, ?, ?)",
      id,
      pageId,
      at,
      words,
    );
  }
}

/** The id of the block told by `place`, a new one where it has none yet; null when it isn't there. */
export function namePart(
  tx: WriteTransaction,
  pageId: string,
  doc: Node,
  place: PartPlace,
): string | null {
  const nameOf = namesIn(tx);
  // The window may call what a link in it leads to by another name.
  const at = findPart(doc, place, nameOf) ?? (blockAt(doc, place.at) && place.at);
  if (at === null) return null;
  const known = partsOf(tx, pageId).find((part) => part.at === at);
  if (known) return known.id;
  const id = randomUUID();
  putParts(tx, pageId, [{ id, at, words: wordsOfPart(doc.nodeAt(at)!, nameOf) }]);
  return id;
}

/** Follows them through a change of the text, which is `doc` now. */
export function movedParts(
  tx: WriteTransaction,
  pageId: string,
  doc: Node,
  steps: readonly unknown[],
): void {
  const parts = partsOf(tx, pageId);
  if (parts.length === 0) return;
  const mapping = new Mapping(steps.map((step) => Step.fromJSON(pageSchema, step).getMap()));
  const nameOf = namesIn(tx);
  for (const { id, at, words } of parts) {
    const now = followed(doc, { at, words }, mapping, nameOf);
    if (now.at === at && now.words === words) continue;
    tx.run("UPDATE page_parts SET at = ?, words = ? WHERE id = ?", now.at, now.words, id);
  }
}

function followed(
  doc: Node,
  { at, words }: Omit<KeptPart, "id">,
  mapping: Mapping,
  nameOf: NameOf,
): Omit<KeptPart, "id"> {
  if (at !== null) return followPart(doc, { at, words }, mapping, nameOf) ?? { at: null, words };
  // It may be back, by an Undo or an old Version.
  return { at: findPart(doc, { at: 0, words }, nameOf), words };
}

/** What a link in such a block shows; "" for one to what is gone for good. */
const namesIn =
  (db: Pick<Database, "get">): NameOf =>
  (to) =>
    linkNameIn(db, to) ?? "";
