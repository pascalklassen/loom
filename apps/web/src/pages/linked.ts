// What a link in a Page leads to, as Loom's lists have it now: another Page, a
// Workspace, a chat, or a file of a Project. What it is called, what became of it, and
// the way there. Where a file is today the server finds out (files/file-now-query.ts).

import {
  hasRepository,
  linkAddressOf,
  linkedFileName,
  pageTitle,
  partName,
  workspaceActions,
  workspaceStateFacts,
  type FileNow,
  type LinkedFile,
  type LinkTarget,
  type Page,
  type Project,
  type Session,
  type TrashEntry,
  type Workspace,
  type LinesSaid,
} from "@loom/contract";
import { t } from "@loom/language";
import type { NameOf } from "@loom/pages";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";
import { createContext, use, useEffect, useRef } from "react";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { fileNowAt, fileNowQuery } from "../files/file-now-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { windowAddress } from "../shell/copy-link.ts";
import { chatLink, pageLink, workspaceLink, type Checkout } from "../shell/links.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { fileLink } from "../workbench/file-link.ts";
import type { CodePlace } from "../workbench/place.ts";
import { uncapitalized } from "../words.ts";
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
  /** Where the file of the link is today, for a text that is about this checkout; undefined until that is known. */
  fileNow?: (to: LinkedFile, checkout: Checkout) => FileNow | undefined;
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

