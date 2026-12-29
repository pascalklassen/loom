// Undo of a Session's turn: takes back what its agent changed in Pages, all of
// it or in some of the Pages, and does it again (docs/adr/0008-pages-live-in-looms-database.md).
// Nothing anyone else did since is touched; what has to stay for it is named.
//
// Here is decided whether a Page is there at all: one the turn made goes into
// the Trash, one it deleted comes out of it. What changed in a Page is taken
// back where Pages are kept (`takeBack`, src/pages/page-undo.ts), so what a Page
// gains there (a row's values, a Database's Properties: #87) is undone from here
// as it is. Every Undo and Redo is a turn of its own, by the person, and a Redo is
// the Undo of the last one.

import { randomUUID } from "node:crypto";
import {
  keptWholeSince,
  pagesUnder,
  rowsIn,
  type LeftAlone,
  type UndonePage,
} from "@loom/contract";
import type { Database } from "../db/database.ts";
import type { ChangedBy, Pages } from "../pages/pages.ts";
import type { Sessions } from "../sessions/sessions.ts";
import type { KnownPages } from "../tools/known-pages.ts";
import type { Trash } from "../trash/trash.ts";

/** A request the server refuses, with a message fit to show the person. */
export class TurnUndoError extends Error {
  readonly reason: "not-found" | "conflict";

  constructor(reason: TurnUndoError["reason"], message: string) {
    super(message);
    this.name = "TurnUndoError";
    this.reason = reason;
  }
}

export interface TurnUndoOptions {
  db: Database;
  pages: Pages;
  trash: Trash;
  sessions: Pick<Sessions, "isInTurn" | "undid">;
  known: KnownPages;
  now: () => number;
}

export interface UndoAsked {
  sessionId: string;
  turn: string;
  /** Only these Pages; every one the turn changed when absent. */
  pageIds?: readonly string[] | undefined;
  /** Does again what was undone. */
  again: boolean;
}

/** What a turn did to a Page, and what became of it by Undo and Redo. */
interface Did {
  made: boolean;
  /** Whether it changed how the Page is set up as a Database. */
  setUp: boolean;
  deleted: boolean;
  undone: boolean;
  /** The turns of its Undos and Redos, in order. */
  undos: string[];
  /** The Page's newest change after the last of them. */
  changeId: number;
}

interface UndoRow {
  page_id: string;
  turn_at: number;
  undone: number;
  undos: string;
  deleted: number;
  change_id: number;
}

export class TurnUndo {
  readonly #options: TurnUndoOptions;

  constructor(options: TurnUndoOptions) {
    this.#options = options;
  }

  /**
   * Takes back what the turn did in these Pages, or does it again: all of it at
   * once. Answers with every Page it was about, those that go with them included.
   */
  take(asked: UndoAsked, { by, client }: Pick<ChangedBy, "by" | "client">): UndonePage[] {
    const { db, sessions, known } = this.#options;
    const { sessionId, turn, again } = asked;
    const undo = randomUUID();
    const reason = { type: "undid", sessionId, again } as const;
    const pages = db.write(() => this.#take(asked, { by, client, turn: undo, reason }, undo));
    for (const { id } of pages) known.forget(id);
    if (pages.length > 0) sessions.undid(sessionId, turn, pages);
    return pages;
  }

  #take({ sessionId, turn, pageIds, again }: UndoAsked, by: ChangedBy, undo: string): UndonePage[] {
    const { pages, trash } = this.#options;
    const { did, at } = this.#didIn(sessionId, turn);
    const about = this.#withThoseAlong(pageIds ?? [...did.keys()], did, again, turn);
    /** Those that are to be there afterwards. The others are to be in the Trash. */
    const stays = (id: string) => (again ? !did.get(id)!.deleted : !did.get(id)!.made);
    const allTurns = (id: string) => new Set([turn, ...did.get(id)!.undos, undo]);
    const left = new Map<string, LeftAlone[]>(about.map((id) => [id, []]));

    for (const id of about.filter(stays)) {
      const entry = trash.entryOf(id);
      if (!entry) continue;
      if (entry.turn !== null && allTurns(id).has(entry.turn)) trash.restore(entry.id, by);
      else left.get(id)!.push({ what: "trash" });
    }

    // Of a Page the turn made, nothing is taken back but the Page itself.
    const there = about.filter((id) => !trash.entryOf(id) && (again || !did.get(id)!.made));
    const turns = there.map((id) => {
      const last = did.get(id)!.undos.slice(-1);
      return [id, again ? new Set(last) : allTurns(id)] as const;
    });
    // Taking a value away took it from rows that weren't undone themselves.
    const along = there
      .filter((id) => again && did.get(id)!.setUp)
      .flatMap((id) => did.get(id)!.undos.slice(-1))
      .flatMap((last) =>
        pages
          .changedBy(last)
          .filter((id) => !did.get(id)?.undos.includes(last) && !trash.entryOf(id))
          .map((id) => [id, new Set([last])] as const),
      );
    const all = new Map([...along, ...turns]);
    const leftIn = pages.together(by, (together) => together.takeBack({ turns: all }));
    for (const [id, stayed] of leftIn) left.get(id)?.push(...stayed);

    const going = this.#going(
      about.filter((id) => !stays(id) && !trash.entryOf(id)),
      (id) => pages.othersWrote(id, allTurns(id), again ? did.get(id)!.changeId : 0),
    );
    for (const [id, stayed] of going.left) left.get(id)!.push(stayed);
    if (going.pages.length > 0) trash.removePages(going.pages, { by: by.by, turn: undo });

