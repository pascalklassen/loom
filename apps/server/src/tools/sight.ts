// What a Session may see of Loom, and what of it it may change: the one place that decides it
// (docs/adr/0007-agents-see-one-project.md). Every tool of Loom's asks here and
// has no rule of its own; what it isn't given here, it can't tell from what isn't
// there. It is worked out anew for each call, since Pages move while a chat runs.

import {
  directlyIn,
  insideOf,
  pageIdFrom,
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
  /** Every Page but those in the Trash. */
  pages: () => readonly Page[];
  /** One of them, by its id. */
  pageById: (id: string) => Page | undefined;
  projects: () => readonly Project[];
  workspaces: () => readonly Workspace[];
}

interface NamedPlace {
  id: string;
  name: string;
  address: string;
  place: PagePlace;
}

/**
 * Whether a Session sees a Page: those of its Project, its Workspaces' included.
 * One in no Project sees those of all, but only where nothing else is in its reach,
 * whatever else may go wrong.
 */
const sees = (session: Session, page: Page): boolean =>
  session.projectId === null ? session.toolSet === "pages" : page.projectId === session.projectId;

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
      const why =
        session?.projectId === null
          ? "It may be deleted."
          : "It may be in another Project, or deleted.";
      throw new ToolRefusal(`This chat sees no Page at /pages/${id}. ${why}`);
    }
    return page;
  }

  /** The same for a Page the Session wants to change. It may change all it sees so far. */
  pageToChange(address: string): Page {
    return this.page(address);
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

    const named = this.#named(projectId);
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
  #named(projectId: string | null): NamedPlace[] {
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
