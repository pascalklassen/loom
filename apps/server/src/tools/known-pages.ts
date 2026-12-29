// What each Session's agent knows of the Pages it has read: an agent changes only
// what it knows, and only as long as it still stands there
// (docs/adr/0008-pages-live-in-looms-database.md). Kept in memory alone, so that
// after a restart, or once Loom is taken back to a backup, it reads a Page again.

import type { DatabaseSetup, Page, StoredValue } from "@loom/contract";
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
}

/** How many are kept over all Sessions, those used last; of any other the agent is told to read it again. */
const mostKept = 2000;

export class KnownPages {
  /** By Session and Page, the one used longest ago first. */
  readonly #kept = new Map<string, KnownPage>();

  of(sessionId: string): Known {
    const get = (pageId: string) => this.#kept.get(key(sessionId, pageId));
    const set = (pageId: string, known: KnownPage) => this.#set(key(sessionId, pageId), known);
    return {
      get,
      set,
      saw: ({ id, title }, values = get(id)?.values) =>
        set(id, { ...get(id), title, text: get(id)?.text ?? null, values }),
    };
  }

  /** Every Session has to read this Page again before it changes it. */
  forget(pageId: string): void {
    for (const each of this.#kept.keys())
      if (each.endsWith(key("", pageId))) this.#kept.delete(each);
  }

  #set(at: string, known: KnownPage): void {
    this.#kept.delete(at);
    this.#kept.set(at, known);
    for (const oldest of this.#kept.keys()) {
      if (this.#kept.size <= mostKept) return;
      this.#kept.delete(oldest);
    }
  }
}

const key = (sessionId: string, pageId: string): string => `${sessionId} ${pageId}`;
