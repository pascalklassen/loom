// Loom's own places in Search, beside its commands. `placesByRoute` is keyed by
// every route the router knows, so a new route doesn't typecheck until it says
// how Search reaches it.

import type { NavigateOptions } from "@tanstack/react-router";
import { hasRepository, type Project } from "@loom/contract";
import type { FileRoutesByTo } from "../routeTree.gen.ts";
import {
  allTasksLink,
  codeLink,
  homeLink,
  inboxLink,
  projectSettingsLink,
  settingsLink,
  todayLink,
  trashLink,
} from "../shell/links.ts";

type RoutePath = keyof FileRoutesByTo;

export interface Place {
  /** Unique among them. */
  id: string;
  title: string;
  /** Shown beside the title: the Project whose it is. */
  detail?: string;
  keywords?: string[];
  link: NavigateOptions;
  /** An action whose shortcut also goes here; its chip is shown. */
  shortcutOf?: string;
}

/** What places are made from. */
export interface PlaceData {
  projects: readonly Project[];
}

const none = () => [];

const placesByRoute: { [Path in RoutePath]: (data: PlaceData) => Place[] } = {
  "/": () => [
    { id: "home", title: "Home", keywords: ["start", "recent", "waiting"], link: homeLink },
  ],
  "/today": () => [
    {
      id: "today",
      title: "Today",
      keywords: ["daily note", "daily notes", "journal", "diary"],
      link: todayLink,
    },
  ],
  "/tasks": () => [
    {
      id: "all-tasks",
      title: "All tasks",
      keywords: ["due", "overdue", "to do", "open", "status"],
      link: allTasksLink,
    },
  ],
  "/inbox": () => [
    {
      id: "inbox",
      title: "Inbox",
      keywords: ["waiting", "needs you", "approvals", "questions"],
      link: inboxLink,
    },
  ],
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
  // The server finds these, by their names and what they say (found.ts).
  "/projects/$projectId": none,
  "/projects/$projectId/chats/$chatId": none,
  "/projects/$projectId/workspaces/$workspaceId": none,
  "/chats/$chatId": none,
  "/pages/$pageId": none,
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
