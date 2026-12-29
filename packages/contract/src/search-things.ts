// What there is for Search to find, from the lists of it: each Project, Workspace,
// chat and Page with its name and where its text is.

import { pageTitle, type Page } from "./page.ts";
import { outsideTemplates } from "./page-tree.ts";
import type { Project } from "./project.ts";
import { findThings, type Findable, type FindableTexts } from "./search-order.ts";
import type { Session } from "./session.ts";
import type { TrashEntry } from "./trash.ts";
import { workspaceStateFacts } from "./workspace-lifecycle.ts";
import type { Workspace } from "./workspace.ts";

/** What a Page's and a chat's text is known by, in the index too. */
export const textKeys = {
  page: (pageId: string) => `page:${pageId}`,
  chat: (sessionId: string) => `chat:${sessionId}`,
};

export interface ToFindIn {
  projects: readonly Pick<Project, "id" | "name">[];
  workspaces: readonly Workspace[];
  sessions: readonly Session[];
  pages: readonly Page[];
}

/**
 * Everything in the Projects given, and what is in none; what others held is left out. So
 * are Templates and what is in them, but for whoever asks for them `withTemplates`.
 */
export function thingsToFind(
  { projects, workspaces, sessions, pages: all }: ToFindIn,
  { withTemplates = false } = {},
): Findable[] {
  const pages = withTemplates ? all : outsideTemplates(all);
  const projectNames = new Map(projects.map(({ id, name }) => [id, name]));
  const closed = new Set(
    workspaces.filter(({ state }) => workspaceStateFacts[state].ended).map(({ id }) => id),
  );
  const changed = new Map(sessions.map(({ id, updatedAt }) => [id, updatedAt]));
  // A Workspace is its current chat: one result for both, by the Workspace's name.
  const current = new Set(workspaces.map(({ sessionId }) => sessionId));
  const held: Omit<Findable, "project">[] = [
    ...workspaces.map(({ id, projectId, title, sessionId, updatedAt }) => ({
      kind: "workspace" as const,
      id,
      projectId,
      name: title,
      closed: closed.has(id),
      changedAt: Math.max(updatedAt, changed.get(sessionId ?? "") ?? 0),
      ...(sessionId ? { textKey: textKeys.chat(sessionId) } : {}),
    })),
    ...sessions
      .filter(({ id }) => !current.has(id))
      .map(({ id, projectId, workspaceId, title, updatedAt }) => ({
        kind: "chat" as const,
        id,
        projectId,
        name: title,
        closed: workspaceId !== undefined && closed.has(workspaceId),
        changedAt: updatedAt,
        textKey: textKeys.chat(id),
      })),
    ...pages.map((page) => ({
      kind: "page" as const,
      id: page.id,
      projectId: page.projectId,
      name: pageTitle(page),
      closed: page.workspaceId !== null && closed.has(page.workspaceId),
      changedAt: page.updatedAt,
      textKey: textKeys.page(page.id),
    })),
  ];
  return [
    ...projects.map(({ id, name }) => ({
      kind: "project" as const,
      id,
      projectId: id,
      name,
      project: null,
      closed: false,
      changedAt: 0,
    })),
    ...held.flatMap((thing): Findable[] => {
      if (thing.projectId === null) return [{ ...thing, project: null }];
      const project = projectNames.get(thing.projectId);
      return project === undefined ? [] : [{ ...thing, project }];
    }),
  ];
}

/**
 * The entries of the Trash that hold a match, each by its id: its own name, or anything that
 * went with it. The Trash lists Templates too, so it finds them.
 */
export function entriesFound(
  trash: readonly TrashEntry[],
  { projects, workspaces, sessions }: Omit<ToFindIn, "pages">,
  words: readonly string[],
  texts: FindableTexts,
): string[] {
  if (trash.length === 0) return [];
  const removed = trash.flatMap((entry) => (entry.kind === "project" ? [entry.project] : []));
  const entryOf = new Map([
    ...removed.map(({ id }) => [`project:${id}`, id] as const),
    ...trash.flatMap(({ id, pages }) => pages.map((page) => [`page:${page.id}`, id] as const)),
  ]);
  const holding = ({ kind, id, projectId }: Findable) =>
    kind === "page"
      ? entryOf.get(`page:${id}`)
      : projectId === null
        ? undefined
        : entryOf.get(`project:${projectId}`);
  // A Page deleted by itself is found by its Project's name too, and that is still there.
  const has = { projects: [...projects, ...removed], workspaces, sessions };
  const things = thingsToFind(
    { ...has, pages: trash.flatMap(({ pages }) => pages) },
    { withTemplates: true },
  ).filter((thing) => holding(thing) !== undefined);
  const found = findThings(things, words, texts, { projectId: null, recent: [] });
  return [...new Set(found.map(({ thing }) => holding(thing)!))];
}
