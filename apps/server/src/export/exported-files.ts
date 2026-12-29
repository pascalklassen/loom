// What an export is made of, one file after the other, each made when it is asked for:
// a Markdown file for a Page, a CSV beside a Database's, and the pictures and files its
// text shows. Where they go, into a folder or a zip file, isn't known here.

import { open } from "node:fs/promises";
import { basename } from "node:path/posix";
import { setImmediate } from "node:timers/promises";
import {
  deletedName,
  linesInWords,
  pageTitle,
  type DatabaseSetup,
  type FileNow,
  type LinkedFile,
  type LinkTarget,
  type Page,
  type RowValues,
  type View,
} from "@loom/contract";
import { propertiesOf, shownIn } from "@loom/databases";
import { attachmentOf, fileLinksIn, type FileAttrs, type FileLinkIn } from "@loom/pages";
import {
  lineOf,
  listOf,
  markdownFile,
  tableOf,
  title,
  writtenOut,
  type Block,
  type Leading,
} from "@loom/pages/written-out";
import type { Node } from "@tiptap/pm/model";
import type { Attachments } from "../attachments/attachments.ts";
import { setupOf, valuesOf, valuesOfRows } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import { linkNameIn } from "../pages/link-names.ts";
import { csvOf } from "./csv.ts";
import { fileNameFrom, Names } from "./file-names.ts";
import { addressFrom, filesFolder, type Layout } from "./layout.ts";
import { valueToCount, valueToRead } from "./row-values.ts";

export interface ExportedFile {
  /** From the export's folder on, with `/` between its parts. */
  path: string;
  /** Text, or the bytes of an Attachment, which can be read more than once. */
  content: string | { read: () => AsyncIterable<Uint8Array> };
}

export interface ExportSource {
  /** As it was when the export began (`Database.asOfNow`). */
  db: Database;
  /** What a Page said then. */
  textOf: (pageId: string) => Node;
  layout: Layout;
  attachments: Pick<Attachments, "open">;
  /** Where a file is today that a text of this Page links to; null when that can't be known. */
  fileNow: (page: Page, link: FileLinkIn) => Promise<FileNow> | null;
  /** Once it is aborted, no other file comes. */
  signal: AbortSignal;
  told: {
    /** All that belongs to one more Page has come. */
    pageDone: () => void;
    /** Loom doesn't have this Attachment any more. */
    missing: () => void;
  };
}

/** For so long, over the whole export, git is asked where linked files are. */
const findsFilesForMs = 20_000;

export async function* exportedFiles(source: ExportSource): AsyncGenerator<ExportedFile> {
  const { db, layout, attachments, signal, told } = source;
  const names = new Names();
  /** Where each Attachment lies, by its id and its name; null for one that is missing. */
  const placed = new Map<string, string | null>();
  const filesNow = finder(source.fileNow, signal);

  for (const { page, file, table, elsewhere } of layout.pages.values()) {
    // A Page is written in one go, so others get their turn between two.
    await setImmediate();
    signal.throwIfAborted();
    const doc = source.textOf(page.id);
    for (const attached of attachmentsOf(doc)) {
      const which = `${attached.id} ${attached.name}`;
      if (placed.has(which)) continue;
      const found = await attachments.open(attached.id);
      const handle = found && (await open(found.path).catch(() => null));
      if (!handle) {
        placed.set(which, null);
        told.missing();
        continue;
      }
      try {
        const { base, ending } = fileNameFrom(attached.name);
        const path = `${filesFolder}/${names.take(base, [ending])}${ending}`;
        placed.set(which, path);
        const read = () => handle.createReadStream({ start: 0, autoClose: false, signal });
        yield { path, content: { read } };
      } finally {
        await handle.close();
      }
    }
    const today = await filesNow(page, fileLinksIn(doc));
    signal.throwIfAborted();

    const toPage = (to: Page): Leading => {
      const there = layout.pages.get(to.id);
      return { text: pageTitle(to), address: there ? addressFrom(file, there.file) : null };
    };
    const link = (to: LinkTarget, words: string | null): Leading => {
      if (to.kind === "file") {
        const { path, lines } = today.get(linkKey(to, words)) ?? to;
        return { text: path + (lines ? `:${linesInWords(lines)}` : ""), address: null };
      }
      const there = to.kind === "page" ? layout.pages.get(to.id) : undefined;
      if (there) return toPage(there.page);
      return { text: linkNameIn(db, to) ?? deletedName[to.kind], address: null };
    };
    const attachment = ({ id, name }: FileAttrs): string | null => {
      const path = placed.get(`${id} ${name}`);
      return path ? addressFrom(file, path) : null;
    };

    const icon = page.icon === null ? "" : `${page.icon} `;
    const blocks: Block[] = [title(icon + pageTitle(page))];
    const around = page.parentId === null ? null : setupOf(db, page.parentId);
    if (around) blocks.push(...propertiesWritten(around, valuesOf(db, page.id)));
    if (table !== null) {
      const setup = setupOf(db, page.id)!;
      const values = new Map(valuesOfRows(db, page.id).map((row) => [row.page, row.values]));
      const rows = [...layout.pages.values()].flatMap(({ page: row }) =>
        row.parentId === page.id ? [{ row, values: values.get(row.id) ?? {} }] : [],
      );
      yield { path: table, content: spreadsheet(setup, rows) };
      blocks.push(
        lineOf("For a spreadsheet: ", { text: basename(table), address: addressFrom(file, table) }),
        ...setup.views.flatMap((view) => [
          ...(setup.views.length > 1 ? [title(view.name, 2)] : []),
          viewWritten(view, { setup, rows, toPage }),
        ]),
      );
    }
    blocks.push(...writtenOut(doc, { link, attachment }));
    if (elsewhere.length > 0) {
      const inside = elsewhere.flatMap((each) => [", ", toPage(each)]).slice(1);
      blocks.push(lineOf("Pages inside: ", ...inside));
    }
    yield { path: file, content: markdownFile(blocks) };
    told.pageDone();
  }
}

