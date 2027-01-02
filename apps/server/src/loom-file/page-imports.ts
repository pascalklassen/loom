// Imports of Loom files: the Pages in one come back with all they had, as new ones with
// ids of their own (docs/adr/0028-a-loom-file-holds-pages-as-they-are-kept.md).
//
// A file arrives whole and is looked through before anyone is asked whether to import it,
// so that what is wrong with it shows before anything is made. Then its Attachments come
// in, which nobody sees and which go again by themselves, and then all its Pages in one
// transaction. It may be anybody's file: whatever is in it is checked as what a window
// sends is, and no id from it is taken over.

import { randomUUID } from "node:crypto";
import { mkdir, open, rm, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  directlyIn,
  pageStyle,
  type ArrivedFile,
  type Page,
  type PagePlace,
  type PagesImported,
  type PagesInto,
} from "@loom/contract";
import { t } from "@loom/language";
import { migratePage, pageFormat, readPage, syncedIn, type PageDoc } from "@loom/pages";
import type { z } from "zod";
import { writeUnfinished } from "../atomic-file.ts";
import type { Attachments } from "../attachments/attachments.ts";
import type { Database, Migration } from "../db/database.ts";
import { copiesOf, insideCopy, renamed, type IdsInCopy, type ToCopy } from "../pages/copy-page.ts";
import type { ChangedBy, NewPage, Pages } from "../pages/pages.ts";
import type { Projects } from "../projects/projects.ts";
import { putRepeats } from "../repeats/repeated-rows.ts";
import { SpokenError } from "../settings/spoken-error.ts";
import {
  attachmentName,
  filedPage,
  loomFileFormat,
  manifest,
  manifestHead,
  manifestName,
  pageName,
  type FiledPage,
  type Manifest,
} from "./loom-file.ts";
import { DamagedZipError, Unzip } from "./unzip.ts";

/** An import the server refuses, with a message fit to show the person. */
export class PageImportError extends SpokenError {
  override name = "PageImportError";
  readonly reason: "invalid" | "conflict" | "not-found";

  constructor(reason: PageImportError["reason"], say: () => string, options?: ErrorOptions) {
    super(say, options);
    this.reason = reason;
  }
}

/** The folder in Loom's own that files wait in until they are imported. */
export const arrivedDir = "imports";

/** The last migration without which a Loom would lose some of what is in a file it writes. */
export const neededToRead = (migrations: readonly Migration[]): string =>
  migrations.findLast(({ raisesWriteFloor }) => raisesWriteFloor)?.id ?? "";

export interface PageImportsOptions {
  db: Database;
  dataDir: string;
  now: () => number;
  /** The ids of this build's migrations. */
  migrations: readonly string[];
  pages: Pages;
  projects: Projects;
  attachments: Pick<Attachments, "begin" | "add">;
}

interface Waiting {
  path: string;
  /** Lets go of it when nobody did anything with it. */
  timer: NodeJS.Timeout;
  isRunning: boolean;
}

const waitsMs = 60 * 60_000;
/** No Page comes near it: a text that long couldn't be opened. */
const longestJson = 200 * 1024 * 1024;

export class PageImports {
  readonly #has: PageImportsOptions;
  readonly #waiting = new Map<string, Waiting>();
  readonly #dir: string;
  /** What another start left there is gone before the first file comes. */
  readonly #isClean: Promise<void>;

