// Where the person is, as the way down to it: Project, Workspace, chat. The
// sidebar marks the nearest step that has a row, and the top bar names them all.
//
// A new kind of page says its trail in `trails`, which doesn't typecheck until
// it does, and names its steps in `stepOf`.

import { hasRepository, type Project, type Session, type Workspace } from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { useMatches, type AnyRouteMatch, type NavigateOptions } from "@tanstack/react-router";
import { useMemo } from "react";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import type { FileRoutesByTo } from "../routeTree.gen.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import {
  chatLink,
  codeLink,
  homeLink,
  inboxLink,
  newChatLink,
  projectLink,
  projectSettingsLink,
  settingsLink,
  workspaceLink,
  type Checkout,
} from "./links.ts";

/**
 * One step: a thing by its kind and id. It is also the key of the thing's row
 * in the sidebar, when it has one.
 */
export const step = {
  home: "home",
  inbox: "inbox",
  settings: "settings",
  /** An address that names no place. */
  nowhere: "nowhere",
  project: (id: string) => `project:${id}`,
  projectSettings: (id: string) => `project-settings:${id}`,
  workspace: (id: string) => `workspace:${id}`,
  chat: (id: string) => `chat:${id}`,
  /** `new-chat` and `code` belong to a checkout: a Workspace's id, or a Project's. */
  newChat: (checkout: Checkout) => `new-chat:${ownerOf(checkout)}`,
  code: (checkout: Checkout) => `code:${ownerOf(checkout)}`,
};

const ownerOf = ({ projectId, workspaceId }: Checkout) => workspaceId ?? projectId;

interface Params {
  projectId: string;
  workspaceId: string;
  chatId: string;
}

const inProject = ({ projectId }: Params) => [step.project(projectId)];
const inWorkspace = ({ projectId, workspaceId }: Params) => [
  step.project(projectId),
  step.workspace(workspaceId),
];

/** Each address's trail, the outermost first; null for one that only leads elsewhere. */
const trails: { [Path in keyof FileRoutesByTo]: ((params: Params) => string[]) | null } = {
  "/": () => [step.home],
  "/inbox": () => [step.inbox],
  "/settings": () => [step.settings],
  "/projects/$projectId": inProject,
  "/projects/$projectId/settings": ({ projectId }) => [
    step.project(projectId),
    step.projectSettings(projectId),
  ],
  "/projects/$projectId/code": ({ projectId }) => [
    step.project(projectId),
    step.code({ projectId }),
  ],
  "/projects/$projectId/chats/new": ({ projectId }) => [
    step.project(projectId),
    step.newChat({ projectId }),
  ],
  "/projects/$projectId/chats/$chatId": ({ projectId, chatId }) => [
    step.project(projectId),
    step.chat(chatId),
  ],
  "/projects/$projectId/workspaces/$workspaceId": inWorkspace,
  "/projects/$projectId/workspaces/$workspaceId/code": (params) => [
    ...inWorkspace(params),
    step.code(params),
  ],
  "/projects/$projectId/workspaces/$workspaceId/chats/new": (params) => [
    ...inWorkspace(params),
    step.newChat(params),
  ],
  "/projects/$projectId/workspaces/$workspaceId/chats/$chatId": (params) => [
    ...inWorkspace(params),
    step.chat(params.chatId),
  ],
  // Addresses from before.
  "/doctor": null,
  "/needs-you": null,
  "/projects": null,
  "/projects/$projectId/workspaces/$workspaceId/changes": null,
  "/projects/$projectId/tasks/$taskId": null,
  "/projects/$projectId/tasks/$taskId/changes": null,
};

function trailOf(matches: readonly Pick<AnyRouteMatch, "routeId" | "fullPath" | "params">[]) {
  const last = matches.at(-1);
  if (!last) return [];
  // Only the root matches an address that names nothing.
  if (last.routeId === "__root__") return [step.nowhere];
  const path = last.fullPath.replace(/(.)\/$/, "$1");
  return trails[path as keyof typeof trails]?.(last.params as Params) ?? [];
}

/** The steps down to where the person is, the outermost first. */
export function useTrail(): readonly string[] {
  // A string, so moving within one page changes nothing.
  const joined = useMatches({ select: (matches) => trailOf(matches).join(" ") });
  return useMemo(() => (joined ? joined.split(" ") : []), [joined]);
}

export interface Step {
  key: string;
  title: string;
  /** The way back up to it; the place itself has none. */
  link?: NavigateOptions;
}

/** What a page that names nothing, or something that has gone, is called. */
export const nothingHere = "Nothing here";

/** What Loom holds, as far as the page has heard. */
export interface Known {
  projects: readonly Project[];
  workspaces: readonly Workspace[];
  sessions: readonly Session[];
}

/** A step's name and address; undefined while it isn't known, or is gone. */
export function stepOf(key: string, known: Known): Required<Omit<Step, "key">> | undefined {
  if (key === step.home) return { title: "Home", link: homeLink };
  if (key === step.inbox) return { title: "Inbox", link: inboxLink };
  if (key === step.settings) return { title: "Settings", link: settingsLink };
  const kind = key.slice(0, key.indexOf(":"));
  const id = key.slice(kind.length + 1);
  const project = known.projects.find((each) => each.id === id);
  const workspace = known.workspaces.find((each) => each.id === id);
  const checkout: Checkout | undefined = workspace
    ? { projectId: workspace.projectId, workspaceId: id }
    : project && hasRepository(project)
      ? { projectId: id }
      : undefined;
  switch (kind) {
    case "project":
      return project && { title: project.name, link: projectLink(id) };
    case "project-settings":
      return project && { title: "Project settings", link: projectSettingsLink(id) };
    case "workspace":
      return workspace && { title: workspace.title, link: workspaceLink(workspace) };
    case "chat": {
      const chat = known.sessions.find((each) => each.id === id);
      return chat && { title: chat.title, link: chatLink(chat) };
    }
    case "new-chat":
      return checkout && { title: "New chat", link: newChatLink(checkout) };
    case "code":
      return checkout && { title: "Code", link: codeLink(checkout) };
  }
  return undefined;
}

export function useKnown(): Known {
  return {
    projects: useQuery(projectsQuery).data ?? [],
    workspaces: useQuery(workspacesQuery).data ?? [],
    sessions: useQuery(sessionsQuery).data ?? [],
  };
}

/** What the place itself is called while its own name isn't known. */
const placeWords: Record<string, string> = {
  project: "Project",
  "project-settings": "Project settings",
  workspace: "Workspace",
  chat: "Chat",
  "new-chat": "New chat",
  code: "Code",
};

/**
 * The trail with each step's name and address. A step above the place that
 * isn't known, or is gone, is left out; the last one is always the place
 * itself, so it is the page's own "Nothing here" where the page says that.
 */
export function useSteps(): Step[] {
  const trail = useTrail();
  const known = useKnown();
  const gone = useMatches({
    select: (matches) =>
      // The router marks an address no route matches with `_notFound` alone.
      // oxlint-disable-next-line no-underscore-dangle
      matches.some((match) => match.status === "notFound" || match._notFound),
  });
  return trail.flatMap((key, index): Step[] => {
    if (index < trail.length - 1) {
      const found = stepOf(key, known);
      return found ? [{ key, ...found }] : [];
    }
    if (gone) return [{ key, title: nothingHere }];
    const kind = key.slice(0, key.indexOf(":"));
    return [{ key, title: stepOf(key, known)?.title ?? placeWords[kind] ?? nothingHere }];
  });
}
