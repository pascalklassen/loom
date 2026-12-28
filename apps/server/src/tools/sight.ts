// What a Session may see of Loom: the one place that decides it
// (docs/adr/0007-agents-see-one-project.md). Every tool of Loom's asks here and
// has no rule of its own; what it isn't given here, it can't tell from what isn't
// there. It is worked out anew for each call, since Pages move while a chat runs.

import { pageIdFrom, type Page, type Session } from "@loom/contract";
import { ToolRefusal } from "../agents/agent-tool.ts";

export interface SightOptions {
  /** The Session whose agent asks; undefined once it is gone. */
  session: () => Session | undefined;
  /** Every Page but those in the Trash. */
  pages: () => readonly Page[];
}

export class Sight {
  readonly #has: SightOptions;

  constructor(options: SightOptions) {
    this.#has = options;
  }

  /** Every Page the Session sees: its Project's, its Workspaces' included. */
  pages(): Page[] {
    const session = this.#has.session();
    if (!session) return [];
    return this.#has.pages().filter(({ projectId }) => projectId === session.projectId);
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
