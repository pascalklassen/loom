// What a Session may see of Loom, and what of it it may change: the one place that decides it
// (docs/adr/0007-agents-see-one-project.md). Every tool of Loom's asks here and
// has no rule of its own; what it isn't given here, it can't tell from what isn't
// there. It is worked out anew for each call, since Pages move while a chat runs.

import {
  insideOf,
  pageIdFrom,
  workspaceIdFrom,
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
  /** Every Page but those in the Trash. */
  pages: () => readonly Page[];
  /** One of them, by its id. */
  pageById: (id: string) => Page | undefined;
  workspaces: () => readonly Workspace[];
  /** The Pages that hold an Attachment now, by their ids. */
  holding: (attachmentId: string) => readonly string[];
}

/** Whether a Session sees a Page: those of its Project, its Workspaces' included. */
const sees = (session: Session, page: Page): boolean => page.projectId === session.projectId;

export class Sight {
  readonly #has: SightOptions;

  constructor(options: SightOptions) {
    this.#has = options;
  }

  /** Every Page the Session sees. */
  pages(): Page[] {
    const session = this.#has.session();
    if (!session) return [];
    return this.#has.pages().filter((page) => sees(session, page));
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
    const session = this.#has.session();
    const page = this.#has.pageById(id);
    if (!page || !session || !sees(session, page)) {
      throw new ToolRefusal(
        `This chat sees no Page at /pages/${id}. It may be in another Project, or deleted.`,
      );
    }
    return page;
  }

  /** The same for a Page the Session wants to change. It may change all it sees so far. */
  pageToChange(address: string): Page {
    return this.page(address);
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
