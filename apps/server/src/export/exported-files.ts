// What an export is made of, one file after the other, each made when it is asked for:
// a Markdown file for a Page, a CSV beside a Database's, and the pictures and files its
// text shows. Where they go, into a folder or a zip file, isn't known here.

import { open } from "node:fs/promises";
import { basename } from "node:path/posix";
import { setImmediate } from "node:timers/promises";
import { rowsIn, type Day, type FileNow, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { holdsValues, propertiesOf, titleNameOf } from "@loom/databases";
import { attachmentOf, fileLinksIn, type FileAttrs, type FileLinkIn } from "@loom/pages";
import { coverWritten, lineOf, markdownFile, type Leading } from "@loom/pages/written-out";
import type { Node } from "@tiptap/pm/model";
import type { Attachments } from "../attachments/attachments.ts";
import { filesOfRow } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import { filesNow, type FilesNow } from "../files/files-now.ts";
import { titleInWords } from "../pages/title-in-words.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { csvOf } from "./csv.ts";
import { fileNameFrom, Names } from "./file-names.ts";
import { addressFrom, filesFolder, type Layout } from "./layout.ts";
import { databasesIn, linkIn, pageWritten, type Around, type Worked } from "./page-written.ts";
import { valueToCount, type PageOf } from "./row-values.ts";

export interface ExportedFile {
  /** From the export's folder on, with `/` between its parts. */
  path: string;
  /** Text, or the bytes of an Attachment, which can be read more than once. */
  content: string | { read: () => AsyncIterable<Uint8Array> };
}

export interface ExportSource {
  /** As it was when the export began (`Database.asOfNow`). */
  db: Database;
  /** What a Page said then; null when Loom can't read it. */
  textOf: (pageId: string) => Node | null;
  /**
   * Every Page there was then but those in the Trash, also what isn't exported: a View
   * shows it, and a Formula can read its title.
   */
  pages: readonly Page[];
  layout: Layout;
  /** The day it began, which a View's filter and a Formula go by. */
  today: Day;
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
    /** Loom can't read the text of the Page with this title. */
    unread: (title: string) => void;
  };
}

/** For so long, over the whole export, git is asked where linked files are. */
const findsFilesForMs = 20_000;

export async function* exportedFiles(source: ExportSource): AsyncGenerator<ExportedFile> {
  const { db, layout, attachments, signal, told } = source;
  const names = new Names();
  /** Where each Attachment lies, by its id and its name; null for one that is missing. */
  const placed = new Map<string, string | null>();
  const filesOf = finder(source.fileNow, signal);
  const databaseOf = databasesIn(source);
  const said = (write: () => string): string => forThePerson(db, write);

  for (const { page, file, table, elsewhere } of layout.pages.values()) {
    // A Page is written in one go, so others get their turn between two.
    await setImmediate();
    signal.throwIfAborted();
    const doc = source.textOf(page.id);
    if (!doc) told.unread(said(() => titleInWords(page)));
    const cover = page.style?.cover?.of;
    const strip = cover?.type === "picture" ? [cover] : [];
    const ofRow = filesOfRow(db, page.id);
    for (const attached of [...strip, ...ofRow, ...(doc ? attachmentsOf(doc) : [])]) {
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
    const today = await filesOf(page, doc ? fileLinksIn(doc) : []);
    signal.throwIfAborted();

    const attachment = ({ id, name }: Pick<FileAttrs, "id" | "name">): string | null => {
      const path = placed.get(`${id} ${name}`);
      return path ? addressFrom(file, path) : null;
    };
    const around: Around = {
      files: today,
      addressOf: (to) => {
        const there = to.kind === "page" ? layout.pages.get(to.id) : undefined;
        return there ? addressFrom(file, there.file) : null;
      },
      attachment,
    };
    const link = linkIn(db, around);
    const pageOf: PageOf = (id) => link({ kind: "page", id });

    let sheet: Leading | null = null;
    if (table !== null) {
      const rows = rowsIn(source.pages, page);
      const content = forThePerson(db, () => spreadsheet(databaseOf(page.id)!, rows, pageOf));
      yield { path: table, content };
      sheet = { text: basename(table), address: addressFrom(file, table) };
    }
    const blocks = [
      ...strip.flatMap((each) => coverWritten(each, attachment(each))),
      ...pageWritten(source, databaseOf, { page, doc, sheet }, around),
    ];
    if (elsewhere.length > 0) {
      const inside = elsewhere.flatMap((each) => [", ", pageOf(each.id)]).slice(1);
      blocks.push(
        lineOf(
          said(() => t("server.exports.inside")),
          ...inside,
        ),
      );
    }
    yield { path: file, content: markdownFile(blocks) };
    told.pageDone();
  }
}

/** All rows with all they hold, in the order they were put in by hand. */
const spreadsheet = (database: Worked, rows: readonly Page[], pageOf: PageOf): string => {
  const properties = propertiesOf(database.setup).filter(holdsValues);
  return csvOf([
    [titleNameOf(database.setup), ...properties.map(({ name }) => name)],
    ...rows.map((row) => [
      titleInWords(row),
      ...properties.map((property) => valueToCount(property, database, row.id, pageOf)),
    ]),
  ]);
};

function attachmentsOf(doc: Node): FileAttrs[] {
  const found: FileAttrs[] = [];
  doc.descendants((node) => {
    const file = attachmentOf(node);
    if (file) found.push(file);
  });
  return found;
}

/** Says where linked files are today, until all the asking took too long or is over. */
function finder(fileNow: ExportSource["fileNow"], signal: AbortSignal) {
  let left = findsFilesForMs;
  return async (page: Page, links: readonly FileLinkIn[]): Promise<FilesNow> => {
    const began = performance.now();
    const found = await filesNow(links, (link) => fileNow(page, link), { forMs: left, signal });
    left -= performance.now() - began;
    return found;
  };
}