    const titles = new Map(this.#titles());
    return about.map((id) => {
      this.#keep({ turn, at }, id, { ...did.get(id)!, undone: !again }, undo);
      const isGone = trash.entryOf(id) !== undefined;
      // Where one stood that is in the Trash now is of no interest.
      const stayed = left.get(id)!.filter(({ what }) => !isGone || what === "trash");
      return { id, title: titles.get(id) ?? "", undone: !again, left: stayed };
    });
  }

  /** What the turn did to each Page that is still kept, in its order, and when it began to. */
  #didIn(sessionId: string, turn: string): { did: Map<string, Did>; at: number } {
    const { db, pages, trash, sessions, now } = this.#options;
    if (sessions.isInTurn(sessionId, turn)) {
      throw new TurnUndoError("conflict", "Claude is still at work in this turn.");
    }
    const changed = pages.changedInTurn(sessionId, turn);
    const deleted = trash.deletedInTurn(sessionId, turn);
    const undone = new Map(
      db
        .all<UndoRow>("SELECT * FROM turn_undos WHERE turn = ?", turn)
        .map((row) => [row.page_id, row]),
    );
    const at = Math.min(
      ...[...changed, ...deleted].map((each) => each.at),
      ...[...undone.values()].map((row) => row.turn_at),
    );
    if (at < keptWholeSince(now())) {
      throw new TurnUndoError("conflict", "This was more than 30 days ago, so it can't be undone.");
    }
    const did = new Map<string, Did>();
    const add = (pageId: string, what: Pick<Did, "made" | "setUp" | "deleted">) => {
      const row = undone.get(pageId);
      did.set(pageId, {
        made: what.made,
        setUp: what.setUp,
        deleted: what.deleted || row?.deleted === 1,
        undone: row?.undone === 1,
        undos: row ? (JSON.parse(row.undos) as string[]) : [],
        changeId: row?.change_id ?? 0,
      });
    };
    for (const { pageId, made, setUp } of changed) add(pageId, { made, setUp, deleted: false });
    for (const id of deleted.flatMap(({ pageIds }) => pageIds)) {
      const { made = false, setUp = false } = did.get(id) ?? {};
      add(id, { made, setUp, deleted: true });
    }
    for (const id of undone.keys()) {
      if (!did.has(id)) add(id, { made: false, setUp: false, deleted: false });
    }
    if (did.size === 0) {
      throw new TurnUndoError("not-found", "Nothing that this turn changed in Pages is left.");
    }
    return { did, at };
  }

  /**
   * The Pages asked about, of those that aren't undone (or done again) already,
   * with those that can't stay behind: a Page goes into the Trash with what is
   * inside it, and comes back with all that went along. A Database's rows hold
   * what its setup lets them, so what the turn did to them goes with the setup.
   */
  #withThoseAlong(
    asked: readonly string[],
    did: ReadonlyMap<string, Did>,
    again: boolean,
    turn: string,
  ): string[] {
    const { pages, trash } = this.#options;
    const removed = pages.removed();
    const list = pages.list();
    const about = new Set<string>();
    const add = (id: string) => {
      const what = did.get(id);
      if (!what || what.undone !== again || about.has(id)) return;
      about.add(id);
      const entry = trash.entryOf(id);
      if (entry?.turn && [turn, ...what.undos].includes(entry.turn)) {
        for (const along of removed.get(entry.id) ?? []) add(along.id);
      } else if (!entry && (again ? what.deleted : what.made)) {
        for (const { id: inside } of pagesUnder(list, id)) {
          if (again ? did.get(inside)?.deleted : did.get(inside)?.made) add(inside);
        }
      } else if (!entry && what.setUp) {
        for (const row of rowsIn(list, { id })) {
          const { made = true, deleted = true } = did.get(row.id) ?? {};
          if (!made && !deleted) add(row.id);
        }
      }
    };
    for (const id of asked) add(id);
    // In the turn's order, whichever was asked for first.
    return [...did.keys()].filter((id) => about.has(id));
  }

  /** Which of these Pages can go into the Trash: none that someone wrote in, or that holds one that stays. */
  #going(
    ids: readonly string[],
    othersWrote: (id: string) => boolean,
  ): { pages: string[]; left: [string, LeftAlone][] } {
    const list = this.#options.pages.list();
    const left = new Map<string, LeftAlone>(
      ids.filter(othersWrote).map((id) => [id, { what: "page" }]),
    );
    const mayGo = (id: string) => ids.includes(id) && left.get(id)?.what !== "page";
    const goes = (id: string) => mayGo(id) && pagesUnder(list, id).every((page) => mayGo(page.id));
    for (const id of ids) if (!left.has(id) && !goes(id)) left.set(id, { what: "holds" });
    return { pages: ids.filter((id) => !left.has(id)), left: [...left] };
  }

  #titles(): [string, string][] {
    const { pages } = this.#options;
    return [...pages.list(), ...[...pages.removed().values()].flat()].map(({ id, title }) => [
      id,
      title,
    ]);
  }

  #keep(
    { turn, at }: { turn: string; at: number },
    pageId: string,
    { undone, undos, deleted }: Did,
    undo: string,
  ): void {
    const { db, pages } = this.#options;
    db.write((tx) =>
      tx.run(
        `INSERT INTO turn_undos (turn, page_id, turn_at, undone, undos, deleted, change_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (turn, page_id) DO UPDATE SET undone = excluded.undone,
           undos = excluded.undos, deleted = excluded.deleted, change_id = excluded.change_id`,
        turn,
        pageId,
        at,
        undone ? 1 : 0,
        JSON.stringify([...undos, undo]),
        deleted ? 1 : 0,
        pages.newestChange(pageId),
      ),
    );
  }
}
