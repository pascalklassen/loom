// What there is for Search to find, from the lists of it: each Project, Workspace,
// chat and Page with its name and where its text is.

import { pageTitle, type Page } from "./page.ts";
import type { Project } from "./project.ts";
import type { Findable } from "./search-order.ts";
import type { Session } from "./session.ts";
import { workspaceStateFacts } from "./workspace-lifecycle.ts";
import type { Workspace } from "./workspace.ts";

/** What a Page's and a chat's text is known by, in the index too. */
export const textKeys = {
  page: (pageId: string) => `page:${pageId}`,
  chat: (sessionId: string) => `chat:${sessionId}`,
};

/** Everything in the Projects given; what others held is left out. */
export function thingsToFind({
  projects,
  workspaces,
  sessions,
  pages,
}: {
  projects: readonly Pick<Project, "id" | "name">[];
  workspaces: readonly Workspace[];
  sessions: readonly Session[];
  pages: readonly Page[];
}): Findable[] {
  const projectNames = new Map(projects.map(({ id, name }) => [id, name]));
  const closed = new Set(
    workspaces.filter(({ state }) => workspaceStateFacts[state].ended).map(({ id }) => id),
  );
  const changed = new Map(sessions.map(({ id, updatedAt }) => [id, updatedAt]));
  // A Workspace is its current chat: one result for both, by the Workspace's name.
  const current = new Set(workspaces.map(({ sessionId }) => sessionId));
  const inProjects = [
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
    ...inProjects.flatMap((thing) => {
      const project = projectNames.get(thing.projectId);
      return project === undefined ? [] : [{ ...thing, project }];
    }),
  ];
}
