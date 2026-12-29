// What a Session may see of Loom, and what of it it may change: the one place that decides it
// (docs/adr/0007-agents-see-one-project.md). Every tool of Loom's asks here and
// has no rule of its own; what it isn't given here, it can't tell from what isn't
// there. It is worked out anew for each call, since Pages move while a chat runs.

import {
  directlyIn,
  insideOf,
  pageIdFrom,
  pagesUnder,
  projectIdFrom,
  workspaceIdFrom,
  workspaceStateFacts,
  type Page,
  type PagePlace,
  type Project,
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
  /** Every Page but those in the Trash. */
  pages: () => readonly Page[];
  /** One of them, by its id. */
  pageById: (id: string) => Page | undefined;
  projects: () => readonly Project[];
  workspaces: () => readonly Workspace[];
  /** The Pages that hold an Attachment now, by their ids. */
  holding: (attachmentId: string) => readonly string[];
}

interface NamedPlace {
  id: string;
  name: string;
  address: string;
  place: PagePlace;
}

/**
 * Whether a Session sees and may change a Page that nobody mentioned to it: those of its
 * Project, its Workspaces' included. One in no Project has those of all, but only where
 * nothing else is in its reach, whatever else may go wrong.
 */
const isOwnOf = (session: Session, page: Page): boolean =>
  session.projectId === null ? session.toolSet === "pages" : page.projectId === session.projectId;

export class Sight {
  readonly #has: SightOptions;

  constructor(options: SightOptions) {
    this.#has = options;
  }

  /** Every Page the Session sees. */
  pages(): Page[] {
    return this.changeable();
  }

  /** The same as a question about any one of them, by its id. */
  seeing(): (pageId: string) => boolean {
    const seen = new Set(this.pages().map(({ id }) => id));
    return (pageId) => seen.has(pageId);
  }

  /**
   * Every Page the Session may change: its Project's, its Workspaces' included, or
   * without one those of all; and each Page the person mentions with what is in it at
   * this moment, whichever Project that is in. It sees no others so far; one it may only
   * read, as its Source will be, belongs in `pages` alone.
   */
  changeable(): Page[] {
    const session = this.#has.session();
    if (!session) return [];
    const all = this.#has.pages();
    // Across all Projects a Mention only says which Page is meant: it adds none.
    if (session.projectId === null) return all.filter((page) => isOwnOf(session, page));
    const picked = new Set(this.#has.mentioned());
    const mentioned = new Set<string>();
    for (const { id } of all) {
      if (!picked.has(id)) continue;
      mentioned.add(id);
      for (const inside of pagesUnder(all, id)) mentioned.add(inside.id);
    }
    return all.filter((page) => isOwnOf(session, page) || mentioned.has(page.id));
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
    return this.#named(address, () => this.pages());
  }

  /** One it sees and may change without a Mention: known without the list of them all. */
  #isOwn(page: Page): boolean {
    const session = this.#has.session();
    return session !== undefined && isOwnOf(session, page);
  }

  #named(address: string, among: () => readonly Page[]): Page {
    const id = pageIdFrom(address);
    if (id === null) {
      throw new ToolRefusal(
        "That isn't a Page's address, which looks like /pages/<id>. Look for the Page with find.",
      );
    }
    const page = this.#has.pageById(id);
    if (!page || !(this.#isOwn(page) || among().some((each) => each.id === id))) {
      const why =
        this.#has.session()?.projectId === null
          ? "It may be deleted."
          : "It may be in another Project, or deleted.";
      throw new ToolRefusal(`This chat sees no Page at /pages/${id}. ${why}`);
    }
    return page;
  }

  /** The same for a Page the Session wants to change, or to put something into. */
  pageToChange(address: string): Page {
    return this.#named(address, () => this.changeable());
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
   * Workspace, or its Project when it has none. A chat across all Projects has
   * neither, so there it has to be said.
   */
  place(where?: string): PagePlace {
    const session = this.#has.session();
    if (!session) throw new ToolRefusal("This chat is no longer in Loom.");
    const { projectId } = session;
    const own =
      projectId === null
        ? null
        : { ...directlyIn(projectId), workspaceId: session.workspaceId ?? null };
    const word = where?.trim().toLowerCase();
    if (own) {
      if (word === undefined) return own;
      if (word === "project") return { ...own, workspaceId: null };
      if (word === "workspace" && own.workspaceId !== null) return own;
    }
    if (where !== undefined && pageIdFrom(where) !== null) {
      return insideOf(this.pageToChange(where));
    }

    const named = this.#placesNamed(projectId);
    const id = workspaceIdFrom(where ?? "") ?? projectIdFrom(where ?? "");
    const meant = named.filter((each) =>
      id === null ? each.name.trim().toLowerCase() === word : each.id === id,
    );
    if (meant.length === 1) return meant[0]!.place;
    const kinds = own ? "open Workspace" : "Project or open Workspace";
    const why =
      where === undefined
        ? "This chat is in no Project, so say in `in` where the Page goes. Ask the person if you can't tell."
        : meant.length > 1
          ? `More than one ${kinds} is called that.`
          : "There's no such place for a Page.";
    const words = own ? `, “project”${own.workspaceId === null ? "" : ", “workspace”"}` : "";
    const names = named.map((each) => `- ${each.name}: ${each.address}`);
    throw new ToolRefusal(
      `${why} Name a Page by its address${words}, or ${own ? "an" : "a"} ${kinds}${names.length === 0 ? "; there are none now." : `:\n${asContent(names.join("\n"))}`}`,
    );
  }

  /** The places that go by a name: a Project's open Workspaces, or without one every Project and all of theirs. */
  #placesNamed(projectId: string | null): NamedPlace[] {
    const projects =
      projectId === null
        ? this.#has.projects().map(({ id, name }): NamedPlace => ({
            id,
            name,
            address: `/projects/${id}`,
            place: directlyIn(id),
          }))
        : [];
    const inReach = new Set(projectId === null ? projects.map(({ id }) => id) : [projectId]);
    const workspaces = this.#has
      .workspaces()
      .filter((each) => inReach.has(each.projectId) && !workspaceStateFacts[each.state].ended)
      .map((each): NamedPlace => ({
        id: each.id,
        name: each.title,
        address: `/workspaces/${each.id}`,
        place: { ...directlyIn(each.projectId), workspaceId: each.id },
      }));
    return [...projects, ...workspaces];
  }
}
