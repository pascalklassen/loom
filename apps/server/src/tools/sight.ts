// What a Session may see of Loom, and what of it it may change: the one place that decides it
// (docs/adr/0007-agents-see-one-project.md). Every tool of Loom's asks here and
// has no rule of its own; what it isn't given here, it can't tell from what isn't
// there. It is worked out anew for each call, since Pages move while a chat runs.
//
// What a Formula gives out of Pages it doesn't see is left out as that is worked out, by
// the same `seeing`. A tool that picks or sorts rows by a Property asks `goesByUnseen`
// first; the words for a Formula's line are in formula-lines.ts.

import { isDeepStrictEqual } from "node:util";
import {
  commitTitle,
  deletedName,
  directlyIn,
  insideOf,
  linkAddressOf,
  linkedFilePath,
  pageIdFrom,
  pageTitle,
  partName,
  pagesUnder,
  projectIdFrom,
  workspaceIdFrom,
  workspacesFrom,
  workspaceStateFacts,
  type CheckoutRef,
  type FileNow,
  type FileNowInput,
  type LinkTarget,
  type Page,
  type PageAuthor,
  type PagePlace,
  type Project,
  type Session,
  type TrashEntry,
  type Workspace,
  type WorkspaceState,
  type LinesSaid,
} from "@loom/contract";
import type { WorkedOut } from "@loom/databases";
import type { FileLinkIn, NameOf } from "@loom/pages";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { filesNow, linkKey, type FilesNow } from "../files/files-now.ts";
import { dayAt } from "../today.ts";
import { asContent, linkTo, oneLine } from "./content.ts";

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
  /** Every Project but those in the Trash. */
  projects: () => readonly Project[];
  /** Every Workspace and every Session, also of a Project in the Trash. */
  workspaces: () => readonly Workspace[];
  sessions: () => readonly Session[];
  /** Where a file is today that was linked. */
  fileNow: (link: FileNowInput) => Promise<FileNow>;
  /** The Pages that hold an Attachment now, by their ids. */
  holding: (attachmentId: string) => readonly string[];
}

/**
 * Whether these rows can't be picked or sorted by a Property, for a Session that `worked`
 * is worked out for: where a Formula gives one of them something it isn't told, which rows
 * there are, or their order, would tell it (docs/adr/0009-one-formula-language-of-looms-own.md).
 * What is `kept`, as a View's filter is, goes on for rows that are yet to come. So there it
 * is enough that the Formula has to do with a Database the Session doesn't see.
 */
export const goesByUnseen = (
  { failureOf, namesUnseen }: Pick<WorkedOut, "failureOf" | "namesUnseen">,
  propertyId: string,
  rows: readonly Pick<Page, "id">[],
  { kept = false }: { kept?: boolean } = {},
): boolean =>
  (kept && namesUnseen(propertyId).problem) ||
  rows.some(({ id }) => failureOf(id, propertyId)?.hidden);

/** So long a tool waits for git to find files that were moved. */
const findsFilesForMs = 5_000;

/** How many Workspaces are named to an agent that asked for one that isn't there. */
const namedAtMost = 20;

const stateWords: Record<WorkspaceState, string> = {
  creating: "being made",
  "setting-up": "its setup runs",
  "setup-failed": "its setup failed",
  open: "open",
  landing: "landing",
  closing: "closing",
  "close-failed": "couldn't be closed",
  closed: "closed without landing",
  failed: "couldn't be made",
};
/** Of one that landed with what it changed, its Result, or else the commit's title. */
export function howItIsDoing({ title, state, landing, result }: Workspace): string {
  if (!landing) return stateWords[state];
  const day = `landed on ${dayAt(landing.at)}`;
  return result?.state === "written"
    ? `${day}. ${result.text.replaceAll(/\s+/g, " ")}`
    : `${day} as “${oneLine(commitTitle({ title, landing }))}”`;
}

interface NamedPlace {
  id: string;
  name: string;
  address: string;
  place: PagePlace;
}

/**
 * Whether a Page, a Workspace or a chat is a Session's own, which it sees without a
 * Mention, and may change if it is a Page: those of its Project, its Workspaces'
 * included. One in no Project has those of all, but only where nothing else is in its
 * reach, whatever else may go wrong.
 */
const isOwnOf = (session: Session, thing: { projectId: string | null }): boolean =>
  session.projectId === null ? session.toolSet === "pages" : thing.projectId === session.projectId;

type DeletedPages = Extract<TrashEntry, { kind: "page" | "rows" }>;

export class Sight {
  readonly #has: SightOptions;

  constructor(options: SightOptions) {
    this.#has = options;
  }

  /**
   * Every Page the Session sees: those it may change, its Source, and the Pages that
   * links to directly, in its text or a Property, as it is at this moment. Nothing they
   * link to, or hold.
   */
  pages(): Page[] {
    const source = this.source();
    if (!source) return this.changeable();
    const seen = new Set([source.id, ...source.linksTo]);
    for (const { id } of this.changeable()) seen.add(id);
    return this.#has.pages().filter(({ id }) => seen.has(id));
  }

