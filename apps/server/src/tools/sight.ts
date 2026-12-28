// What a Session may see of Loom: the one place that decides it
// (docs/adr/0007-agents-see-one-project.md). Every tool of Loom's asks here and
// has no rule of its own; what it isn't given here, it can't tell from what isn't
// there. It is worked out anew for each call, since Pages move while a chat runs.

import { pageIdFrom, pagesUnder, type Page, type Session } from "@loom/contract";
import { ToolRefusal } from "../agents/agent-tool.ts";

export interface SightOptions {
  /** The Session whose agent asks; undefined once it is gone. */
  session: () => Session | undefined;
  /**
   * The Pages the person picked for one of its messages, by their ids. Nothing else
   * widens what a Session sees: not what a message, a Page or a file says.
   */
  mentioned: () => readonly string[];
  /** Every Page but those in the Trash. */
  pages: () => readonly Page[];
}

export class Sight {
  readonly #has: SightOptions;

  constructor(options: SightOptions) {
    this.#has = options;
  }

  /** Every Page the Session sees. */
  pages(): Page[] {
    return this.changeable();
  }

  /**
   * Every Page the Session may change: its Project's, its Workspaces' included, and
   * each Page the person mentions with what is in it at this moment, whichever Project
   * that is in. It sees no others so far; one it may only read, as its Source will be,
   * belongs in `pages` alone.
   */
  changeable(): Page[] {
    const session = this.#has.session();
    if (!session) return [];
    const all = this.#has.pages();
    const picked = new Set(this.#has.mentioned());
    const mentioned = new Set<string>();
    for (const { id } of all) {
      if (!picked.has(id)) continue;
      mentioned.add(id);
      for (const inside of pagesUnder(all, id)) mentioned.add(inside.id);
    }
    return all.filter(({ id, projectId }) => projectId === session.projectId || mentioned.has(id));
  }

  /**
   * The Pages that those it sees link to, by their ids, whatever Project they are
   * in: a Session may know their titles, and no more unless it sees them too. One
   * that is deleted isn't among them, whether it can come back or not.
   */
  linked(): ReadonlyMap<string, Page> {
    const ids = new Set(this.pages().flatMap(({ linksTo }) => linksTo));
    return new Map(
      this.#has
        .pages()
        .filter(({ id }) => ids.has(id))
        .map((page) => [page.id, page]),
    );
  }

  /** The Page at an address, if the Session sees it. One it doesn't is refused as one that isn't there. */
  page(address: string): Page {
    const id = pageIdFrom(address);
    if (id === null) {
      throw new ToolRefusal(
        "That isn't a Page's address, which looks like /pages/<id>. Look for the Page with find.",
      );
    }
    const page = this.pages().find((candidate) => candidate.id === id);
    if (!page) {
      throw new ToolRefusal(
        `This chat sees no Page at /pages/${id}. It may be in another Project, or deleted.`,
      );
    }
    return page;
  }
}
