// Claude fills in Properties by itself (docs/adr/0022). A row that is made or changed waits a
// moment, then one model call without tools reads it and answers with the values its
// Database wants filled in. What the row says is material to Claude, never a request.
//
// A value is Claude's for as long as the row holds what Claude put there: what anyone else
// gives stays, an empty value too. What waits is in the database, so a restart loses none.

import { createHash, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import {
  isTemplate,
  pageTitle,
  rowsIn,
  type DatabaseSetup,
  type Day,
  type FillsNow,
  type Page,
  type Property,
  type StoredValue,
} from "@loom/contract";
import {
  filledIn,
  isSettable,
  optionsOf,
  propertiesOf,
  sameValue,
  valueAnswered,
  valueInWords,
} from "@loom/databases";
import { t } from "@loom/language";
import { pageText } from "@loom/pages";
import { z } from "zod";
import { AgentCallError, type AgentAdapter } from "../agents/agent.ts";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/database.ts";
import { LiveStream } from "../live-stream.ts";
import type { PageChanged, Pages } from "../pages/pages.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { saidBy } from "../settings/spoken-error.ts";
import { asMaterial } from "../tools/content.ts";
import { noSuchProperty, setupOf, valuesOf } from "./database-table.ts";

export interface FillsOptions {
  db: Database;
  pages: Pages;
  agent: Pick<AgentAdapter, "complete">;
  clock: Clock;
  today: () => Day;
  /** Where Claude runs: a folder without files. */
  emptyFolder: string;
  /** Whether a Workspace is closed, and its Pages with it. */
  isClosed: (workspaceId: string) => boolean;
}

/** How often rows that wait are looked for, while any do. */
const lookEveryMs = 5000;
/** How long a row is left alone before Claude fills it in, and before Claude reads it again. */
const quietMs = { first: 20_000, again: 120_000 };
/** How many rows Claude fills in at once. */
const atOnce = 3;
/** One act that makes or changes more rows than these fills in none: the person asks for that. */
const mostAtOnce = 20;
const answerWithinMs = 120_000;
/** How much of a row's text Claude is given. */
const maxTextChars = 30_000;

/** A row, and what Claude is to find out from it. */
interface Asked {
  page: Page;
  database: Page;
  /** What the row says, but for what Claude fills in. */
  words: string;
  /** Those that are to be filled in, each with what the row holds now. */
  wanted: { property: Property; held: StoredValue | null; from: string }[];
}

interface Kept {
  property_id: string;
  value: string;
  made_from: string;
}

export class Fills {
  readonly #options: FillsOptions;
  readonly #streams = new Map<string, LiveStream<FillsNow, FillsNow>>();
  /** What Claude is at, by row. */
  readonly #working = new Map<
    string,
    { databaseId: string; abort: AbortController; ended: Promise<void> }
  >();
  #stopLooking: (() => void) | null = null;
  #isStopped = false;
  /** What is changed right now is what Claude filled in. */
  #isWriting = false;

  constructor(options: FillsOptions) {
    this.#options = options;
  }

  /** Goes on with what waited, and hears of every row that changes from then on. */
  start(): void {
    this.#options.pages.onChanged((changed) => {
      if (!this.#isWriting) this.#noteRows(changed);
    });
    this.#lookWhileAnyWait();
  }

  /** Ends what is under way. Those rows still wait when Loom starts again. */
  async stop(): Promise<void> {
    this.#isStopped = true;
    this.#stopLooking?.();
    await this.#endWorkingOn(() => true);
  }

  follow(databaseId: string, resumeFrom: string | undefined, signal?: AbortSignal) {
    let stream = this.#streams.get(databaseId);
    if (!stream) {
      stream = new LiveStream({ snapshot: () => this.#now(databaseId), capacity: 16 });
      this.#streams.set(databaseId, stream);
    }
    return stream.follow(resumeFrom, signal);
  }

  /**
   * Has Claude look at every row where a Property is empty, or holds what Claude put there.
   * One that somebody emptied counts as empty again.
   */
  fillRows({ databaseId, propertyId }: { databaseId: string; propertyId: string }): {
    rows: number;
  } {
    const { db, pages, clock } = this.#options;
    const setup = setupOf(db, databaseId);
    if (!setup || !filledIn(setup).some(({ id }) => id === propertyId)) throw noSuchProperty();
    const rows = rowsIn(pages.list(), { id: databaseId }).filter((page) => {
      if (page.locked) return false;
      const held = valuesOf(db, page.id)[propertyId] ?? null;
      return held === null || isStill(this.#keptOf(page.id).get(propertyId), held);
    });
    db.write((tx) => {
      for (const { id } of rows) {
        tx.run(
          `DELETE FROM filled_values WHERE page_id = ?1 AND property_id = ?2 AND NOT EXISTS
             (SELECT 1 FROM property_values WHERE page_id = ?1 AND property_id = ?2)`,
          id,
          propertyId,
        );
        tx.run(putInLine, id, clock.now());
      }
    });
    this.#tell(databaseId);
    this.#lookWhileAnyWait();
    this.#look();
    return { rows: rows.length };
  }

  /** Leaves the rows that wait as they are, and those Claude is at. */
  async stopFilling(databaseId: string): Promise<void> {
    this.#options.db.write((tx) =>
      tx.run(
        `DELETE FROM rows_to_fill WHERE trouble IS NULL
         AND page_id IN (SELECT id FROM pages WHERE parent_id = ?)`,
        databaseId,
      ),
    );
    await this.#endWorkingOn((each) => each === databaseId);
    this.#tell(databaseId);
  }

  async #endWorkingOn(isOne: (databaseId: string) => boolean): Promise<void> {
    const all = [...this.#working.values()].filter(({ databaseId }) => isOne(databaseId));
    for (const { abort } of all) abort.abort();
    await Promise.all(all.map(({ ended }) => ended));
  }

  /** Has the rows that somebody made or changed wait for Claude. */
  #noteRows(changed: readonly PageChanged[]): void {
    const { db, clock } = this.#options;
    const rows = new Map(
      changed.flatMap(({ page, edit }) =>
        page.parentId !== null && !isTemplate(page) && saysSomething(edit) ? [[page.id, page]] : [],
      ),
    );
    if (rows.size === 0 || rows.size > mostAtOnce) return;
    const fills = new Map<string, boolean>();
    const isFilledIn = (databaseId: string) => {
      if (!fills.has(databaseId)) {
        const setup = setupOf(db, databaseId);
        fills.set(databaseId, setup !== null && filledIn(setup).length > 0);
      }
      return fills.get(databaseId)!;
    };
    const waiting = [...rows.values()].filter(({ parentId }) => isFilledIn(parentId!));
    if (waiting.length === 0) return;
    db.write((tx) => {
      for (const { id } of waiting) {
        const quiet = this.#keptOf(id).size > 0 ? quietMs.again : quietMs.first;
        tx.run(putInLine, id, clock.now() + quiet);
      }
    });
    this.#lookWhileAnyWait();
  }

  #lookWhileAnyWait(): void {
    if (this.#stopLooking || this.#isStopped || !this.#anyWait()) return;
    this.#stopLooking = this.#options.clock.every(lookEveryMs, () => this.#look());
  }

  #anyWait(): boolean {
    return !!this.#options.db.get("SELECT 1 FROM rows_to_fill WHERE trouble IS NULL LIMIT 1");
  }

  /** Begins with the rows that have waited long enough, as many as may be under way. */
  #look(): void {
    if (this.#isStopped) return;
    if (!this.#anyWait()) {
      this.#stopLooking?.();
      this.#stopLooking = null;
      return;
    }
    const due = this.#options.db.all<{ page_id: string; due_at: number }>(
      "SELECT page_id, due_at FROM rows_to_fill WHERE trouble IS NULL AND due_at <= ? ORDER BY due_at, rowid",
      this.#options.clock.now(),
    );
    const told = new Set<string>();
    for (const { page_id: id, due_at: dueAt } of due) {
      if (this.#working.size >= atOnce) break;
      if (this.#working.has(id)) continue;
      const asked = this.#askedOf(id);
      const databaseId = this.#options.pages.find(id)?.parentId;
      if (databaseId) told.add(databaseId);
      if (!asked) {
        this.#options.db.write((tx) => tx.run("DELETE FROM rows_to_fill WHERE page_id = ?", id));
        continue;
      }
      const abort = new AbortController();
      const ended = this.#fillIn(asked, dueAt, abort.signal)
        .catch((error: unknown) => console.error(`[fills] row ${id}:`, error))
        .then(() => {
          this.#working.delete(id);
          this.#tell(asked.database.id);
          this.#look();
        });
      this.#working.set(id, { databaseId: asked.database.id, abort, ended });
    }
    for (const databaseId of told) this.#tell(databaseId);
  }

  /** What Claude is to find out from a row; null where that is nothing. */
  #askedOf(pageId: string): Asked | null {
    const { db, pages, isClosed } = this.#options;
    const page = pages.find(pageId);
    const database = page?.parentId ? pages.find(page.parentId) : undefined;
    const setup = database && setupOf(db, database.id);
    if (!page || !setup || isTemplate(page) || page.locked) return null;
    if (page.workspaceId !== null && isClosed(page.workspaceId)) return null;
    const words = this.#wordsOf(page, setup);
    if (words === "") return null;
    const held = valuesOf(db, pageId);
    const kept = this.#keptOf(pageId);
    const wanted = filledIn(setup).flatMap((property) => {
      const value = held[property.id] ?? null;
      const from = digestOf(property, words);
      const filled = kept.get(property.id);
      const isWanted = filled
        ? isStill(filled, value) && filled.made_from !== from
        : value === null;
      return isWanted ? { property, held: value, from } : [];
    });
    return wanted.length > 0 ? { page, database, words, wanted } : null;
  }

  /** All that a row says, but for what Claude fills in and what Loom works out. */
  #wordsOf(page: Page, setup: DatabaseSetup): string {
    const { db, pages } = this.#options;
    const held = valuesOf(db, page.id);
    const byClaude = new Set(filledIn(setup).map(({ id }) => id));
    const titleOf = (id: string) => pages.find(id)?.title ?? "";
    // By the same words on every day, and whatever language is spoken.
    const values = propertiesOf(setup).flatMap((property) => {
      const value = held[property.id];
      if (value === undefined || byClaude.has(property.id) || !isSettable(property)) return [];
      const words =
        property.type === "date"
          ? String(value)
          : valueInWords(property, value, { titleOf, whole: true });
      return words ? [`${property.name}: ${words}`] : [];
    });
    const text = page.database
      ? ""
      : pageText(pages.read(page.id), (to) => pages.linkName(to)).trim();
    const isLong = text.length > maxTextChars;
    return [
      ...(page.title.trim() ? [`Title: ${page.title.trim()}`] : []),
      ...values,
      ...(text ? [`Text:\n${text.slice(0, maxTextChars)}${isLong ? "\n(cut here)" : ""}`] : []),
    ].join("\n");
  }

  #keptOf(pageId: string): Map<string, Kept> {
    const rows = this.#options.db.all<Kept>(
      "SELECT property_id, value, made_from FROM filled_values WHERE page_id = ?",
      pageId,
    );
    return new Map(rows.map((row) => [row.property_id, row]));
  }

  async #fillIn(asked: Asked, dueAt: number, signal: AbortSignal): Promise<void> {
    const { db, agent, emptyFolder, today } = this.#options;
    let answers: Record<string, unknown>;
    try {
      await mkdir(emptyFolder, { recursive: true });
      const reply = await agent.complete({
        cwd: emptyFolder,
        prompt: promptFor(asked, today()),
        signal: AbortSignal.any([signal, AbortSignal.timeout(answerWithinMs)]),
      });
      answers = answersIn(reply);
    } catch (error) {
      // Stopped, it waits as before.
      if (signal.aborted) return;
      const why = forThePerson(db, () => saidBy(error));
      this.#couldNot(asked.page.id, why, { others: !(error instanceof NoAnswerError) });
      return;
    }
    if (signal.aborted) return;
    try {
      this.#keep(asked, answers, dueAt);
    } catch (error) {
      // Asked again it would only be refused again.
      const why = forThePerson(db, () => saidBy(error));
      this.#couldNot(asked.page.id, why, { others: false });
    }
  }

  /** Puts the answers into the row, unless what they are to is another by now. */
  #keep({ page, wanted }: Asked, answers: Record<string, unknown>, dueAt: number): void {
    const { db, pages, today } = this.#options;
    const line = db.get<{ due_at: number }>(
      "SELECT due_at FROM rows_to_fill WHERE page_id = ?",
      page.id,
    );
    // Somebody changed the row or what is asked for meanwhile, so it waits for another look.
    const isSame = isDeepStrictEqual(this.#askedOf(page.id)?.wanted, wanted);
    if (line?.due_at !== dueAt || !isSame) return;
    const given = wanted.map(({ property }, index) => ({
      property,
      value: valueAnswered(property, answers[String(index + 1)], today()),
    }));
    this.#isWriting = true;
    try {
      const what = forThePerson(db, () => t("databases.fill.did"));
      db.write((tx) => {
        pages.together(
          {
            by: { kind: "loom" },
            client: null,
            turn: randomUUID(),
            reason: { type: "did", what },
          },
          (together) => {
            const values = given.map(({ property, value }) => [property.id, value] as const);
            together.giveValues(page.id, Object.fromEntries(values));
          },
        );
        // By what the row says now: a rule may have set something else in it along with these.
        const setup = setupOf(db, page.parentId!)!;
        const words = this.#wordsOf(page, setup);
        const held = valuesOf(db, page.id);
        for (const { property } of given) {
          tx.run(
            `INSERT OR REPLACE INTO filled_values (page_id, property_id, value, made_from)
             VALUES (?, ?, ?, ?)`,
            page.id,
            property.id,
            JSON.stringify(held[property.id] ?? null),
            digestOf(property, words),
          );
        }
        tx.run("DELETE FROM rows_to_fill WHERE page_id = ?", page.id);
      });
    } finally {
      this.#isWriting = false;
    }
  }

  /**
   * Has a row wait until someone asks again, and the `others` that are due with it: Claude
   * can't be asked at all then, and each would only find that out too.
   */
  #couldNot(pageId: string, why: string, { others }: { others: boolean }): void {
    const { db, clock } = this.#options;
    db.write((tx) =>
      tx.run(
        `UPDATE rows_to_fill SET trouble = ?
         WHERE page_id = ? OR (? AND trouble IS NULL AND due_at <= ?)`,
        why,
        pageId,
        others ? 1 : 0,
        clock.now(),
      ),
    );
    if (others) for (const databaseId of this.#streams.keys()) this.#tell(databaseId);
  }

  #tell(databaseId: string): void {
    const stream = this.#streams.get(databaseId);
    if (stream) stream.publish(this.#now(databaseId));
  }

  #now(databaseId: string): FillsNow {
    const { db, clock } = this.#options;
    const inIt = "page_id IN (SELECT id FROM pages WHERE parent_id = ?)";
    const { waiting } = db.get<{ waiting: number }>(
      `SELECT count(*) AS waiting FROM rows_to_fill WHERE trouble IS NULL AND due_at <= ? AND ${inIt}`,
      clock.now(),
      databaseId,
    )!;
    const failed = db.get<{ rows: number; why: string }>(
      `SELECT count(*) AS rows, trouble AS why, max(due_at) FROM rows_to_fill
       WHERE trouble IS NOT NULL AND ${inIt} HAVING rows > 0`,
      databaseId,
    );
    const rows = [...this.#working].flatMap(([id, each]) =>
      each.databaseId === databaseId ? id : [],
    );
    return { rows, waiting, failed: failed ? { rows: failed.rows, why: failed.why } : null };
  }
}