/** The same at this moment, for the editor's own code; for a link to lines, with the words it keeps. */
export const linkableNow = (
  queryClient: QueryClient,
  words: LinesSaid | null = null,
): Linkable => ({
  pages: queryClient.getQueryData(pagesQuery.queryKey),
  trash: queryClient.getQueryData(trashQuery.queryKey),
  projects: queryClient.getQueryData(projectsQuery.queryKey),
  workspaces: queryClient.getQueryData(workspacesQuery.queryKey),
  sessions: queryClient.getQueryData(sessionsQuery.queryKey),
  fileNow: (to, checkout) => fileNowAt(queryClient, to, words, checkout),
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
  /** Of a file: where it is today, once that is known. What is left to say is in its card. */
  file: FileNow | null;
}

const nothingLeft: Linked = {
  name: null,
  icon: null,
  database: false,
  became: null,
  deleted: true,
  isThere: false,
  link: null,
  file: null,
};

/** What `to` is now, for a link in the text of this Page. */
export function linkedOf(to: LinkTarget, linkable: Linkable, pageOfText: string | null): Linked {
  const { pages, trash, workspaces, sessions } = linkable;
  if (to.kind === "page") {
    const page = pages?.find(({ id }) => id === to.id);
    const removed = page ?? trash?.flatMap((entry) => entry.pages).find(({ id }) => id === to.id);
    // Until both lists are there, nothing says that it is gone.
    const deleted = !page && pages !== undefined && trash !== undefined;
    // One it doesn't list is new, or none; the link leads to the Page then.
    const part = removed?.parts?.find(({ id }) => id === to.part);
    const isGone = deleted || part?.gone === true;
    return {
      name: removed
        ? partName(pageTitle(removed), part?.words ?? "")
        : deleted
          ? t("pages.link.deletedPage")
          : null,
      icon: removed?.icon ?? null,
      database: removed?.database ?? false,
      became: removed && isGone ? t("pages.link.deleted") : null,
      deleted: isGone,
      isThere: removed !== undefined,
      // Its own page says when it was deleted, and has the way back.
      link: pageLink(to),
      file: null,
    };
  }
  if (to.kind === "file") return linkedFileOf(to, linkable, pageOfText);
  const list: readonly (Workspace | Session)[] | undefined =
    to.kind === "workspace" ? workspaces : sessions;
  const thing = list?.find(({ id }) => id === to.id);
  if (!thing) {
    const deleted = list !== undefined;
    return {
      ...nothingLeft,
      name: deleted
        ? t(`pages.link.${to.kind === "workspace" ? "deletedWorkspace" : "deletedChat"}`)
        : null,
      deleted,
    };
  }
  const deleted = isGone(thing.projectId, linkable);
  const workspace = to.kind === "workspace" ? (thing as Workspace) : null;
  const ended = workspace && workspaceStateFacts[workspace.state].ended;
  return {
    ...nothingLeft,
    name: thing.title,
    became: deleted
      ? t("pages.link.deleted")
      : ended
        ? uncapitalized(workspaceStateLabel(workspace))
        : null,
    deleted,
    isThere: true,
    link: workspace ? workspaceLink(workspace) : chatLink(thing as Session),
  };
}

/** Whether a Project is in the Trash or gone, and with it all that it held. A chat across all goes with none. */
const isGone = (projectId: string | null, { projects }: Linkable): boolean =>
  projectId !== null && projects !== undefined && !projects.some(({ id }) => id === projectId);

// ---------------------------------------------------------------- files

/** The Workspace that alone has a file that a text about `asked` links to, if it is so. */
export function onlyIn(
  file: FileNow | null,
  asked: Checkout,
  { workspaces }: Pick<Linkable, "workspaces">,
): Workspace | null {
  if (file?.state !== "there" || !("workspaceId" in file.checkout)) return null;
  const { workspaceId } = file.checkout;
  if (workspaceId === asked.workspaceId) return null;
  return workspaces?.find(({ id }) => id === workspaceId) ?? null;
}

function linkedFileOf(to: LinkedFile, linkable: Linkable, pageOfText: string | null): Linked {
  const { projectId } = to;
  const checkout = checkoutOfFile(projectId, pageOfText, linkable);
  const asLinked: Linked = {
    ...nothingLeft,
    name: linkedFileName(to),
    deleted: false,
    isThere: linkable.projects?.some(({ id }) => id === projectId) ?? false,
    link: fileLink(to, checkout),
  };
  if (isGone(projectId, linkable))
    return { ...asLinked, became: t("pages.link.deleted"), deleted: true };
  const file = linkable.fileNow?.(to, checkout) ?? null;
  switch (file?.state) {
    case "there": {
      const { path, lines, rewritten } = file;
      const workspaceId = "workspaceId" in file.checkout ? file.checkout.workspaceId : null;
      return {
        ...asLinked,
        name: linkedFileName({ path, lines }),
        became:
          onlyIn(file, checkout, linkable)?.title ?? (rewritten ? t("pages.link.changed") : null),
        link: fileLink({ path, lines, rewritten }, { projectId, workspaceId }),
        file,
      };
    }
    // Its card says when, and by which commit.
    case "deleted":
      return { ...asLinked, became: t("pages.link.deleted"), deleted: true, link: null, file };
    case "not-here":
      return { ...asLinked, became: t("pages.link.notInCode"), deleted: true, link: null, file };
    // Nobody knows better than the link.
    case "unknown":
    case undefined:
      return asLinked;
  }
}

/** What a link shows that stands in the text of this Page, its file followed. */
export function useLinked(
  to: LinkTarget,
  words: LinesSaid | null,
  pageOfText: string | null,
): Linked {
  const linkable = useLinkable();
  const queryClient = useQueryClient();
  const { pages, projects, workspaces } = linkable;
  const file = to.kind === "file" ? to : null;
  const project = projects?.find(({ id }) => id === file?.projectId);
  const asked = file && checkoutOfFile(file.projectId, pageOfText, linkable);
  const query = fileNowQuery(file ?? { path: "none", lines: null }, words, asked ?? nowhere);
  // Until the lists are there, whose copy is meant isn't sure.
  const isSure = pages !== undefined && workspaces !== undefined;
  const { data } = useQuery({
    ...query,
    enabled: isSure && project !== undefined && hasRepository(project),
  });
  // Nobody tells of a file. But one a Workspace has comes and goes with the Workspace.
  const states = (workspaces ?? [])
    .flatMap(({ id, projectId, state }) => (projectId === project?.id ? [`${id} ${state}`] : []))
    .join();
  const seen = useRef(states);
  useEffect(() => {
    if (seen.current === states) return;
    seen.current = states;
    void queryClient.invalidateQueries({ queryKey: query.queryKey, exact: true });
  }, [queryClient, states, query.queryKey]);
  return linkedOf(to, { ...linkable, fileNow: () => data }, pageOfText);
}

/** What no file is asked in. */
const nowhere: Checkout = { projectId: "none" };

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

/** The same for Pages by their ids, as a row's values hold them. */
export function usePageNames(): (id: string) => string {
  const nameOf = useLinkNames();
  return (id) => nameOf({ kind: "page", id });
}

/** The address of what a link leads to; of what is gone, one that says no more than what it was. */
export const addressOfLinked = (router: AnyRouter, to: LinkTarget, { link }: Linked): string =>
  link ? windowAddress(router, link) : new URL(linkAddressOf(to), window.location.origin).href;
