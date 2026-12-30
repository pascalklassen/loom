// Loom's own places in Search, beside its commands. `placesByRoute` is keyed by
// every route the router knows, so a new route doesn't typecheck until it says
// how Search reaches it.

import { t } from "@loom/language";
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
  keywords?: string;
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
    { id: "home", title: t("places.home"), keywords: t("places.keywords.home"), link: homeLink },
  ],
  "/today": () => [
    {
      id: "today",
      title: t("places.today"),
      keywords: t("places.keywords.today"),
      link: todayLink,
    },
  ],
  "/tasks": () => [
    {
      id: "all-tasks",
      title: t("places.allTasks"),
      keywords: t("places.keywords.allTasks"),
      link: allTasksLink,
    },
  ],
  "/inbox": () => [
    {
      id: "inbox",
      title: t("places.inbox"),
      keywords: t("places.keywords.inbox"),
      link: inboxLink,
    },
  ],
  "/projects/$projectId/settings": ({ projects }) =>
    projects.map((project) => ({
      id: `project-settings:${project.id}`,
      title: t("things.projectSettings"),
      detail: project.name,
      keywords: hasRepository(project)
        ? t("places.keywords.projectSettings")
        : t("places.keywords.projectSettingsOnly"),
      link: projectSettingsLink(project.id),
    })),
  "/projects/$projectId/code": ({ projects }) =>
    projects.filter(hasRepository).map((project) => ({
      id: `code:${project.id}`,
      title: t("things.code"),
      detail: project.name,
      keywords: t("places.keywords.code"),
      link: codeLink({ projectId: project.id }),
    })),
  "/trash": () => [
    {
      id: "trash",
      title: t("places.trash"),
      keywords: t("places.keywords.trash"),
      link: trashLink,
    },
  ],
  "/settings": () => [
    {
      id: "settings",
      title: t("places.settings"),
      keywords: t("places.keywords.settings"),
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