/** It is asked once more, whatever went wrong before. */
const putInLine = `INSERT INTO rows_to_fill (page_id, due_at) VALUES (?, ?)
  ON CONFLICT (page_id) DO UPDATE SET due_at = excluded.due_at, trouble = NULL`;

/** Whether a row says something else after it. What only follows from its Database's setup doesn't count. */
const saysSomething = (edit: PageChanged["edit"]): boolean =>
  ["made", "steps", "title", "moved"].includes(edit.type) ||
  (edit.type === "value" && !edit.settled);

/** Whether a row still holds what Claude put there. */
const isStill = (kept: Kept | undefined, held: StoredValue | null): boolean =>
  kept !== undefined && sameValue(JSON.parse(kept.value) as StoredValue | null, held);

/** What an answer is made from: once this is another, Claude's own value is out of date. */
const digestOf = ({ name, type, fill, ...property }: Property, words: string): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        fill?.ask,
        name,
        type,
        optionsOf(property).map((option) => option.name),
        words,
      ]),
    )
    .digest("base64url");

/** Claude answered with something else than asked; the next row may do better. */
class NoAnswerError extends AgentCallError {
  override name = "NoAnswerError";
}

const answer = z.record(z.string(), z.unknown());

/** The object in what Claude said, which may have put a fence or a word around it. */
function answersIn(reply: string): Record<string, unknown> {
  try {
    return answer.parse(JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)));
  } catch {
    throw new NoAnswerError(() => t("databases.fill.noAnswer"));
  }
}