/** A row, and what it holds. */
interface Row {
  row: Page;
  values: RowValues;
}

/** The Properties of a row that aren't empty, under its title. */
function propertiesWritten(setup: DatabaseSetup, values: RowValues): Block[] {
  const facts = propertiesOf(setup).flatMap((property) => {
    const value = valueToRead(property, values);
    return value.length > 0 ? [{ name: property.name, value }] : [];
  });
  return facts.length > 0 ? [listOf(facts)] : [];
}

/** All rows with all they hold, in the order they were put in by hand. */
const spreadsheet = (setup: DatabaseSetup, rows: readonly Row[]): string => {
  const properties = propertiesOf(setup);
  return csvOf([
    ["Title", ...properties.map(({ name }) => name)],
    ...rows.map(({ row, values }) => [
      pageTitle(row),
      ...properties.map((property) => valueToCount(property, values)),
    ]),
  ]);
};

/**
 * A View as the table of its rows, whichever way it shows them in Loom. Which rows
 * those are, and their order, is for this function to say: all of them by hand, until
 * Views have filters and sorting (#90). A View in a Page's text (#92) comes here too,
 * from its case in `writtenOut`.
 */
function viewWritten(
  view: Pick<View, "shown">,
  {
    setup,
    rows,
    toPage,
  }: { setup: DatabaseSetup; rows: readonly Row[]; toPage: (row: Page) => Leading },
): Block {
  if (rows.length === 0) return lineOf("No rows.");
  const shown = shownIn(setup, view);
  return tableOf(
    ["Title", ...shown.map(({ name }) => name)],
    rows.map(({ row, values }) => [
      [toPage(row)],
      ...shown.map((property) => valueToRead(property, values)),
    ]),
  );
}

function attachmentsOf(doc: Node): FileAttrs[] {
  const found: FileAttrs[] = [];
  doc.descendants((node) => {
    const file = attachmentOf(node);
    if (file) found.push(file);
  });
  return found;
}

const linkKey = (to: LinkedFile, words: string | null): string => JSON.stringify([to, words]);

/** Says where linked files are today, until all the asking took too long or is over. */
function finder(fileNow: ExportSource["fileNow"], signal: AbortSignal) {
  let left = findsFilesForMs;
  return async (page: Page, links: readonly FileLinkIn[]) => {
    const found = new Map<string, Pick<LinkedFile, "path" | "lines">>();
    if (links.length === 0 || left <= 0) return found;
    const began = performance.now();
    const asked = links.map(async (link) => {
      const file = await fileNow(page, link);
      if (file?.state === "there") found.set(linkKey(link.to, link.words), file);
    });
    const enough = Promise.withResolvers<void>();
    const timer = setTimeout(enough.resolve, left);
    const stop = () => enough.resolve();
    signal.addEventListener("abort", stop);
    try {
      signal.throwIfAborted();
      await Promise.race([Promise.all(asked), enough.promise]);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
    left -= performance.now() - began;
    // What is found later than this comes too late.
    return new Map(found);
  };
}
