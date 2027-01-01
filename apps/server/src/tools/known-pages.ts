// What each Session's agent knows of the Pages it has read: an agent changes only
// what it knows, and only as long as it still stands there
// (docs/adr/0008-pages-live-in-looms-database.md). That rule is kept here: a tool asks
// whether it may change a part, is refused in words, and says what its call did.
// Kept in memory alone, so that after a restart, or once Loom is taken back to a backup,
// an agent reads a Page again.

import type { DatabaseSetup, Page, RowValues, StoredValue } from "@loom/contract";
import { propertiesOf, sameValue } from "@loom/databases";
import { attachmentOf } from "@loom/pages";
import type { ViewWords } from "@loom/pages/markdown";
import {
  addAtEnd,
  PassageError,
  replacePassage,
  type NotReplaced,
  type Passage,
  type ReplacedPassage,
} from "@loom/pages/passages";
import type { Node } from "@tiptap/pm/model";
import { ToolRefusal } from "../agents/agent-tool.ts";
import {
  changedSince,
  isSamePart,
  setupLearnt,
  type DatabaseAt,
  type SetupPart,
} from "./known-setup.ts";
import { areOfView } from "./views-in-text.ts";

/** What a row holds, by Property, null for empty; one it wasn't told is missing. */
export type KnownValues = ReadonlyMap<string, StoredValue | null>;

export interface KnownPage {
  title: string;
  /** Null while it has seen only its title, in a list. */
  text: Node | null;
  /** Of a row, as far as it was told; absent for any other Page. */
  values?: KnownValues | undefined;
  /** Of a Database, once it was told: how it is set up. */
  setup?: DatabaseSetup | undefined;
}

/** What one Session's agent knows. */
export interface Known {
  get(pageId: string): KnownPage | undefined;
  set(pageId: string, known: KnownPage): void;
  /** A list named the Page, and with a row what it holds. */
  saw(page: Pick<Page, "id" | "title">, values?: KnownValues): void;
  /** Does all of a call or nothing: what the agent learns in it, it knows only once all is done. */
  inOneGo<T>(work: () => T): T;
  /** Refuses another title for a Page that isn't called what the agent knows. */
  mayRetitle(page: Pick<Page, "id" | "title">): void;
  /** Refuses values for these Properties of a row that holds others there than the agent knows. */
  mayGive(rowId: string, propertyIds: readonly string[], held: RowValues): void;
  /** Its call gave a row these values. */
  gave(rowId: string, values: Readonly<Record<string, StoredValue | null>>): void;
  /**
   * Has a passage of a Page, whose text is `now`, say something else, or adds one at its end;
   * the agent knows the text with it. Refused where the passage doesn't stand as it knows it,
   * with `about` before the words.
   */
  write(
    pageId: string,
    passage: Passage,
    at: { now: Node; views?: ViewWords; about: string },
  ): ReplacedPassage;
  /**
   * Refuses to change a part of a Database that the agent knows, where that was set up
   * otherwise as the call began (`was`). What the call itself did since is no news.
   */
  mayChange(databaseId: string, was: DatabaseSetup, part: SetupPart, id?: string): void;
  /**
   * Its call changed a Database it knows: the agent knows that, and what came of it in the rows
   * it had read. What others changed before, it still doesn't; whether there is none of that.
   */
  changed(databaseId: string, was: DatabaseAt, now: DatabaseAt): boolean;
  /** Whether it saw this Attachment in a Page, or brought it in: it may put it into another one. */
  hasSeen(attachmentId: string): boolean;
  brought(attachmentId: string): void;
}

/** How many are kept over all Sessions, those used last; of any other the agent is told to read it again. */
const mostKept = 2000;

export class KnownPages {
  /** By Session and Page. */
  readonly #kept = new Latest<KnownPage>();
  /** By Session and Attachment. */
  readonly #seen = new Latest<true>();

