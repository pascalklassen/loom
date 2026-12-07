// The palette's places. `placesByRoute` is keyed by every route the router
// knows, so a new route doesn't typecheck until it says how the palette
// reaches it.

import type { NavigateOptions } from "@tanstack/react-router";
import type { Project, Session } from "@loom/contract";
import type { FileRoutesByTo } from "../routeTree.gen.ts";

type RoutePath = keyof FileRoutesByTo;

export interface Place {
  /** Unique within the palette. */
  id: string;
  title: string;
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
}

const placesByRoute: { [Path in RoutePath]: (data: PlaceData) => Place[] } = {
  // Redirects to /projects, which is listed.
  "/": () => [],
  "/projects": () => [
    { id: "projects", title: "Projects", keywords: ["home"], link: { to: "/projects" } },
  ],
  "/projects/$projectId": ({ projects }) =>
    projects.map((project) => ({
      id: `project:${project.id}`,
      title: project.name,
      detail: "Project",
      link: { to: "/projects/$projectId", params: { projectId: project.id } },
    })),
  "/projects/$projectId/chats/$chatId": ({ projects, sessions }) =>
    sessions.flatMap((chat) => {
      const project = projects.find((candidate) => candidate.id === chat.projectId);
      if (!project) return [];
      return {
        id: `chat:${chat.id}`,
        title: chat.title,
        detail: project.name,
        keywords: ["chat"],
        link: {
          to: "/projects/$projectId/chats/$chatId",
          params: { projectId: project.id, chatId: chat.id },
        },
      };
    }),
  "/settings": () => [
    {
      id: "settings",
      title: "Settings",
      keywords: ["preferences"],
      link: { to: "/settings" },
      shortcutOf: "go.settings",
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