  /** Its Source, if it has one that isn't deleted. */
  source(): Page | undefined {
    return this.#has.pages().find(({ id }) => id === this.#has.source());
  }

  /** The same as a question about any one of them, by its id. */
  seeing(): (pageId: string) => boolean {
    const seen = new Set(this.pages().map(({ id }) => id));
    return (pageId) => seen.has(pageId);
  }

  /**
   * Every Page the Session may change: its Project's, its Workspaces' included, or
   * without one those of all; and each Page the person mentions with what is in it at
   * this moment, whichever Project that is in. One it may only read, as its Source
   * elsewhere, is in `pages` alone.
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

  /**
   * Where the files of these links are today, of its own Project and only in a chat that
   * opens files: any other says no more than the link does. One that takes git too long
   * is left out.
   */
  async filesNow(links: readonly FileLinkIn[]): Promise<FilesNow> {
    const session = this.#has.session();
    const projectId = session?.projectId ?? null;
    if (projectId === null || session?.toolSet !== "everything") return new Map();
    const { workspaceId } = session;
    const checkout: CheckoutRef = workspaceId ? { workspaceId } : { projectId };
    const own = links.filter(({ to }) => to.projectId === projectId);
    const fileNow = async ({ to, words }: FileLinkIn) => {
      const file = await this.#has.fileNow({ checkout, path: to.path, lines: to.lines, words });
      // Elsewhere than in its own copy of the code it couldn't read it.
      return file.state === "there" && isDeepStrictEqual(file.checkout, checkout) ? file : null;
    };
    return filesNow(own, fileNow, { forMs: findsFilesForMs });
  }

