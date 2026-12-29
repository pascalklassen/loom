// What a Session may see of Loom, and what of it it may change: the one place that decides it
// (docs/adr/0007-agents-see-one-project.md). Every tool of Loom's asks here and
// has no rule of its own; what it isn't given here, it can't tell from what isn't
// there. It is worked out anew for each call, since Pages move while a chat runs.

import { isDeepStrictEqual } from "node:util";
import {
  deletedName,
  insideOf,
  linesInWords,
  linkAddressOf,
  pageIdFrom,
  workspaceIdFrom,
  workspaceStateFacts,
  type CheckoutRef,
  type FileNow,
  type FileNowInput,
  type LinkTarget,
  type Page,
  type PagePlace,
  type Project,
  type Session,
  type Workspace,
} from "@loom/contract";
import type { FileLinkIn, NameOf } from "@loom/pages";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { asContent, linkTo, oneLine } from "./content.ts";

export interface SightOptions {
  /** The Session whose agent asks; undefined once it is gone. */
  session: () => Session | undefined;
  /** Every Page but those in the Trash. */
  pages: () => readonly Page[];
  /** One of them, by its id. */
  pageById: (id: string) => Page | undefined;
  /** Every Project but those in the Trash. */
  projects: () => readonly Project[];
  /** Every Workspace and every Session, also of a Project in the Trash. */
  workspaces: () => readonly Workspace[];
  sessions: () => readonly Session[];
  /** Where a file is today that was linked. */
  fileNow: (link: FileNowInput) => Promise<FileNow>;
}

/** Where linked files are, by the link (`linkKey`). */
export type FilesNow = ReadonlyMap<string, Extract<FileNow, { state: "there" }>>;

/** Links to the same lines may have been made at different times, and mean others today. */
export const linkKey = (to: LinkTarget, words: string | null = null): string =>
  JSON.stringify([linkAddressOf(to), words]);

/** So long a tool waits for git to find files that were moved. */
const findsFilesForMs = 5_000;

/** How many Workspaces are named to an agent that asked for one that isn't there. */
const namedAtMost = 20;

const stateInWords = ({ state, landing }: Workspace): string => {
  switch (state) {
    case "creating":
    case "setting-up":
      return "being set up";
    case "setup-failed":
      return "its setup failed";
    case "open":
    case "landing":
    case "closing":
      return state;
    case "close-failed":
      return "closing it failed";
    case "closed":
      return landing ? "landed" : "closed without landing";
    case "failed":
      return "couldn't start";
  }
};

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

  /**
   * Where the files of these links are today, of its own Project and only in a chat that
   * opens files: any other says no more than the link does. One that takes git too long
   * is left out.
   */
  async filesNow(links: readonly FileLinkIn[]): Promise<FilesNow> {
    const found = new Map<string, Extract<FileNow, { state: "there" }>>();
    const session = this.#has.session();
    if (session?.toolSet !== "everything") return found;
    const { projectId, workspaceId } = session;
    const checkout: CheckoutRef = workspaceId ? { workspaceId } : { projectId };
    const looking = links
      .filter(({ to }) => to.projectId === projectId)
      .map(async ({ to, words }) => {
        const file = await this.#has.fileNow({ checkout, path: to.path, lines: to.lines, words });
        // Elsewhere than in its own copy of the code it couldn't read it.
        if (file.state !== "there" || !isDeepStrictEqual(file.checkout, checkout)) return;
        found.set(linkKey(to, words), file);
      });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const longEnough = new Promise((resolve) => (timer = setTimeout(resolve, findsFilesForMs)));
    await Promise.race([Promise.all(looking), longEnough]);
    clearTimeout(timer);
    return new Map(found);
  }

  /**
   * What a link says to the Session, one it finds in a Page it sees, or null when what
   * it leads to is deleted, for good or not. Of a Page that is the title, of a
   * Workspace and a chat the name, whatever Project they are in. Of a file it is the
   * path, with the Project's name if it is another's: today's, where `files` has it.
   */
  linkNames(files: FilesNow = new Map()): (to: LinkTarget, words?: string | null) => string | null {
    const own = this.#has.session()?.projectId;
    const projects = new Map(this.#has.projects().map((project) => [project.id, project]));
    const pages = this.linked();
    const things = { workspace: this.#has.workspaces(), chat: this.#has.sessions() };
    return (to, words) => {
      if (to.kind === "page") return pages.get(to.id)?.title.trim() ?? null;
      if (to.kind === "file") {
        const { path, lines } = files.get(linkKey(to, words)) ?? to;
        const file = path + (lines ? `:${linesInWords(lines)}` : "");
        const project = to.projectId === own ? undefined : projects.get(to.projectId);
        return project ? `${file} in ${project.name}` : file;
      }
      const thing = things[to.kind].find(({ id }) => id === to.id);
      return thing && projects.has(thing.projectId) ? thing.title : null;
    };
  }

  /** The same as words in Markdown: one line, and of what is deleted only that. */
  linkWords(files?: FilesNow): NameOf {
    const nameOf = this.linkNames(files);
    return (to, words) => {
      const name = nameOf(to, words);
      if (name === null) return to.kind === "file" ? "" : deletedName[to.kind];
      return oneLine(name) || "Untitled";
    };
  }

  /**
   * How the Workspaces of its own Project are that these links lead to, a line for
   * each. Of one elsewhere a link says no more than its name.
   */
  workspacesBehind(links: readonly LinkTarget[]): string[] {
    const own = this.#ownWorkspaces();
    return links.flatMap((to) => {
      const workspace = to.kind === "workspace" && own.find(({ id }) => id === to.id);
      return workspace ? [inOneLine(workspace)] : [];
    });
  }

  #ownWorkspaces(): Workspace[] {
    const session = this.#has.session();
    return this.#has.workspaces().filter(({ projectId }) => projectId === session?.projectId);
  }

  /**
   * Refuses a link the Session wants to write unless it may know all that the link
   * then says: a Page it sees, a Workspace or a chat of its own Project, a file of that
   * if it opens files. What is hidden is refused as what isn't there.
   */
  mayLink(to: LinkTarget): void {
    const session = this.#has.session();
    if (to.kind === "page") return void this.page(to.id);
    const address = linkAddressOf(to);
    if (to.kind === "file") {
      if (session?.toolSet !== "everything") {
        throw new ToolRefusal("This chat opens no files, so it can't link to one.");
      }
      if (to.projectId === session.projectId) return;
      throw new ToolRefusal(
        `${address} is no file of this chat's Project, whose files are at /projects/${session.projectId}/files/<path>.`,
      );
    }
    if (to.kind === "workspace") {
      const own = this.#ownWorkspaces();
      if (own.some(({ id }) => id === to.id)) return;
      const names = own.slice(0, namedAtMost).map(inOneLine);
      throw new ToolRefusal(
        `This chat sees no Workspace at ${address}. It may be in another Project, or deleted.${names.length === 0 ? "" : ` These are the newest of this Project:\n${asContent(names.join("\n"))}`}`,
      );
    }
    const isOwn = ({ id, projectId }: Session) => id === to.id && projectId === session?.projectId;
    if (this.#has.sessions().some(isOwn)) return;
    throw new ToolRefusal(
      `This chat sees no chat at ${address}. It may be in another Project, or deleted.`,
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

/** A Workspace as its own Project's chats get it. Its Result joins its state here (#86). */
const inOneLine = (workspace: Workspace): string =>
  `- ${linkTo({ kind: "workspace", id: workspace.id }, workspace.title)}: ${stateInWords(workspace)}`;
