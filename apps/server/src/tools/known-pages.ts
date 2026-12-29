// What each Session's agent knows of the Pages it has read: an agent changes only
// what it knows, and only as long as it still stands there
// (docs/adr/0008-pages-live-in-looms-database.md). Kept in memory alone, so that
// after a restart, or once Loom is taken back to a backup, it reads a Page again.

import type { Page } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";

export interface KnownPage {
  title: string;
  /** Null while it has seen only its title, in a list. */
  text: Node | null;
}

/** What one Session's agent knows. */
export interface Known {
  get(pageId: string): KnownPage | undefined;
  set(pageId: string, known: KnownPage): void;
  /** A list named the Page. */
  saw(page: Page): void;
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
      saw: ({ id, title }) => set(id, { title, text: get(id)?.text ?? null }),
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
