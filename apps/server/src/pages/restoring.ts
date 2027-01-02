// Going back to a Version: the Page says again what it said then, by the smallest
// changes, as one Version more. It stays where it is, and so does what is inside it. How
// a Database is set up goes back as it would by hand (src/databases/restore-setup.ts), and
// so does what a row holds; what has no place any more is named.

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  partOf,
  stylePartNames,
  type Day,
  type LeftAlone,
  type OpenedVersion,
  type RestoreAsks,
} from "@loom/contract";
import { t } from "@loom/language";
import { emptyPage, readPage, stepsBetween } from "@loom/pages";
import type { Database } from "../db/database.ts";
import { restoreSetup, restoreValues } from "../databases/restore-setup.ts";
import { PageError } from "./page-error.ts";
import { eachOnce } from "./page-undo.ts";
import type { ChangedBy, Pages, TogetherPages } from "./pages.ts";

export interface Restored {
  /** Whether anything changed. */
  restored: boolean;
  /** What its rows would lose, where that is more than they may: then nothing changed. */
  asks: RestoreAsks[];
  /** What couldn't be brought back. */
  left: LeftAlone[];
  changes: number[];
}

/** Takes back all that a restore did so far, to ask first. */
class AsksFirst extends Error {
  readonly asks: RestoreAsks[];
  constructor(asks: RestoreAsks[]) {
    super("Some values don't fit");
    this.asks = asks;
  }
}

export class Restoring {
  readonly #db: Database;
  readonly #pages: Pages;
  readonly #today: () => Day;

  constructor({ db, pages, today }: { db: Database; pages: Pages; today: () => Day }) {
    this.#db = db;
    this.#pages = pages;
    this.#today = today;
  }

  restore(
    {
      pageId,
      versionId,
      emptying = {},
    }: {
      pageId: string;
      versionId: number;
      /** How many values of each Property may be empty then. */
      emptying?: Readonly<Record<string, number>>;
    },
    by: ChangedBy,
  ): Restored {
    const version = this.#pages.version(pageId, versionId);
    const page = this.#pages.find(pageId);
    if (!page) throw new PageError("conflict", () => t("refused.pages.inTrash"));
    const { at, content } = version;
    // In a turn of Claude's it is one of the turn's changes, and undone with them.
    const turn = by.turn ?? randomUUID();
    const made: ChangedBy = { ...by, turn, reason: { type: "restored", at } };
    try {
      return this.#pages.together(made, (pages) => {
        const left = [
          ...this.#restoreBody(pages, pageId, version, emptying),
          ...restoreValues(this.#db, pages, page, version, this.#today()),
        ];
        if (content.title !== page.title) pages.retitle(pageId, content.title);
        const icon = content.icon ?? null;
        if (icon !== page.icon) pages.setIcon(pageId, icon);
        for (const part of stylePartNames) {
          if (isDeepStrictEqual(content.style?.[part], page.style?.[part])) continue;
          pages.setStyle(pageId, partOf(content.style, part));
        }
        const changes = pages.changes();
        return { restored: changes.length > 0, asks: [], left: eachOnce(left), changes };
      });
    } catch (error) {
      if (!(error instanceof AsksFirst)) throw error;
      return { restored: false, asks: error.asks, left: [], changes: [] };
    }
  }

  /** The text, or how the Database is set up; and which of the two the Page has. */
  #restoreBody(
    pages: TogetherPages,
    pageId: string,
    { content: { doc, setup } }: OpenedVersion,
    emptying: Readonly<Record<string, number>>,
  ): LeftAlone[] {
    const isDatabase = this.#pages.find(pageId)!.database;
    const there = { type: "setup", of: "database", id: pageId, field: "there" } as const;
    // The restore is of this Page alone: what others have as well stays as it is there.
    const text = this.#pages.asSyncedNow(pageId, readPage(doc));
    if (isDatabase && !setup) {
      try {
        pages.setUp(pageId, { ...there, to: null });
      } catch (error) {
        if (!(error instanceof PageError)) throw error;
        // It has Properties, which would be lost.
        const had = text.eq(readPage(emptyPage()));
        return [{ what: "database" }, ...(had ? [] : [{ what: "text", words: "" } as const])];
      }
    }
    if (!isDatabase || !setup) pages.write(pageId, stepsBetween(this.#pages.read(pageId), text));
    if (!setup) return [];
    // Its Properties follow one by one, as far as they are still there.
    if (!isDatabase) pages.setUp(pageId, { ...there, to: { ...setup, properties: [] } });
    const today = this.#today();
    const { asks, left } = restoreSetup(this.#db, pages, pageId, setup, { emptying, today });
    if (asks.length > 0) throw new AsksFirst(asks);
    return left;
  }
}
