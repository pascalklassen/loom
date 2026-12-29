// What a Session may see of Loom, and what of it it may change: the one place that decides it
// (docs/adr/0007-agents-see-one-project.md). Every tool of Loom's asks here and
// has no rule of its own; what it isn't given here, it can't tell from what isn't
// there. It is worked out anew for each call, since Pages move while a chat runs.

import {
  insideOf,
  pageIdFrom,
  pagesUnder,
  workspaceIdFrom,
  workspacesFrom,
  workspaceStateFacts,
  type Page,
  type PagePlace,
  type Session,
  type Workspace,
} from "@loom/contract";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { asContent } from "./content.ts";

export interface SightOptions {
  /** The Session whose agent asks; undefined once it is gone. */
  session: () => Session | undefined;
  /**
   * The Pages the person picked for one of its messages, by their ids. Nothing else
   * widens what a Session sees: not what a message, a Page or a file says.
   */
  mentioned: () => readonly string[];
  /** The Page its Workspace was started from, by its id, whether or not that is still there. */
  source: () => string | null;
  /** Every Page but those in the Trash. */
  pages: () => readonly Page[];
  /** One of them, by its id. */
  pageById: (id: string) => Page | undefined;
  workspaces: () => readonly Workspace[];
  /** The Pages that hold an Attachment now, by their ids. */
  holding: (attachmentId: string) => readonly string[];
}

export class Sight {
  readonly #has: SightOptions;

  constructor(options: SightOptions) {
    this.#has = options;
  }

  /**
   * Every Page the Session sees: those it may change, its Source, and the Pages that
   * links to directly, as its text is at this moment. Nothing they link to, or hold.
   */
  pages(): Page[] {
    const all = this.#has.pages();
    const source = all.find(({ id }) => id === this.#has.source());
    if (!source) return this.changeable();
    const seen = new Set([source.id, ...source.linksTo]);
    for (const { id } of this.changeable()) seen.add(id);
    return all.filter(({ id }) => seen.has(id));
  }

  /**
   * Every Page the Session may change: its Project's, its Workspaces' included, and
   * each Page the person mentions with what is in it at this moment, whichever Project
   * that is in. One it may only read, as its Source elsewhere, is in `pages` alone.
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

  /** Its Project's, of which it sees and may change every one: known without the list of them all. */
  #isOwn(page: Page): boolean {
    return page.projectId === this.#has.session()?.projectId;
  }

  /** The Page at an address, if the Session sees it. One it doesn't is refused as one that isn't there. */
  page(address: string): Page {
    const id = pageIdFrom(address);
    if (id === null) {
      throw new ToolRefusal(
        "That isn't a Page's address, which looks like /pages/<id>. Look for the Page with find.",
      );
    }
    const page = this.#has.pageById(id);
    if (!page || !(this.#isOwn(page) || this.pages().some((each) => each.id === id))) {
      throw new ToolRefusal(
        `This chat sees no Page at /pages/${id}. It may be in another Project, or deleted.`,
      );
    }
    return page;
  }

  /** The same for a Page the Session wants to change, or to put something into. */
  pageToChange(address: string): Page {
    const page = this.page(address);
    if (this.#isOwn(page) || this.changeable().some(({ id }) => id === page.id)) return page;
    throw new ToolRefusal(
      "This chat can only read that Page: it is in another Project, and here only as what this Workspace was started from, or linked there. If it should change, the person can mention it with @.",
    );
  }

  /**
   * The Workspaces started from a Page the Session sees, the newest first; how one is
   * doing only where it is of the Session's own Project.
   */
  workspacesFrom({ id }: Page): { title: string; workspace: Workspace | null }[] {
    const own = this.#has.session()?.projectId;
    return workspacesFrom(this.#has.workspaces(), id).map((workspace) => ({
      title: workspace.title,
      workspace: workspace.projectId === own ? workspace : null,
    }));
  }

  /**
   * The same for a Page the Session wants to put another beside. That changes what
   * holds them both, which the right to a mentioned Page doesn't reach.
   */
  pageToStandBeside(address: string): Page {
    const page = this.pageToChange(address);
    const isWithin = this.#isOwn(page) || this.changeable().some(({ id }) => id === page.parentId);
    if (!isWithin) {
      throw new ToolRefusal(
        "This chat may change that Page and what is in it, but put nothing beside it. Put it inside that Page, or elsewhere.",
      );
    }
    return page;
  }

  /** Whether a Page the Session sees holds this Attachment. */
  holdsAttachment(attachmentId: string): boolean {
    const holding = new Set(this.#has.holding(attachmentId));
    return holding.size > 0 && this.pages().some(({ id }) => holding.has(id));
  }

  /**
   * Where the Session may put a Page. Without words for it that is its own
   * Workspace, or its Project when it has none.
   */
  place(where?: string): PagePlace {
    const session = this.#has.session();
    if (!session) throw new ToolRefusal("This chat is no longer in Loom.");
    const { projectId, workspaceId: own = null } = session;
    const directly = { projectId, workspaceId: null, parentId: null };
    if (where === undefined) return { ...directly, workspaceId: own };
    const word = where.trim().toLowerCase();
    if (word === "project") return directly;
    if (word === "workspace" && own !== null) return { ...directly, workspaceId: own };
    if (pageIdFrom(where) !== null) return insideOf(this.pageToChange(where));

    const open = this.#has
      .workspaces()
      .filter((each) => each.projectId === projectId && !workspaceStateFacts[each.state].ended);
    const id = workspaceIdFrom(where);
    const meant = open.filter((each) =>
      id === null ? each.title.trim().toLowerCase() === word : each.id === id,
    );
    if (meant.length === 1) return { ...directly, workspaceId: meant[0]!.id };
    const why =
      meant.length > 1
        ? "More than one open Workspace is called that."
        : "There's no such place for a Page.";
    const names = open.map((each) => `- ${each.title}: /workspaces/${each.id}`);
    throw new ToolRefusal(
      `${why} Name a Page by its address, “project”${own === null ? "" : ", “workspace”"}, or an open Workspace${names.length === 0 ? "; there are none now." : `:\n${asContent(names.join("\n"))}`}`,
    );
  }
}
