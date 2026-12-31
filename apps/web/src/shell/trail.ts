// Where the person is, as the way down to it: Project, Workspace, chat or Page. The
// sidebar marks the nearest step that has a row, and the top bar names them all.
//
// A new kind of page says its trail in `trails`, which doesn't typecheck until
// it does, and names its steps in `stepOf`.

import { t } from "@loom/language";
import {
  hasRepository,
  pagesAbove,
  pageTitle,
  type Page,
  type Project,
  type Session,
  type TrashEntry,
  type Workspace,
} from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import {
  useMatches,
  useRouter,
  type AnyRouteMatch,
  type NavigateOptions,
} from "@tanstack/react-router";
import { useMemo } from "react";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import type { FileRoutesByTo } from "../routeTree.gen.ts";
import { entryOfPage, entryOfProject, trashQuery, withTrash } from "../trash/trash-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import {
  allTasksLink,
  chatLink,
  codeLink,
  homeLink,
  inboxLink,
  newChatLink,
  pageLink,
  projectLink,
  projectSettingsLink,
  settingsLink,
  todayLink,
  trashLink,
  workspaceLink,
  type Checkout,
} from "./links.ts";

/**
 * One step: a thing by its kind and id. It is also the key of the thing's row
 * in the sidebar, when it has one.
 */
export const step = {
  home: "home",
  /** Today's note while there is none yet. */
  today: "today",
  allTasks: "all-tasks",
  inbox: "inbox",
  trash: "trash",
  settings: "settings",
  /** An address that names no place. */
  nowhere: "nowhere",
  /** In a Project's place, over a chat that belongs to none. */
  allProjects: "all-projects",
  project: (id: string) => `project:${id}`,
  projectSettings: (id: string) => `project-settings:${id}`,
  workspace: (id: string) => `workspace:${id}`,
  chat: (id: string) => `chat:${id}`,
  page: (id: string) => `page:${id}`,
  /** `new-chat` and `code` belong to a checkout: a Workspace's id, or a Project's. */
  newChat: (checkout: Checkout) => `new-chat:${ownerOf(checkout)}`,
  code: (checkout: Checkout) => `code:${ownerOf(checkout)}`,
};

const ownerOf = ({ projectId, workspaceId }: Checkout) => workspaceId ?? projectId;

interface Params {
  projectId: string;
  workspaceId: string;
  chatId: string;
  pageId: string;
}

const inProject = ({ projectId }: Params) => [step.project(projectId)];
const inWorkspace = ({ projectId, workspaceId }: Params) => [
  step.project(projectId),
  step.workspace(workspaceId),
];