  of(sessionId: string): Known {
    /** What is learnt in a call that isn't done yet. */
    let learnt: Map<string, KnownPage> | null = null;
    const get = (pageId: string) => learnt?.get(pageId) ?? this.#kept.get(key(sessionId, pageId));
    const brought = (attachmentId: string) => this.#seen.set(key(sessionId, attachmentId), true);
    const set = (pageId: string, known: KnownPage) => {
      if (learnt) {
        learnt.set(pageId, known);
        return;
      }
      this.#kept.set(key(sessionId, pageId), known);
      known.text?.descendants((node) => {
        const file = attachmentOf(node);
        if (file) brought(file.id);
        return !node.isTextblock;
      });
    };
    return {
      get,
      set,
      saw: ({ id, title }, values = get(id)?.values) =>
        set(id, { ...get(id), title, text: get(id)?.text ?? null, values }),
      inOneGo: (work) => {
        const inThis = new Map<string, KnownPage>();
        learnt = inThis;
        let done;
        try {
          done = work();
        } finally {
          learnt = null;
        }
        for (const [pageId, known] of inThis) set(pageId, known);
        return done;
      },
      mayRetitle: ({ id, title }) => {
        if (get(id)?.title === title) return;
        throw new ToolRefusal("Its title was changed since you read it. Read it again.");
      },
      mayGive: (rowId, propertyIds, held) => {
        const values = get(rowId)?.values;
        const isKnown = (id: string) => sameValue(values?.get(id) ?? null, held[id] ?? null);
        if (propertyIds.every(isKnown)) return;
        throw new ToolRefusal(
          "One of these values was changed since you read it. Read the Page again.",
        );
      },
      gave: (rowId, given) => {
        const row = get(rowId)!;
        set(rowId, { ...row, values: new Map([...(row.values ?? []), ...Object.entries(given)]) });
      },
      write: (pageId, passage, at) => {
        const page = get(pageId)!;
        const { did, text } = written(page.text, passage, at);
        set(pageId, { ...page, text });
        return did;
      },
      mayChange: (databaseId, was, part, id) => {
        const setup = get(databaseId)?.setup;
        if (setup && isSamePart(setup, was, part, id)) return;
        throw new ToolRefusal(changedSince[part]);
      },
      changed: (databaseId, was, now) => {
        const database = get(databaseId);
        if (!database?.setup) return false;
        for (const [rowId, holds] of now.rows) {
          const row = get(rowId);
          if (!row?.values) continue;
          const values = new Map(row.values);
          for (const { id } of propertiesOf(now.setup)) {
            const had = was.rows.get(rowId)?.[id] ?? null;
            const knew = values.has(id)
              ? sameValue(values.get(id) ?? null, had)
              : !was.setup.properties.some((each) => each.id === id);
            if (knew) values.set(id, holds[id] ?? null);
          }
          set(rowId, { ...row, values });
        }
        const { setup, isAll } = setupLearnt(database.setup, was.setup, now.setup);
        set(databaseId, { ...database, setup });
        return isAll;
      },
      hasSeen: (attachmentId) => this.#seen.get(key(sessionId, attachmentId)) !== undefined,
      brought,
    };
  }

  /** What one Session's agent knows, to go on from there apart from it. */
  copyFor(sessionId: string): KnownPages {
    const copy = new KnownPages();
    this.#kept.copyTo(copy.#kept, key(sessionId, ""));
    this.#seen.copyTo(copy.#seen, key(sessionId, ""));
    return copy;
  }

  /** Every Session has to read this Page again before it changes it. */
  forget(pageId: string): void {
    this.#kept.deleteAll(key("", pageId));
  }
}

/** What a passage's change does to the text as it is, and how the agent knows it then. */
function written(
  known: Node | null,
  { old, new: words }: Passage,
  { now, views, about }: { now: Node; views?: ViewWords; about: string },
): { did: ReplacedPassage; text: Node | null } {
  if (!old?.trim()) {
    if (!words.trim()) throw new ToolRefusal(`${about}Say what to add in \`new\`.`);
    const text = known && addAtEnd(known, words, views).after;
    return { did: addAtEnd(now, words, views), text };
  }
  if (known === null) throw new ToolRefusal("Read this Page first.");
  try {
    const { now: did, known: text } = replacePassage(known, now, { old, new: words }, views);
    return { did, text };
  } catch (error) {
    if (!(error instanceof PassageError)) throw error;
    const isView = error.why === "missing" && areOfView(old);
    throw new ToolRefusal(about + notReplaced[error.why] + (isView ? aboutViewsGone : ""));
  }
}

const aboutViewsGone =
  " What a View says goes by its Database, so it reads otherwise once a Property or a value there is renamed or deleted: read the Page again after that.";

const notReplaced: Record<NotReplaced, string> = {
  missing:
    "The Page didn't have these words when you read it. Give them as read does, or read it again. What a link to a Page says is that Page's title, and changes only with it.",
  several: "These words stand there more than once. Take in more of what is around them.",
  changed: "This passage was changed since you read it. Read the Page again, then change it.",
  unsayable:
    "This passage can't be changed as Markdown: it is in a table with merged cells, say. Take less of the Page into it, or leave it to the person.",
};

/** Keeps those used last, up to `mostKept`. */
class Latest<T> {
  /** The one used longest ago first. */
  readonly #kept = new Map<string, T>();

  get(at: string): T | undefined {
    return this.#kept.get(at);
  }

  set(at: string, value: T): void {
    this.#kept.delete(at);
    this.#kept.set(at, value);
    for (const oldest of this.#kept.keys()) {
      if (this.#kept.size <= mostKept) return;
      this.#kept.delete(oldest);
    }
  }

  /** Gives another one all whose place starts so. */
  copyTo(other: Latest<T>, start: string): void {
    for (const [at, value] of this.#kept) if (at.startsWith(start)) other.set(at, value);
  }

  /** Drops all whose place ends so. */
  deleteAll(end: string): void {
    for (const at of this.#kept.keys()) if (at.endsWith(end)) this.#kept.delete(at);
  }
}

const key = (sessionId: string, id: string): string => `${sessionId} ${id}`;
