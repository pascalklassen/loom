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
  replacePassages,
  standsIn,
  type Passage,
  type ReplacedPassages,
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

/** Where passages are changed, and how that is said when it is refused. */
export interface WrittenAt {
  /** The Page's text as it is. */
  now: Node;
  views?: ViewWords;
  /** What comes before the words about one of them, counted from 0. */
  about?: (nth: number) => string;
  /** What others changed in the Page since the agent read it. */
  changes?: () => string;
  /** An excerpt of the Page as the agent may read it. */
  excerpt?: (text: string) => string;
}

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
   * Has passages of a Page say something else, or adds one at its end; the agent knows the text
   * with them. It takes as many from the first on as go together, and says how many that were.
   * Refused where one doesn't stand as the agent knows it.
   */
  write(
    pageId: string,
    passages: readonly Passage[],
    at: WrittenAt,
  ): { took: number; did: ReplacedPassages };
  /** What it knew of the Page before the call that is under way. */
  beforeCall(pageId: string): KnownPage | undefined;
  /** It was told how the text is now: it knows that, also when nothing comes of its call. */
  wasTold(pageId: string, text: Node): void;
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
    const keep = (pageId: string, known: KnownPage) => {
      this.#kept.set(key(sessionId, pageId), known);
      known.text?.descendants((node) => {
        const file = attachmentOf(node);
        if (file) brought(file.id);
        return !node.isTextblock;
      });
    };
    const set = (pageId: string, known: KnownPage) => {
      if (learnt) learnt.set(pageId, known);
      else keep(pageId, known);
    };
    const beforeCall = (pageId: string) => this.#kept.get(key(sessionId, pageId));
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
      write: (pageId, passages, at) => {
        const page = get(pageId)!;
        const before = beforeCall(pageId)?.text ?? null;
        const { took, did, text } = written(page.text, passages, { ...at, before });
        set(pageId, { ...page, text });
        return { took, did };
      },
      beforeCall,
      wasTold: (pageId, text) => {
        const page = beforeCall(pageId);
        if (page) keep(pageId, { ...page, text });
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

/** What a change of passages does to the text as it is, and how the agent knows it then. */
function written(
  known: Node | null,
  passages: readonly Passage[],
  at: WrittenAt & { before: Node | null },
): { took: number; did: ReplacedPassages; text: Node | null } {
  const { now, views, about = () => "" } = at;
  const atEnd = passages.findIndex(({ old }) => !old?.trim());
  try {
    if (atEnd === 0) {
      const { new: words } = passages[0]!;
      if (!words.trim()) throw new ToolRefusal(`${about(0)}Say what to add in \`new\`.`);
      const text = known && addAtEnd(known, words, views).after;
      return { took: 1, did: addAtEnd(now, words, views), text };
    }
    if (known === null) throw new ToolRefusal("Read this Page first.");
    const inText = passages
      .slice(0, atEnd === -1 ? undefined : atEnd)
      .map(({ old = "", new: words }) => ({ old, new: words }));
    const { took, now: did, known: text } = replacePassages(known, now, inText, views);
    return { took, did, text };
  } catch (error) {
    if (!(error instanceof PassageError)) throw error;
    throw new ToolRefusal(about(error.nth) + whyNot(error, passages[error.nth]!.old ?? "", at));
  }
}

const aboutViewsGone =
  " What a View says goes by its Database, so it reads otherwise once a Property or a value there is renamed or deleted: read the Page again after that.";

/** Why a passage wasn't changed, so that the agent can put it right without reading all of the Page again. */
function whyNot(
  { why, closest, tag = "" }: PassageError,
  old: string,
  {
    before,
    views,
    changes = () => "Read the Page again, then change it.",
    excerpt = (text) => text,
  }: WrittenAt & { before: Node | null },
): string {
  switch (why) {
    case "several":
      return "These words stand there more than once. Take in more of what is around them.";
    case "changed":
      return `This passage was changed since you read it. ${changes()}`;
    case "unsayable":
      return "This passage can't be changed as Markdown: it is in a table with merged cells, say. Take less of the Page into it, or leave it to the person.";
    case "uneven":
      return `This would leave ${tag} without the tag that belongs to it, and both would become words of the text. Change the two in one call, each in a passage of its own: what is between them stays as it is and needn't be sent.`;
    case "missing": {
      if (before && standsIn(before, old, views)) {
        return "These words stood there until an earlier passage of this call changed them. Say both changes in one passage.";
      }
      const view = areOfView(old) ? aboutViewsGone : "";
      const rule =
        "Give them as read does. What a link to a Page says is that Page's title, and changes only with it.";
      if (!closest) {
        return `The Page didn't have these words when you last read any of it. ${rule} Or read it again.${view}`;
      }
      return `The Page didn't have these words when you last read any of it. ${rule}${view} They differ at ${JSON.stringify(closest.asked)}; this is how it goes there:\n${excerpt(closest.there)}`;
    }
  }
}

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
