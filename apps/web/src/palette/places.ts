// The palette's places. `placesByRoute` is keyed by every route the router
// knows, so a new route doesn't typecheck until it says how the palette
// reaches it.

import type { NavigateOptions } from "@tanstack/react-router";
import {
  hasRepository,
  pageTitle,
  workspaceStateFacts,
  type Page,
  type Project,
  type Session,
  type Workspace,
} from "@loom/contract";
import type { FileRoutesByTo } from "../routeTree.gen.ts";
import {
  chatLink,
  codeLink,
  homeLink,
  inboxLink,
  pageLink,
  projectLink,
  projectSettingsLink,
  settingsLink,
  trashLink,
  workspaceLink,
} from "../shell/links.ts";

type RoutePath = keyof FileRoutesByTo;

export interface Place {
  /** Unique within the palette. */
  id: string;
  title: string;
  /** A Page's icon, once it has one. */
  emoji?: string | null;
  /** Shown after the title, e.g. the Project a Chat belongs to. */
  detail?: string;
  keywords?: string[];
  link: NavigateOptions;
  /** An action whose shortcut also goes here; its chip is shown. */
  shortcutOf?: string;
}

/** What places are made from. */
export interface PlaceData {
  projects: readonly Project[];
  sessions: readonly Session[];
  workspaces: readonly Workspace[];
  pages: readonly Page[];
}

const none = () => [];

const placesByRoute: { [Path in RoutePath]: (data: PlaceData) => Place[] } = {
  "/": () => [
    { id: "home", title: "Home", keywords: ["start", "recent", "waiting"], link: homeLink },
  ],
  "/inbox": () => [
    {
      id: "inbox",
      title: "Inbox",
      keywords: ["waiting", "needs you", "approvals", "questions"],
      link: inboxLink,
    },
  ],
  "/projects/$projectId": ({ projects }) =>
    projects.map((project) => ({
      id: `project:${project.id}`,
      title: project.name,
      detail: "Project",
      link: projectLink(project.id),
    })),
  "/projects/$projectId/settings": ({ projects }) =>
    projects.map((project) => ({
      id: `project-settings:${project.id}`,
      title: "Project settings",
      detail: project.name,
      keywords: hasRepository(project)
        ? ["base branch", "setup command", "check command", "rename"]
        : ["rename", "add a repository"],
      link: projectSettingsLink(project.id),
    })),
  "/projects/$projectId/code": ({ projects }) =>
    projects.filter(hasRepository).map((project) => ({
      id: `code:${project.id}`,
      title: "Code",
      detail: project.name,
      keywords: ["files", "editor"],
      link: codeLink({ projectId: project.id }),
    })),
  "/projects/$projectId/chats/$chatId": ({ projects, sessions }) =>
    sessions.flatMap((chat): Place[] => {
      const project = projects.find((candidate) => candidate.id === chat.projectId);
      // A Workspace's chats are reached through it.
      if (chat.workspaceId || !project) return [];
      return [
        {
          id: `chat:${chat.id}`,
          title: chat.title,
          detail: project.name,
          keywords: ["chat"],
          link: chatLink(chat),
        },
      ];
    }),
  "/projects/$projectId/workspaces/$workspaceId": ({ projects, workspaces }) =>
    workspaces.flatMap((workspace): Place[] => {
      const project = projects.find((candidate) => candidate.id === workspace.projectId);
      if (!project || workspaceStateFacts[workspace.state].ended) return [];
      return [
        {
          id: `workspace:${workspace.id}`,
          title: workspace.title,
          detail: project.name,
          keywords: ["workspace", ...(workspace.worktree ? [workspace.worktree.branch] : [])],
          link: workspaceLink(workspace),
        },
      ];
    }),
  "/pages/$pageId": ({ projects, pages }) =>
    pages.flatMap((page): Place[] => {
      const project = projects.find((candidate) => candidate.id === page.projectId);
      if (!project) return [];
      return [
        {
          id: `page:${page.id}`,
          title: pageTitle(page),
          emoji: page.icon,
          detail: project.name,
          keywords: ["page"],
          link: pageLink(page),
        },
      ];
    }),
  "/trash": () => [
    {
      id: "trash",
      title: "Trash",
      keywords: ["deleted", "restore", "removed", "undo"],
      link: trashLink,
    },
  ],
  "/settings": () => [
    {
      id: "settings",
      title: "Settings",
      keywords: [
        "preferences",
        "appearance",
        "theme",
        "keyboard shortcuts",
        "worktree root",
        "branch prefix",
        "devices",
        "notifications",
        "remote access",
        "tailscale",
        "phone",
        // Doctor's checks are in it.
        "doctor",
        "health",
        "setup",
        "defender",
        "gh",
        "git",
        "path",
      ],
      link: settingsLink,
      shortcutOf: "go.settings",
    },
  ],
  // Actions go to these, in the checkout the person is at: "New chat", "Show the files".
  "/projects/$projectId/chats/new": none,
  "/projects/$projectId/workspaces/$workspaceId/chats/new": none,
  "/projects/$projectId/workspaces/$workspaceId/code": none,
  // Reached from their Workspace.
  "/projects/$projectId/workspaces/$workspaceId/chats/$chatId": none,
  // These lead on to another page.
  "/doctor": none,
  "/needs-you": none,
  "/projects": none,
  "/projects/$projectId/tasks/$taskId": none,
  "/projects/$projectId/tasks/$taskId/changes": none,
  "/projects/$projectId/workspaces/$workspaceId/changes": none,
};

export function allPlaces(data: PlaceData): Place[] {
  return Object.values(placesByRoute).flatMap((places) => places(data));
}