  /**
   * What a link says to the Session, one it finds in a Page it sees, or null when what
   * it leads to is deleted, for good or not. Of a Page that is the title, of a
   * Workspace and a chat the name, whatever Project they are in. Of a file it is the
   * path, with the Project's name if it is another's: today's, where `files` has it.
   */
  linkNames(
    files: FilesNow = new Map(),
  ): (to: LinkTarget, words?: LinesSaid | null) => string | null {
    const own = this.#has.session()?.projectId;
    const projects = new Map(this.#has.projects().map((project) => [project.id, project]));
    const pages = this.linked();
    const things = { workspace: this.#has.workspaces(), chat: this.#has.sessions() };
    const isThere = this.#isThere();
    const sees = this.seeing();
    return (to, words) => {
      if (to.kind === "page") {
        const page = pages.get(to.id);
        // What a block of it says is no name, but words of a Page it may not see.
        const part = sees(to.id) ? page?.parts?.find(({ id }) => id === to.part) : undefined;
        return page
          ? partName(part ? pageTitle(page) : page.title.trim(), part?.words ?? "")
          : null;
      }
      if (to.kind === "file") {
        const file = linkedFilePath(files.get(linkKey(to, words)) ?? to);
        const project = to.projectId === own ? undefined : projects.get(to.projectId);
        return project ? `${file} in ${project.name}` : file;
      }
      const thing = things[to.kind].find(({ id }) => id === to.id);
      return thing && isThere(thing) ? thing.title : null;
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
   * How the Workspaces it sees are that these links lead to, a line for each. Of one
   * it doesn't see a link says no more than its name.
   */
  workspacesBehind(links: readonly LinkTarget[]): string[] {
    const seen = this.#seenOf(this.#has.workspaces());
    return links.flatMap((to) => {
      const workspace = to.kind === "workspace" && seen.find(({ id }) => id === to.id);
      return workspace ? [inOneLine(workspace)] : [];
    });
  }

  /** Those of these Workspaces or chats that the Session sees. */
  #seenOf<Thing extends Workspace | Session>(things: readonly Thing[]): Thing[] {
    const session = this.#has.session();
    const isThere = this.#isThere();
    return session ? things.filter((thing) => isOwnOf(session, thing) && isThere(thing)) : [];
  }

  /** Whether a Workspace or a chat isn't in the Trash with its Project. A chat across all goes with none. */
  #isThere(): (thing: Workspace | Session) => boolean {
    const projects = new Set(this.#has.projects().map(({ id }) => id));
    return ({ projectId }) => projectId === null || projects.has(projectId);
  }

  /**
   * Refuses a link the Session wants to write unless it may know all that the link
   * then says: a Page, a Workspace or a chat it sees, a file of its own Project if it
   * opens files. What is hidden is refused as what isn't there.
   */
  mayLink(to: LinkTarget): void {
    const session = this.#has.session();
    if (to.kind === "page") return void this.page(to.id);
    const address = linkAddressOf(to);
    if (to.kind === "file") {
      if (!session?.projectId || session.toolSet !== "everything") {
        throw new ToolRefusal("This chat opens no files, so it can't link to one.");
      }
      if (to.projectId === session.projectId) return;
      throw new ToolRefusal(
        `${address} is no file of this chat's Project, whose files are at /projects/${session.projectId}/files/<path>.`,
      );
    }
    if (to.kind === "workspace") {
      const seen = this.#seenOf(this.#has.workspaces());
      if (seen.some(({ id }) => id === to.id)) return;
      const names = seen.slice(0, namedAtMost).map(inOneLine);
      const newest =
        session?.projectId === null
          ? "These are the newest"
          : "These are the newest of this Project";
      throw new ToolRefusal(
        `This chat sees no Workspace at ${address}. ${this.whyUnseen()}${names.length === 0 ? "" : ` ${newest}:\n${asContent(names.join("\n"))}`}`,
      );
    }
    if (this.#seenOf(this.#has.sessions()).some(({ id }) => id === to.id)) return;
    throw new ToolRefusal(`This chat sees no chat at ${address}. ${this.whyUnseen()}`);
  }

  /** One it sees and may change without a Mention: known without the list of them all. */
  #isOwn(page: Page): boolean {
    const session = this.#has.session();
    return session !== undefined && isOwnOf(session, page);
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
      throw new ToolRefusal(`This chat sees no Page at /pages/${id}. ${this.whyUnseen()}`);
    }
    return page;
  }

  /** Why the Session may not see what it asked for, the same whether that is hidden or not there. */
  whyUnseen(): string {
    return this.#has.session()?.projectId === null
      ? "It may be deleted."
      : "It may be in another Project, or deleted.";
  }

  /** Whether the Session may change this Page that it sees. */
  mayChange(page: Page): boolean {
    return this.#isOwn(page) || this.changeable().some(({ id }) => id === page.id);
  }

  /**
   * What is said behind a number of Pages in one the Session sees: nothing where it sees
   * all that is in there. Elsewhere it is the same whether or not there are more.
   */
  asFarAsSeen(within: Page): "" | " that this chat sees" {
    return this.mayChange(within) ? "" : " that this chat sees";
  }

  /** The same as `page`, for one the Session wants to change, or to put something into. */
  pageToChange(address: string): Page {
    const page = this.page(address);
    if (this.mayChange(page)) return page;
    throw new ToolRefusal(
      "This chat can only read that Page: it is in another Project, and here only as what this Workspace was started from, or linked there. If it should change, the person can mention it with @.",
    );
  }

  /**
   * The Workspaces started from a Page the Session sees, the newest first; how one is
   * doing only where it is of the Session's own Project, or the chat is across them all.
   */
  workspacesFrom({ id }: Page): { title: string; workspace: Workspace | null }[] {
    const session = this.#has.session();
    return workspacesFrom(this.#has.workspaces(), id).map((workspace) => ({
      title: workspace.title,
      workspace: session && isOwnOf(session, workspace) ? workspace : null,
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

  /**
   * What is in the Trash of what Claude put there: of its own Pages in whichever chat, and
   * elsewhere, as in a Page that was mentioned, only what it deleted itself. What the person
   * deleted is gone for it.
   */
  deleted(entries: readonly TrashEntry[]): DeletedPages[] {
    const session = this.#has.session();
    if (!session) return [];
    const projects = new Set(this.#has.projects().map(({ id }) => id));
    return entries
      .filter((entry) => entry.kind === "page" || entry.kind === "rows")
      .filter(
        ({ by, pages: [page] }) =>
          by.kind === "session" &&
          projects.has(page!.projectId) &&
          (isOwnOf(session, page!) || by.sessionId === session.id),
      );
  }

  /** The chats it sees, by their names alone, the one last changed first. */
  chats(): { id: string; title: string; updatedAt: number; where: string }[] {
    const own = this.#has.session();
    const workspaces = new Map(this.#has.workspaces().map((each) => [each.id, each]));
    const projects = new Map(this.#has.projects().map((each) => [each.id, each]));
    return this.#seenOf(this.#has.sessions())
      .toSorted((a, b) => b.updatedAt - a.updatedAt)
      .map(({ id, title, updatedAt, workspaceId, projectId }) => {
        const workspace = workspaceId === undefined ? undefined : workspaces.get(workspaceId);
        const project = own?.projectId === null ? projects.get(projectId ?? "") : undefined;
        const where = [
          ...(id === own?.id ? [", this one"] : []),
          ...(project ? [`, in the Project ${oneLine(project.name)}`] : []),
          ...(workspace
            ? [
                `, in the Workspace ${linkTo({ kind: "workspace", id: workspace.id }, workspace.title)}`,
              ]
            : []),
        ].join("");
        return { id, title, updatedAt, where };
      });
  }

  /** The Workspaces it sees and how each is doing, the newest first. */
  workspaces(): { title: string; line: string }[] {
    return this.#seenOf(this.#has.workspaces())
      .toSorted((a, b) => b.createdAt - a.createdAt)
      .map((each) => ({ title: each.title, line: inOneLine(each).slice(2) }));
  }

  /** Who did something, as the Session's agent is told. */
  authorInWords(by: PageAuthor): string {
    if (by.kind === "person") return "the person";
    if (by.kind === "loom") return "Loom";
    return by.sessionId === this.#has.session()?.id ? "you" : "Claude in another chat";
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

/** A Workspace as the chats that see it get it. */
const inOneLine = (workspace: Workspace): string =>
  `- ${linkTo({ kind: "workspace", id: workspace.id }, workspace.title)}: ${howItIsDoing(workspace)}`;