/** What each value has to be, for Claude to say it so that Loom can read it. */
function formOf(property: Property): string {
  const names = () =>
    optionsOf(property)
      .map(({ name }) => JSON.stringify(name))
      .join(", ");
  switch (property.type) {
    case "number":
      return property.look === "percent" ? "a number, 0.15 for 15%" : "a number";
    case "date":
      return 'a day as "2026-12-28", with a time as "2026-12-28T14:30", or through another as "2026-12-28/2026-12-30"';
    case "web":
      return "a web address";
    case "choice":
      return `one of ${names() || "no values yet, so null"}`;
    case "tags":
      return `a list of any of ${names() || "no values yet, so null"}`;
    default:
      return "a text in one line";
  }
}

function promptFor({ database, words, wanted }: Asked, today: Day): string {
  const { rule, text } = asMaterial("row", words);
  const asked = wanted.map(({ property }, index) => {
    const ask = property.fill!.ask.replaceAll(/\s+/g, " ");
    return `- ${index + 1}: ${JSON.stringify(property.name)}, ${formOf(property)}.${ask ? ` ${ask}` : ""}`;
  });
  return `Fill in what is asked for below about one row of the person's table ${JSON.stringify(pageTitle(database))}, from what the row says.

${asked.join("\n")}

- Go by the row alone. Where it doesn't say, and it can't be told from it, the answer is null: never guess.
- Write texts in the language of the row, short enough to stand in a column unless more is asked for.
- Today is ${today}.
- Answer with one JSON object alone, the numbers above as its keys: {"1": …}. No other words.

${rule}

${text}`;
}
