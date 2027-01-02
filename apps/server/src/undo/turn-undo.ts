// Undo of a Session's turn: takes back what its agent changed in Pages, all of
// it or in some of the Pages, and does it again (docs/adr/0008-pages-live-in-looms-database.md).
// Nothing anyone else did since is touched; what has to stay for it is named.
//
// Here is decided whether a Page is there at all: one the turn made goes into
// the Trash, one it deleted comes out of it, and one it took out of there goes back. What changed in a Page is taken
// back where Pages are kept (`takeBack`, src/pages/page-undo.ts), so what a Page
// gains there (a row's values, a Database's Properties: #87) is undone from here
// as it is. Every Undo and Redo is a turn of its own, by the person, and a Redo is
// the Undo of the last one.

import { randomUUID } from "node:crypto";
import {
  keptWholeSince,
  pagesUnder,
  rowsAndTemplatesIn,
  type LeftAlone,
  type Page,
  type UndonePage,
} from "@loom/contract";
import { t } from "@loom/language";
import type { Database } from "../db/database.ts";
import type { ChangedBy, Pages } from "../pages/pages.ts";
import type { Sessions } from "../sessions/sessions.ts";
import type { KnownPages } from "../tools/known-pages.ts";
import type { Trash } from "../trash/trash.ts";
import { SpokenError } from "../settings/spoken-error.ts";

/** A request the server refuses, with a message fit to show the person. */
export class TurnUndoError extends SpokenError {
  readonly reason: "not-found" | "conflict";

  constructor(reason: TurnUndoError["reason"], say: () => string) {
    super(say);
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
  /** Whether it took it out of the Trash, where it had been before. */
  restored: boolean;
  /** Whether it had all the width before, where it changed that; null where it didn't. */
  wideBefore: boolean | null;
  /** Whether it changed how the Page is set up as a Database. */
  setUp: boolean;
  /** Whether it did no more to it than followed from a change to its Database's setup. */
  settled: boolean;
  deleted: boolean;
  /** Whether rows of a file came into it. */
  imported: boolean;
  undone: boolean;
  /** The turns of its Undos and Redos, in order. */
  undos: string[];
  /** The Page's newest change after the last of them, or as the turn took it out of the Trash. */
  changeId: number;
}

/** Whether the Page wasn't there before the turn. */
const cameIn = ({ made, restored }: Did): boolean => made || restored;

interface UndoRow {
  page_id: string;
  turn_at: number;
  undone: number;
  undos: string;
  deleted: number;
  imported: number;
  restored_by: string | null;
  wide_before: number | null;
  change_id: number;
}

export class TurnUndo {
  readonly #options: TurnUndoOptions;

  constructor(options: TurnUndoOptions) {
    this.#options = options;
  }

  /**
   * Rows of a file came into a Database. The chat names that alone, so the turn's Undo is
   * about it too, whether or not anything else of it was changed.
   */
  importedInto(databaseId: string, turn: string): void {
    const { db, now } = this.#options;
    db.write((tx) =>
      tx.run(
        `INSERT OR IGNORE INTO turn_undos
           (turn, page_id, turn_at, undone, undos, deleted, imported, change_id)
         VALUES (?, ?, ?, 0, '[]', 0, 1, 0)`,
        turn,
        databaseId,
        now(),
      ),
    );
  }

  /** The Session's turn took these Pages out of the Trash, where something else had put them. */
  restoredIn(
    pageIds: readonly string[],
    { sessionId, turn }: Pick<UndoAsked, "sessionId" | "turn">,
  ): void {
    const { db, pages, now } = this.#options;
    db.write((tx) => {
      for (const id of pageIds) {
        tx.run(
          `INSERT INTO turn_undos
             (turn, page_id, turn_at, undone, undos, deleted, restored_by, change_id)
           VALUES (?, ?, ?, 0, '[]', 0, ?, ?)
           ON CONFLICT (turn, page_id) DO UPDATE
             SET restored_by = excluded.restored_by, change_id = excluded.change_id`,
          turn,
          id,
          now(),
          sessionId,
          pages.newestChange(id),
        );
      }
    });
  }

  /** The Session's turn shows a Page at another width than before; back as it was, that is nothing. */
  widened(
    { id, wide }: Pick<Page, "id" | "wide">,
    { sessionId, turn }: Pick<UndoAsked, "sessionId" | "turn">,
  ): void {
    const { db, pages, now } = this.#options;
    db.write((tx) =>
      tx.run(
        `INSERT INTO turn_undos
           (turn, page_id, turn_at, undone, undos, deleted, wide_before, wide_by, change_id)
         VALUES (?, ?, ?, 0, '[]', 0, ?, ?, ?)
         ON CONFLICT (turn, page_id) DO UPDATE
           SET wide_before = coalesce(wide_before, excluded.wide_before), wide_by = excluded.wide_by`,
        turn,
        id,
        now(),
        wide ? 1 : 0,
        sessionId,
        pages.newestChange(id),
      ),
    );
  }

