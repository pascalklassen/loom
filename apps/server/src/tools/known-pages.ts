// What each Session's agent knows of the Pages it has read: an agent changes only
// what it knows, and only as long as it still stands there
// (docs/adr/0008-pages-live-in-looms-database.md). Kept in memory alone, so that
// after a restart, or once Loom is taken back to a backup, it reads a Page again.

import type { DatabaseSetup, Page, StoredValue } from "@loom/contract";
import { attachmentOf } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";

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
  saw(page: Page, values?: KnownValues): void;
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
    const get = (pageId: string) => this.#kept.get(key(sessionId, pageId));
    const brought = (attachmentId: string) => this.#seen.set(key(sessionId, attachmentId), true);
    const set = (pageId: string, known: KnownPage) => {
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