  constructor(has: PageImportsOptions) {
    this.#has = has;
    this.#dir = join(has.dataDir, arrivedDir);
    this.#isClean = rm(this.#dir, { recursive: true, force: true }).catch((error: unknown) =>
      console.error(`[import] ${this.#dir} can't be cleared:`, error),
    );
  }

  /** Takes in a file, and says what is in it. One that can't be imported is refused, and gone. */
  async arrive(bytes: AsyncIterable<Uint8Array>): Promise<ArrivedFile> {
    await this.#isClean;
    await mkdir(this.#dir, { recursive: true });
    const id = randomUUID();
    const path = join(this.#dir, id);
    try {
      await writeUnfinished(path, 0, bytes, Infinity);
      const about = await opened(path, async (zip) => {
        const found = await this.#manifestIn(zip);
        await readPages(zip, found);
        return found;
      });
      const timer = setTimeout(() => void this.letGo(id), waitsMs);
      timer.unref();
      this.#waiting.set(id, { path, timer, isRunning: false });
      return {
        id,
        name: about.name,
        madeAt: about.madeAt,
        pages: about.pages.length,
        projects: about.projects.map(({ name }) => name),
        instructed: about.projects.some(({ instructions }) => instructions !== null),
        missing: about.missing,
        elsewhere: about.outside
          .filter((page) => !this.#has.pages.find(page.id))
          .map(({ title }) => title),
      };
    } catch (error) {
      await rm(path, { force: true }).catch(() => {});
      throw error;
    }
  }

  async letGo(id: string): Promise<void> {
    const waiting = this.#waiting.get(id);
    if (!waiting || waiting.isRunning) return;
    clearTimeout(waiting.timer);
    this.#waiting.delete(id);
    await rm(waiting.path, { force: true }).catch((error: unknown) =>
      console.error(`[import] ${waiting.path} can't be removed:`, error),
    );
  }

  /** Makes the Pages of a file that arrived. It is gone then; when it fails it can be tried again. */
  async run({ id, into }: { id: string; into: PagesInto }, by: ChangedBy): Promise<PagesImported> {
    const waiting = this.#waiting.get(id);
    if (!waiting) throw new PageImportError("not-found", () => t("refused.pageImports.gone"));
    if (waiting.isRunning) {
      throw new PageImportError("conflict", () => t("refused.pageImports.runs"));
    }
    waiting.isRunning = true;
    let made: { imported: PagesImported; ids: readonly string[] };
    try {
      const { about, filed } = await opened(waiting.path, async (zip) => {
        const found = await this.#manifestIn(zip);
        const pages = await readPages(zip, found);
        await this.#takeAttachments(zip, found);
        return { about: found, filed: pages };
      });
      made = this.#make(about, filed, into, by);
      this.#leaveAsTheyAre(made.ids);
    } finally {
      waiting.isRunning = false;
    }
    await this.letGo(id);
    return made.imported;
  }

  /** What the file says is in it. Refuses what is no Loom file, and one of a newer Loom. */
  async #manifestIn(zip: Unzip): Promise<Manifest> {
    if (zip.sizeOf(manifestName) === null) throw noLoomFile();
    const said = parsed(await zip.text(manifestName, longestJson));
    const head = manifestHead.safeParse(said);
    if (!head.success) throw noLoomFile();
    const { format, needs } = head.data;
    const isNewer = needs !== "" && !this.#has.migrations.includes(needs);
    if (format > loomFileFormat || isNewer) throw fromNewerLoom();
    return checked(manifest, said);
  }

  async #takeAttachments(zip: Unzip, { attachments: held }: Manifest): Promise<void> {
    const { attachments } = this.#has;
    for (const { id } of held) {
      const name = attachmentName(id);
      const size = zip.sizeOf(name);
      if (size === null) throw damaged();
      // One that is here already is new again, so that it stays until its Page is there.
      if ((await attachments.begin(id, size)).here) continue;
      const added = await attachments.add(name, zip.read(name));
      if (added.id !== id) throw damaged();
    }
  }

  #make(
    about: Manifest,
    filed: readonly FiledPage[],
    into: PagesInto,
    by: ChangedBy,
  ): { imported: PagesImported; ids: readonly string[] } {
    const { db, pages, projects } = this.#has;
    const { copies, ids } = copiesOf(withOwnSynced(filed.map(toCopy)));
    return db.write((tx) => {
      const projectOf = new Map(
        "projects" in into
          ? about.projects.map(({ id, name, instructions }) => [
              id,
              projects.addWithoutRepository({ name, instructions }, this.#has.now()).id,
            ])
          : [],
      );
      const placeOf = ({ page }: FiledPage): PagePlace =>
        "place" in into
          ? page.template && !this.#takesTemplates(into.place)
            ? directlyIn(into.place.projectId)
            : into.place
          : directlyIn(projectOf.get(page.projectId)!);
      const left = new Set<string>();
      const tops: string[] = [];
      const changes = pages.together(by, (together) => {
        const positions = new Map<FiledPage, number>();
        if ("place" in into) {
          const onTop = filed.filter(({ page }) => page.parentId === null);
          for (const [, each] of Map.groupBy(onTop, (one) => placeOf(one).parentId)) {
            const at = together.onTop(placeOf(each[0]!), each.length);
            for (const [index, one] of each.entries()) positions.set(one, at[index]!);
          }
        }
        for (const [index, one] of filed.entries()) {
          const copy = copies[index]!;
          const { page } = one;
          const isOnTop = page.parentId === null;
          const place = isOnTop
            ? placeOf(one)
            : { ...directlyIn(page.projectId), parentId: copy.page.parentId };
          const carried =
            isOnTop && one.home
              ? pages.carriedTo(place.parentId, { from: one.home, held: copy.copied })
              : null;
          for (const name of carried?.left ?? []) left.add(name);
          const { id } = together.create({
            ...insideCopy(copy, place),
            ...place,
            ...(carried ? { copied: carried.copied } : {}),
            ...(positions.has(one) ? { position: positions.get(one)! } : {}),
            ...(one.dayProperty === null
              ? {}
              : { dayProperty: ids.get(one.dayProperty) ?? one.dayProperty }),
            // A Database has none.
            locked: page.locked && one.setup === null,
            createdAt: page.createdAt,
            updatedAt: page.updatedAt,
            from: null,
            asGiven: true,
          } satisfies NewPage);
          if (isOnTop) tops.push(id);
        }
        return together.changes();
      });
      for (const one of filed) this.#putBeside(tx, one, ids);
      return {
        imported: { pages: tops, projects: [...projectOf.values()], changes, left: [...left] },
        ids: copies.map(({ id }) => id),
      };
    });
  }

  /** Claude fills in nothing of what is empty in them, as it would in rows that are new. */
  #leaveAsTheyAre(ids: readonly string[]): void {
    this.#has.db.write((tx) =>
      tx.run(
        "DELETE FROM rows_to_fill WHERE page_id IN (SELECT value FROM json_each(?))",
        JSON.stringify(ids),
      ),
    );
  }

  /** What is kept of a Page beside what it says: what Loom and Claude did in it by themselves. */
  #putBeside(
    tx: Parameters<Parameters<Database["write"]>[0]>[0],
    { page, filled, lastIds, repeats }: FiledPage,
    ids: IdsInCopy,
  ): void {
    const id = ids.get(page.id)!;
    for (const { property, value, madeFrom } of filled) {
      tx.run(
        `INSERT OR REPLACE INTO filled_values (page_id, property_id, value, made_from)
         VALUES (?, ?, ?, ?)`,
        id,
        ids.get(property) ?? property,
        JSON.stringify(renamed(value, ids)),
        madeFrom,
      );
    }
    for (const [property, last] of Object.entries(lastIds)) {
      // One that isn't this file's would be another Database's.
      if (!ids.has(property)) continue;
      tx.run(
        `INSERT INTO last_ids (property_id, last) VALUES (?, ?)
         ON CONFLICT (property_id) DO UPDATE SET last = max(last, excluded.last)`,
        ids.get(property)!,
        last,
      );
    }
    putRepeats(tx, page.id, repeats, ids);
  }

  #takesTemplates({ parentId, workspaceId }: PagePlace): boolean {
    if (parentId === null) return workspaceId === null;
    return this.#has.pages.find(parentId)?.database === true;
  }

  async close(): Promise<void> {
    await Promise.all([...this.#waiting.keys()].map((id) => this.letGo(id)));
  }
}

const noLoomFile = () => new PageImportError("invalid", () => t("refused.pageImports.noLoomFile"));
const fromNewerLoom = () => new PageImportError("invalid", () => t("refused.pageImports.newer"));
const damaged = (cause?: unknown) =>
  new PageImportError("invalid", () => t("refused.pageImports.damaged"), { cause });

async function opened<T>(path: string, work: (zip: Unzip) => Promise<T>): Promise<T> {
  let file: FileHandle | undefined;
  try {
    file = await open(path, "r");
    const zip = await Unzip.of(file).catch((error: unknown) => {
      // A file of any other kind has no such end.
      throw error instanceof DamagedZipError ? noLoomFile() : error;
    });
    return await work(zip);
  } catch (error) {
    throw error instanceof DamagedZipError ? damaged(error) : error;
  } finally {
    await file?.close();
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw damaged(error);
  }
}

function checked<Schema extends z.ZodType>(schema: Schema, given: unknown): z.output<Schema> {
  const read = schema.safeParse(given);
  if (!read.success) throw damaged(read.error);
  return read.data;
}

/** All Pages of a file, their texts in this build's format. Refuses them unless all fit together. */
async function readPages(zip: Unzip, about: Manifest): Promise<FiledPage[]> {
  const projects = new Set(about.projects.map(({ id }) => id));
  const there = new Map<string, FiledPage>();
  const taken = new Set<string>();
  const take = (id: string) => {
    if (taken.has(id)) throw damaged();
    taken.add(id);
  };
  for (const id of about.pages) {
    const said = parsed(await zip.text(pageName(id), longestJson));
    const filed = checked(filedPage, said);
    const { page, setup, parts } = filed;
    const holder = page.parentId === null ? null : there.get(page.parentId);
    // Each comes after the one it is in, and a Template is a Database's or on top.
    const fits =
      page.id === id &&
      projects.has(page.projectId) &&
      holder !== undefined &&
      (!page.template || holder === null || holder.setup !== null);
    if (!fits) throw damaged();
    take(id);
    for (const each of [...parts, ...(setup ? [...setup.properties, ...setup.views] : [])]) {
      take(each.id);
    }
    if (filed.format > pageFormat) throw fromNewerLoom();
    there.set(id, {
      ...filed,
      page: { ...page, ...styleOf(said) },
      format: pageFormat,
      doc: readDoc(filed),
    });
  }
  return [...there.values()];
}

function readDoc({ doc, format }: Pick<FiledPage, "doc" | "format">): PageDoc {
  try {
    return readPage(migratePage(doc as PageDoc, format)).toJSON() as PageDoc;
  } catch (error) {
    throw damaged(error);
  }
}

/**
 * How a Page looks with its parts written as they were, where the check leaves nothing out:
 * whether a row still looks as its Template had it is told by that (`MadeWith`).
 */
function styleOf(said: unknown): Pick<Page, "style"> {
  const { style } = (said as { page: { style?: unknown } }).page;
  if (style === undefined) return {};
  const read = pageStyle.parse(style);
  return { style: isDeepStrictEqual(read, style) ? (style as typeof read) : read };
}

const toCopy = ({ page, doc, values, setup, parts }: FiledPage): ToCopy => {
  const { template, block, locked: _locked, ...its } = page;
  return {
    page: {
      ...its,
      workspaceId: null,
      database: setup !== null,
      ...(block ? { block } : {}),
      ...(template ? { template: page.id } : {}),
      linksTo: [],
    },
    doc: doc as PageDoc,
    values,
    setup,
    parts,
  };
};

/**
 * With synced blocks of their own, which say the same among themselves: those that stand in
 * the Pages here go their own way, or one side would get what the other says by now.
 */
function withOwnSynced(all: readonly ToCopy[]): ToCopy[] {
  const ids = new Map<string, string>();
  for (const { doc } of all) {
    for (const id of syncedIn(readPage(doc)).keys()) {
      if (!ids.has(id)) ids.set(id, randomUUID());
    }
  }
  return all.map((each) => ({ ...each, doc: renamed(each.doc, ids) }));
}