  /**
   * The Session's last turn but this one of whose changes to Pages some are there, and the
   * Pages these are in; undefined when there is none whose Undo isn't over. An Undo that
   * the Session did is no turn of its own.
   */
  last(sessionId: string, but: string): { turn: string; pageIds: string[] } | undefined {
    const { db, now } = this.#options;
    const turns = db.all<{ turn: string }>(
      `WITH did AS (
         SELECT turn, at FROM page_changes WHERE author = 'session' AND author_id = ?1
         UNION ALL
         SELECT turn, at FROM trash WHERE author = 'session' AND author_id = ?1
         UNION ALL
         SELECT turn, turn_at FROM turn_undos WHERE restored_by = ?1 OR wide_by = ?1
       )
       SELECT turn FROM did
       WHERE turn IS NOT NULL AND turn != ?2
         AND turn NOT IN (SELECT undos.value FROM turn_undos, json_each(turn_undos.undos) AS undos)
       GROUP BY turn HAVING min(at) >= ?3 ORDER BY max(at) DESC`,
      sessionId,
      but,
      keptWholeSince(now()),
    );
    for (const { turn } of turns) {
      const { did } = this.#didIn(sessionId, turn);
      const pageIds = [...did].filter(([, { undone }]) => !undone).map(([id]) => id);
      if (pageIds.length > 0) return { turn, pageIds };
    }
    return undefined;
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
    const stays = (id: string) => (again ? !did.get(id)!.deleted : !cameIn(did.get(id)!));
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
    const toGo = about.filter((id) => !stays(id) && !trash.entryOf(id));
    const goingFrom = (list: readonly Page[]) =>
      this.#going(list, toGo, (id) => {
        const { changeId, restored } = did.get(id)!;
        return pages.othersWrote(id, allTurns(id), again || restored ? changeId : 0);
      });
    const leftIn = pages.together(by, (together) =>
      together.takeBack({ turns: new Map(turns), going: (list) => goingFrom(list).pages }),
    );
    for (const [id, stayed] of leftIn) left.get(id)?.push(...stayed);
    for (const id of there) {
      const { wideBefore } = did.get(id)!;
      // With two ways to show it, whoever changed it since has brought it back already.
      if (wideBefore !== null) pages.setWide(id, again ? !wideBefore : wideBefore);
    }

    const going = goingFrom(pages.list());
    for (const [id, stayed] of going.left) left.get(id)!.push(stayed);
    if (going.pages.length > 0) trash.removeMany(going.pages, { by: by.by, turn: undo });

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
      throw new TurnUndoError("conflict", () => t("refused.others.turnRuns"));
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
      throw new TurnUndoError("conflict", () => t("refused.others.turnTooOld"));
    }
    const did = new Map<string, Did>();
    type What = Pick<Did, "made" | "setUp" | "settled" | "deleted">;
    const add = (pageId: string, what: What) => {
      const row = undone.get(pageId);
      did.set(pageId, {
        made: what.made,
        setUp: what.setUp,
        settled: what.settled,
        deleted: what.deleted || row?.deleted === 1,
        imported: row?.imported === 1,
        wideBefore: row?.wide_before == null ? null : row.wide_before === 1,
        restored: row !== undefined && row.restored_by !== null,
        undone: row?.undone === 1,
        undos: row ? (JSON.parse(row.undos) as string[]) : [],
        changeId: row?.change_id ?? 0,
      });
    };
    const nothing = { made: false, setUp: false, settled: false, deleted: false };
    for (const { pageId, ...what } of changed) add(pageId, { ...nothing, ...what });
    for (const id of deleted.flatMap(({ pageIds }) => pageIds)) {
      add(id, { ...(did.get(id) ?? nothing), settled: false, deleted: true });
    }
    for (const id of undone.keys()) if (!did.has(id)) add(id, nothing);
    if (did.size === 0) {
      throw new TurnUndoError("not-found", () => t("refused.others.turnNothingLeft"));
    }
    return { did, at };
  }

  /**
   * The Pages asked about, of those that aren't undone (or done again) already,
   * with those that can't stay behind: a Page goes into the Trash with what is
   * inside it, and comes back with all that went along. A Database's rows hold
   * what its setup lets them, so those of which the turn changed nothing else are
   * undone with the setup, and so are those it made where it imported a file, as the chat
   * then names the Database alone. The others keep an Undo of their own.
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
      } else if (!entry && (again ? what.deleted : cameIn(what))) {
        for (const { id: inside } of pagesUnder(list, id)) {
          const its = did.get(inside);
          if (its && (again ? its.deleted : cameIn(its))) add(inside);
        }
      } else if (!entry && what.setUp) {
        for (const row of rowsAndTemplatesIn(list, { id })) {
          if (did.get(row.id)?.settled) add(row.id);
        }
      }
      if (what.imported) {
        for (const page of [...list, ...[...removed.values()].flat()]) {
          if (page.parentId === id && did.get(page.id)?.made) add(page.id);
        }
      }
    };
    for (const id of asked) add(id);
    // In the turn's order, whichever was asked for first.
    return [...did.keys()].filter((id) => about.has(id));
  }

  /**
   * Which of these Pages can go into the Trash, by all that are there: none that someone
   * wrote in, or that holds one that stays.
   */
  #going(
    list: readonly Page[],
    ids: readonly string[],
    othersWrote: (id: string) => boolean,
  ): { pages: string[]; left: [string, LeftAlone][] } {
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
