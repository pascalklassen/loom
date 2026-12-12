// The palette's places. `placesByRoute` is keyed by every route the router
// knows, so a new route doesn't typecheck until it says how the palette
// reaches it.

import type { NavigateOptions } from "@tanstack/react-router";
import {
  workspaceActions,
  workspaceStateFacts,
  type Project,
  type Session,
  type Workspace,
} from "@loom/contract";
import type { FileRoutesByTo } from "../routeTree.gen.ts";

type RoutePath = keyof FileRoutesByTo;

export interface Place {
  /** Unique within the palette. */
  id: string;
  title: string;
  /** Shown after the title, e.g. the Project a Chat belongs to. */
  detail?: string;
  keywords?: string[];
  /** Where it goes: a navigation, or a tab opened where the person is (`openTab`). */
  link: NavigateOptions | { tab: string };
  /** An action whose shortcut also goes here; its chip is shown. */
  shortcutOf?: string;
}

/** What places are made from. */
export interface PlaceData {
  projects: readonly Project[];
  sessions: readonly Session[];
  workspaces: readonly Workspace[];
}

const placesByRoute: { [Path in RoutePath]: (data: PlaceData) => Place[] } = {
  // The workbench with nothing chosen; the wordmark and Back reach it.
  "/": () => [],
  // Old links from before Tasks were Workspaces; they redirect to listed places.
  "/projects/$projectId/tasks/$taskId": () => [],
  "/projects/$projectId/tasks/$taskId/changes": () => [],
  "/needs-you": () => [
    {
      id: "needs-you",
      title: "Needs you",
      keywords: ["waiting", "working", "inbox", "approvals", "questions"],
      link: { to: "/needs-you" },
    },
  ],
  "/projects": () => [
    { id: "projects", title: "Projects", keywords: ["home"], link: { to: "/projects" } },
  ],
  "/projects/$projectId": ({ projects, sessions }) => [
    ...projects.map((project): Place => ({
      id: `project:${project.id}`,
      title: project.name,
      detail: "Project",
      link: { to: "/projects/$projectId", params: { projectId: project.id } },
    })),
    // A Project's Chats are threads in its Agent panel.
    ...sessions.flatMap((chat): Place[] => {
      // A workspace's Session is reached through its workspace.
      if (chat.workspaceId) return [];
      const project = projects.find((candidate) => candidate.id === chat.projectId);
      if (!project) return [];
      return [
        {
          id: `chat:${chat.id}`,
          title: chat.title,
          detail: project.name,
          keywords: ["chat", "thread"],
          link: {
            to: "/projects/$projectId",
            params: { projectId: project.id },
            search: { thread: chat.id },
          },
        },
      ];
    }),
  ],
  // An old Chat link; a Chat is listed as its thread, at its Project.
  "/projects/$projectId/chats/$chatId": () => [],
  "/projects/$projectId/workspaces/$workspaceId": ({ projects, workspaces }) =>
    workspaces.flatMap((workspace) => {
      const project = projects.find((candidate) => candidate.id === workspace.projectId);
      if (!project || workspaceStateFacts[workspace.state].ended) return [];
      return {
        id: `workspace:${workspace.id}`,
        title: workspace.title,
        detail: project.name,
        keywords: ["workspace", ...(workspace.worktree ? [workspace.worktree.branch] : [])],
        link: {
          to: "/projects/$projectId/workspaces/$workspaceId",
          params: { projectId: project.id, workspaceId: workspace.id },
        },
      };
    }),
  "/projects/$projectId/workspaces/$workspaceId/changes": ({ projects, workspaces }) =>
    workspaces.flatMap((workspace) => {
      const project = projects.find((candidate) => candidate.id === workspace.projectId);
      if (!project || !workspaceActions(workspace).changes.allowed) return [];
      return {
        id: `changes:${workspace.id}`,
        title: `Changes: ${workspace.title}`,
        detail: project.name,
        keywords: ["review", "diff"],
        link: {
          to: "/projects/$projectId/workspaces/$workspaceId/changes",
          params: { projectId: project.id, workspaceId: workspace.id },
        },
      };
    }),
  "/settings": () => [
    {
      id: "settings",
      title: "Settings",
      keywords: ["preferences"],
      link: { tab: "settings" },
      shortcutOf: "go.settings",
    },
  ],
  "/doctor": () => [
    {
      id: "doctor",
      title: "Doctor",
      keywords: [
        "health",
        "check",
        "setup",
        "defender",
        "gh",
        "git",
        "path",
        "tailscale",
        "remote",
        "phone",
      ],
      link: { tab: "doctor" },
    },
  ],
  "/code": () => [
    {
      id: "code",
      title: "Code views",
      detail: "Diagnostics",
      keywords: ["monaco", "shiki", "diff", "highlight"],
      link: { to: "/code" },
    },
  ],
  "/ticks": () => [
    {
      id: "ticks",
      title: "Ticks",
      detail: "Diagnostics",
      keywords: ["live", "stream"],
      link: { to: "/ticks" },
    },
  ],
};

export function allPlaces(data: PlaceData): Place[] {
  return Object.values(placesByRoute).flatMap((places) => places(data));
}
