// Pages written out as a Loom file: all that is kept of them but their history, and
// nothing from the Trash. Nothing in it is put into words: that is what the Markdown files
// of an export are for (exported-files.ts).

import { open } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import {
  isTemplate,
  pagesFromTheTop,
  type DatabaseSetup,
  type Page,
  type Project,
  type RowValues,
} from "@loom/contract";
import { isMirror, propertiesOf } from "@loom/databases";
import { emptyPage, pageFormat, type PageDoc } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { idsIn } from "../attachments/attachment-holders.ts";
import type { Attachments } from "../attachments/attachments.ts";
import { dailyDatabase } from "../daily-notes/daily-table.ts";
import { linkBehind, rowsLinking, setupOf, valuesOf } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import type { ExportedFile } from "../export/exported-files.ts";
import { uuidsIn, withoutTrash } from "../pages/copy-page.ts";
import { partsOf } from "../pages/page-parts.ts";
import { repeatsOf } from "../repeats/repeated-rows.ts";
import {
  attachmentName,
  loomFileFormat,
  manifestName,
  pageName,
  type FiledPage,
  type Manifest,
} from "./loom-file.ts";

export interface LoomFileSource {
  /** As it was when the export began (`Database.asOfNow`). */
  db: Database;
  /** What a Page said then; null when Loom can't read it. */
  textOf: (pageId: string) => Node | null;
  name: string;
  madeAt: number;
  /** The last migration older builds can't live with (`neededToRead`). */
  needs: string;
  projects: readonly Project[];
  /** Every Page there is, and those that go in. */
  all: readonly Page[];
  pages: readonly Page[];
  attachments: Pick<Attachments, "open">;
  signal: AbortSignal;
  told: { pageDone: () => void; missing: () => void; unread: (page: Page) => void };
}

export async function* loomFile(source: LoomFileSource): AsyncGenerator<ExportedFile> {
  const { db, attachments, signal, told } = source;
  const order = pagesFromTheTop(source.pages).map(({ page }) => page);
  const inFile = new Set(order.map(({ id }) => id));
  const known = new Map(source.all.map((page) => [page.id, page]));
  const filed = filedFrom(source, order, inFile);
  const held: Manifest["attachments"] = [];
  const looked = new Set<string>();
  const outside = new Map<string, string>();
  let missing = 0;

  for (const page of order) {
    // A Page is read in one go, so others get their turn between two.
    await setImmediate();
    signal.throwIfAborted();
    const { home, ...its } = filed(page);
    const text = JSON.stringify(its);
    for (const id of uuidsIn(text)) {
      const named = known.get(id);
      if (named && !inFile.has(id)) outside.set(id, named.title);
    }
    yield { path: pageName(page.id), content: JSON.stringify(home ? { ...its, home } : its) };
    for (const id of idsIn(text)) {
      // It may be any other long number that someone wrote down.
      if (looked.has(id) || !isAttachment(db, id)) continue;
      looked.add(id);
      const found = await attachments.open(id);
      const handle = found && (await open(found.path).catch(() => null));
      if (!handle) {
        missing += 1;
        told.missing();
        continue;
      }
      try {
        const read = () => handle.createReadStream({ start: 0, autoClose: false, signal });
        yield { path: attachmentName(id), content: { read } };
        held.push({ id, size: found.size });
      } finally {
        await handle.close();
      }
    }
    told.pageDone();
  }

  const used = new Set(order.map(({ projectId }) => projectId));
  const about: Manifest = {
    loom: "pages",
    format: loomFileFormat,
    needs: source.needs,
    name: source.name,
    madeAt: source.madeAt,
    projects: source.projects
      .filter(({ id }) => used.has(id))
      .map(({ id, name, instructions }) => ({ id, name, instructions })),
    pages: order.map(({ id }) => id),
    missing,
    attachments: held,
    outside: [...outside].map(([id, title]) => ({ id, title })),
  };
  yield { path: manifestName, content: JSON.stringify(about) };
}

const isAttachment = (db: Database, id: string): boolean =>
  db.get(
    `SELECT 1 WHERE EXISTS (SELECT 1 FROM attachments WHERE id = ?1)
       OR EXISTS (SELECT 1 FROM page_attachments WHERE attachment_id = ?1)`,
    id,
  ) !== undefined;

/** Says what of each Page goes in. */
function filedFrom(
  { db, textOf, told }: LoomFileSource,
  order: readonly Page[],
  inFile: ReadonlySet<string>,
): (page: Page) => FiledPage {
  const setups = new Map(
    order.flatMap(({ id, database }) => {
      const setup = database ? setupOf(db, id) : null;
      return setup ? [[id, setup] as const] : [];
    }),
  );
  const filedToo = new Set(
    [...setups.values()].flatMap((setup) => propertiesOf(setup).map(({ id }) => id)),
  );
  const daily = dailyDatabase(db);

  /**
   * What a row holds. The other side of a link holds nothing itself, so where the rows that
   * link aren't in the file, those are what it holds there.
   */
  const heldBy = (page: Page, setup: DatabaseSetup | undefined): RowValues => {
    const held = valuesOf(db, page.id);
    for (const property of setup ? propertiesOf(setup) : []) {
      if (!isMirror(property) || filedToo.has(property.mirrors!)) continue;
      const behind = linkBehind(db, page.parentId!, property);
      const rows = behind ? rowsLinking(db, behind, page) : [];
      if (rows.length > 0) held[property.id] = rows;
    }
    return held;
  };

  return (page) => {
    const { id, projectId, position, title, icon, wide, style, createdAt, updatedAt } = page;
    const isOnTop = page.parentId === null || !inFile.has(page.parentId);
    const setup = setups.get(id);
    const home = isOnTop && page.parentId !== null ? setupOf(db, page.parentId) : null;
    const text = textOf(id);
    if (!text) told.unread(page);
    return {
      page: {
        id,
        projectId,
        parentId: isOnTop ? null : page.parentId,
        position,
        title,
        icon,
        wide,
        ...(style ? { style } : {}),
        createdAt,
        updatedAt,
        template: isTemplate(page),
        block: page.block === true,
        locked: page.locked === true,
      },
      format: pageFormat,
      doc: (text?.toJSON() as PageDoc | undefined) ?? emptyPage(),
      parts: partsOf(db, id),
      values: isOnTop ? valuesOf(db, id) : heldBy(page, setups.get(page.parentId!)),
      ...(home ? { home: propertiesOf(home) } : {}),
      filled: db
        .all<{ property: string; value: string; madeFrom: string }>(
          `SELECT property_id AS property, value, made_from AS madeFrom FROM filled_values
           WHERE page_id = ?`,
          id,
        )
        .map((each) => ({ ...each, value: JSON.parse(each.value) as string | null })),
      setup: setup ? withoutTrash(setup, (each) => filedToo.has(each)) : null,
      lastIds: Object.fromEntries(
        db
          .all<{ id: string; last: number }>(
            `SELECT property_id AS id, last FROM last_ids
             JOIN properties ON properties.id = property_id WHERE database_id = ?`,
            id,
          )
          .filter((each) => filedToo.has(each.id))
          .map((each) => [each.id, each.last]),
      ),
      dayProperty: daily?.databaseId === id ? daily.dayProperty : null,
      // One that comes without its Database makes no rows.
      repeats: isTemplate(page) && !isOnTop ? repeatsOf(db, id) : [],
    };
  };
}