/** Each address's trail, the outermost first; null for one that only leads elsewhere. */
const trails: { [Path in keyof FileRoutesByTo]: ((params: Params) => string[]) | null } = {
  "/": () => [step.home],
  "/today": () => [step.today],
  "/tasks": () => [step.allTasks],
  "/inbox": () => [step.inbox],
  "/trash": () => [step.trash],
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
  // One of a Project can be asked for here too: `useTrail` leads down to that then.
  "/chats/$chatId": ({ chatId }) => [step.allProjects, step.chat(chatId)],
  // What it is in isn't in its address: `wayTo` adds that.
  "/pages/$pageId": ({ pageId }) => [step.page(pageId)],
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

/** The steps down to what a Page or a chat is in. */
const wayInto = ({ projectId, workspaceId }: Checkout): string[] => [
  step.project(projectId),
  ...(workspaceId ? [step.workspace(workspaceId)] : []),
];

/** The steps down to a Page: what it is in, each Page above it, then the Page itself. */
function wayTo(page: Page, pages: readonly Page[]): string[] {
  return [...wayInto(page), ...[...pagesAbove(pages, page), page].map(({ id }) => step.page(id))];
}

/** The steps down to a Project's chat that is asked for as one across all Projects. */
function wayToChat(address: string, sessions: readonly Session[]): string[] | undefined {
  const [first, chat] = address.split(" ");
  if (first !== step.allProjects) return undefined;
  const { projectId, workspaceId } = sessions.find(({ id }) => step.chat(id) === chat) ?? {};
  return projectId ? [...wayInto({ projectId, workspaceId }), chat!] : undefined;
}

/** The steps down to an address of something in the Trash: the Trash, then the Page or the Project. */
function wayInTrash(address: string, trash: readonly TrashEntry[]): string[] | undefined {
  const first = address.split(" ")[0]!;
  const [kind, id = ""] = first.split(":");
  const entry =
    kind === "page"
      ? entryOfPage(trash, id)
      : kind === "project"
        ? entryOfProject(trash, id)
        : undefined;
  return entry && [step.trash, first];
}

/** The steps down to where the person is, the outermost first. */
export function useTrail(): readonly string[] {
  // A string, so moving within one page changes nothing.
  const joined = useMatches({ select: (matches) => trailOf(matches).join(" ") });
  const pages = useQuery(pagesQuery).data ?? [];
  const projects = useQuery(projectsQuery).data ?? [];
  const trash = useQuery(trashQuery).data ?? [];
  const sessions = useQuery(sessionsQuery).data ?? [];
  const page = pages.find(({ id }) => step.page(id) === joined);
  const here = projects.some(({ id }) => joined.split(" ")[0] === step.project(id));
  const elsewhere = page
    ? wayTo(page, pages)
    : (wayToChat(joined, sessions) ?? (here ? undefined : wayInTrash(joined, trash)));
  const way = elsewhere?.join(" ") ?? joined;
  return useMemo(() => (way ? way.split(" ") : []), [way]);
}

export interface Step {
  key: string;
  title: string;
  /** A Page's icon, once it has one. */
  icon?: string | null;
  /** The way back up to it; the place itself has none. */
  link?: NavigateOptions;
}

/** What Loom holds, as far as the page has heard. */
export interface Known {
  projects: readonly Project[];
  workspaces: readonly Workspace[];
  sessions: readonly Session[];
  pages: readonly Page[];
}

/** A step's name and address; undefined while it isn't known, or is gone. */
export function stepOf(
  key: string,
  known: Known,
): (Omit<Step, "key"> & { link: NavigateOptions }) | undefined {
  if (key === step.home) return { title: t("places.home"), link: homeLink };
  // Its chats are on Home.
  if (key === step.allProjects) return { title: t("things.allProjects"), link: homeLink };
  if (key === step.today) return { title: t("places.today"), link: todayLink };
  if (key === step.allTasks) return { title: t("places.allTasks"), link: allTasksLink };
  if (key === step.inbox) return { title: t("places.inbox"), link: inboxLink };
  if (key === step.trash) return { title: t("places.trash"), link: trashLink };
  if (key === step.settings) return { title: t("places.settings"), link: settingsLink };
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
      return project && { title: t("things.projectSettings"), link: projectSettingsLink(id) };
    case "workspace":
      return workspace && { title: workspace.title, link: workspaceLink(workspace) };
    case "chat": {
      const chat = known.sessions.find((each) => each.id === id);
      return chat && { title: chat.title, link: chatLink(chat) };
    }
    case "page": {
      const page = known.pages.find((each) => each.id === id);
      return page && { title: pageTitle(page), icon: page.icon, link: pageLink(page) };
    }
    case "new-chat": {
      const place = checkout ?? (project && { projectId: id });
      return place && { title: t("things.newChat"), link: newChatLink(place) };
    }
    case "code":
      return checkout && { title: t("things.code"), link: codeLink(checkout) };
  }
  return undefined;
}

export function useKnown(): Known {
  return {
    projects: useQuery(projectsQuery).data ?? [],
    workspaces: useQuery(workspacesQuery).data ?? [],
    sessions: useQuery(sessionsQuery).data ?? [],
    pages: useQuery(pagesQuery).data ?? [],
  };
}

/** What the place itself is called while its own name isn't known. */
const placeWords: Record<string, () => string> = {
  project: () => t("things.project"),
  "project-settings": () => t("things.projectSettings"),
  workspace: () => t("things.workspace"),
  chat: () => t("things.chat"),
  page: () => t("things.page"),
  "new-chat": () => t("things.newChat"),
  code: () => t("things.code"),
};

/** What an address leads to, by its step and its name, whether or not it shows. */
export function usePlaces(): (address: string) => { key: string; title: string; known: Known } {
  const router = useRouter();
  const known = withTrash(useKnown(), useQuery(trashQuery).data ?? []);
  return (address) => {
    const { pathname } = new URL(address, window.location.origin);
    const [routes, params] = router.getMatchedRoutes(pathname);
    const key = trailOf(routes.map(({ id, fullPath }) => ({ routeId: id, fullPath, params }))).at(
      -1,
    );
    // One that only leads on, for as long as it takes.
    if (key === undefined) return { key: "", title: "Loom", known };
    const kind = key.split(":")[0]!;
    const title = stepOf(key, known)?.title ?? placeWords[kind]?.() ?? t("shell.nothingHere");
    return { key, title, known };
  };
}

/**
 * The trail with each step's name and address. A step above the place that
 * isn't known, or is gone, is left out; the last one is always the place
 * itself, so it is the page's own "Nothing here" where the page says that.
 */
export function useSteps(): Step[] {
  const trail = useTrail();
  const held = useKnown();
  const trash = useQuery(trashQuery).data ?? [];
  const inTrash = trail[0] === step.trash;
  const known = inTrash ? withTrash(held, trash) : held;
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
    if (gone && !inTrash) return [{ key, title: t("shell.nothingHere") }];
    const kind = key.slice(0, key.indexOf(":"));
    const found = stepOf(key, known);
    return [
      {
        key,
        title: found?.title ?? placeWords[kind]?.() ?? t("shell.nothingHere"),
        icon: found?.icon ?? null,
      },
    ];
  });
}
