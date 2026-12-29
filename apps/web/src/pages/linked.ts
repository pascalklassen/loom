// What a link in a Page leads to, as Loom's lists have it now: another Page, a
// Workspace, a chat, or a file of a Project. What it is called, what became of it, and
// the way there.

import {
  deletedName,
  hasRepository,
  linkAddressOf,
  linkedFileName,
  pageTitle,
  workspaceActions,
  workspaceStateFacts,
  type LinkTarget,
  type Page,
  type Project,
  type Session,
  type TrashEntry,
  type Workspace,
} from "@loom/contract";
import type { NameOf } from "@loom/pages";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";
import { createContext, use } from "react";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { windowAddress } from "../shell/copy-link.ts";
import { chatLink, pageLink, workspaceLink, type Checkout } from "../shell/links.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { fileLink } from "../workbench/file-link.ts";
import type { CodePlace } from "../workbench/place.ts";
import { workspaceStateLabel } from "../workspaces/workspace-summary.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { pagesQuery } from "./pages-query.ts";

/** What there is to link to. A list is undefined until it is there. */
export interface Linkable {
  pages: readonly Page[] | undefined;
  trash: readonly TrashEntry[] | undefined;
  projects: readonly Project[] | undefined;
  workspaces: readonly Workspace[] | undefined;
  sessions: readonly Session[] | undefined;
}

export function useLinkable(): Linkable {
  return {
    pages: useQuery(pagesQuery).data,
    trash: useQuery(trashQuery).data,
    projects: useQuery(projectsQuery).data,
    workspaces: useQuery(workspacesQuery).data,
    sessions: useQuery(sessionsQuery).data,
  };
}

/** The same at this moment, for the editor's own code. */
export const linkableNow = (queryClient: QueryClient): Linkable => ({
  pages: queryClient.getQueryData(pagesQuery.queryKey),
  trash: queryClient.getQueryData(trashQuery.queryKey),
  projects: queryClient.getQueryData(projectsQuery.queryKey),
  workspaces: queryClient.getQueryData(workspacesQuery.queryKey),
  sessions: queryClient.getQueryData(sessionsQuery.queryKey),
});

/** The Page a text belongs to, by its id: a file is opened from there (`checkoutOfFile`). */
export const PageOfTextContext = createContext<string | null>(null);
export const usePageOfText = (): string | null => use(PageOfTextContext);

export interface Linked {
  /** Null until the lists that say it are there. */
  name: string | null;
  /** A Page's own sign. */
  icon: string | null;
  /** Whether it is a Database, which has a sign of its own. */
  database: boolean;
  /** What became of it, in a word or two, where that is anything. */
  became: string | null;
  /** It is in the Trash, or gone for good. */
  deleted: boolean;
  /** Whether Loom has it, in the Trash too. */
  isThere: boolean;
  /** Where a click leads; null where there is nothing left. */
  link: NavigateOptions | null;
}

/** What `to` is now, for a link in the text of this Page. */
export function linkedOf(to: LinkTarget, linkable: Linkable, pageOfText: string | null): Linked {
  const { pages, trash, workspaces, sessions } = linkable;
  if (to.kind === "page") {
    const page = pages?.find(({ id }) => id === to.id);
    const removed = page ?? trash?.flatMap((entry) => entry.pages).find(({ id }) => id === to.id);
    // Until both lists are there, nothing says that it is gone.
    const deleted = !page && pages !== undefined && trash !== undefined;
    return {
      name: removed ? pageTitle(removed) : deleted ? deletedName.page : null,
      icon: removed?.icon ?? null,
      database: removed?.database ?? false,
      became: removed && deleted ? "deleted" : null,
      deleted,
      isThere: removed !== undefined,
      // Its own page says when it was deleted, and has the way back.
      link: pageLink(to),
    };
  }
  if (to.kind === "file") {
    const gone = isGone(to.projectId, linkable);
    return {
      name: linkedFileName(to),
      icon: null,
      database: false,
      became: gone ? "deleted" : null,
      deleted: gone,
      isThere: linkable.projects?.some(({ id }) => id === to.projectId) ?? false,
      link: fileLink(to, checkoutOfFile(to.projectId, pageOfText, linkable)),
    };
  }
  const list: readonly (Workspace | Session)[] | undefined =
    to.kind === "workspace" ? workspaces : sessions;
  const thing = list?.find(({ id }) => id === to.id);
  if (!thing) {
    const deleted = list !== undefined;
    const name = deleted ? deletedName[to.kind] : null;
    return { name, icon: null, database: false, became: null, deleted, isThere: false, link: null };
  }
  const deleted = isGone(thing.projectId, linkable);
  const workspace = to.kind === "workspace" ? (thing as Workspace) : null;
  const ended = workspace && workspaceStateFacts[workspace.state].ended;
  return {
    name: thing.title,
    icon: null,
    database: false,
    became: deleted ? "deleted" : ended ? workspaceStateLabel(workspace).toLowerCase() : null,
    deleted,
    isThere: true,
    link: workspace ? workspaceLink(workspace) : chatLink(thing as Session),
  };
}

/** Whether a Project is in the Trash or gone, and with it all that it held. */
const isGone = (projectId: string, { projects }: Linkable): boolean =>
  projects !== undefined && !projects.some(({ id }) => id === projectId);

// ---------------------------------------------------------------- files

/**
 * Whose files a Page is about: its Workspace's copy while that can be read, else its
 * Project's own. Null where there are none.
 */
export function checkoutOfPage(
  pageId: string | null,
  { pages, projects, workspaces }: Linkable,
): CodePlace | null {
  const page = pages?.find(({ id }) => id === pageId);
  const project = projects?.find(({ id }) => id === page?.projectId);
  if (!page || !project || !hasRepository(project)) return null;
  const workspace = workspaces?.find(({ id }) => id === page.workspaceId);
  const isOpen = workspace !== undefined && workspaceActions(workspace).changes.allowed;
  return { projectId: page.projectId, workspaceId: isOpen ? workspace.id : null };
}

/** Whose copy of a file a link in this Page's text opens. */
export function checkoutOfFile(
  projectId: string,
  pageOfText: string | null,
  linkable: Linkable,
): Checkout {
  const here = checkoutOfPage(pageOfText, linkable);
  return here?.projectId === projectId ? here : { projectId };
}

// ---------------------------------------------------------------- names and addresses

/** What a link shows before Loom's lists are there. */
export const notYetNamed = "…";

export const nameOfLinked = (
  to: LinkTarget,
  linkable: Linkable,
  pageOfText: string | null = null,
): string => linkedOf(to, linkable, pageOfText).name ?? notYetNamed;

/** What links show now, for words that are drawn without the editor. */
export function useLinkNames(): NameOf {
  const linkable = useLinkable();
  return (to) => nameOfLinked(to, linkable);
}

/** The address of what a link leads to; of what is gone, one that says no more than what it was. */
export const addressOfLinked = (router: AnyRouter, to: LinkTarget, { link }: Linked): string =>
  link ? windowAddress(router, link) : new URL(linkAddressOf(to), window.location.origin).href;
