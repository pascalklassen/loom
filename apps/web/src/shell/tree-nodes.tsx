// What the sidebar's trees hold. The tree itself: the Projects in the person's
// order and, under each, its open Workspaces, its Pages, its newest Chats and its
// code, a new thing on top of its like (docs/adr/0001-workspace-tree.md). A
// Project without a repository has no Workspaces and no code. A later kind
// of thing adds a function here that makes its rows. Over it, the Favourites.

import { t } from "@loom/language";
import {
  directlyIn,
  hasRepository,
  insideOf,
  outsideTemplates,
  pageHolder,
  pagesByHolder,
  pagesUnder,
  pageTitle,
  workspaceActions,
  workspaceSession,
  type Page,
  type PagePlace,
  type Project,
  type Session,
  type Workspace,
} from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { MessagesSquare } from "lucide-react";
import { useSessions } from "../chats/sessions-query.ts";
import { exportItem } from "../export/export-store.ts";
import { importItem } from "../import/import-store.ts";
import { copyMarkdownItem } from "../pages/copy-page.ts";
import { duplicatePage, whyNoDuplicate } from "../pages/copies.ts";
import { askWhereTo } from "../pages/move-page-store.ts";
import { isDailyNotes, openToday } from "../daily-notes/daily-notes-query.ts";
import { newDatabaseChoices } from "../databases/new-database.tsx";
import { movePageTo } from "../pages/page-changes.ts";
import { newPage, usePages } from "../pages/pages-query.ts";
import { useProjectMenu } from "../projects/project-menu.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useSaveSettings, useSettings } from "../settings/settings-query.ts";
import { deletePage } from "../trash/deleting.ts";
import { workspaceMenu } from "../workspaces/workspace-menu.ts";
import { moveId, orderWorkspaces, placeId } from "../workspaces/workspace-order.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { newChatLink, projectLink } from "./links.ts";
import { useNew } from "./new-store.ts";
import { thingOf, titleAlone } from "./things.tsx";
import { step, type Known } from "./trail.ts";
import type { TreeMenuItem, TreeMenuLine } from "./tree-menu.tsx";
import { draggedPages, type TreeNode } from "./tree.tsx";

/** How many of a Project's Chats have a row; its page lists them all. */
export const chatsShown = 3;

/** The tree's rows and the Favourites', or undefined until the Projects are known. */
export function useTreeNodes(): { projects: TreeNode[]; favourites: TreeNode[] } | undefined {
  const router = useRouter();
  const projects = useProjects();
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const sessions = useSessions() ?? [];
  const pages = usePages() ?? [];
  const settings = useSettings();
  const save = useSaveSettings();
  const projectMenu = useProjectMenu();
  if (!projects) return undefined;
  const known: Known = { projects, workspaces, sessions, pages };
  const held = pagesByHolder(outsideTemplates(pages));

  const favourites = (settings?.favourites ?? []).flatMap((key): TreeNode[] => {
    const thing = thingOf(key, known);
    if (!thing) return [];
    const project = projects.find(({ id }) => step.project(id) === key);
    const workspace = workspaces.find(({ id }) => step.workspace(id) === key);
    const page = pages.find(({ id }) => step.page(id) === key);
    const menu = project
      ? projectMenu(project)
      : workspace
        ? workspaceMenu(router, workspace, workspaceSession(workspace, sessions))
        : page && [
            { label: t("shell.moveTo"), run: () => askWhereTo(page.id) },
            ...pageItems(router, page),
          ];
    return [{ ...thing, title: titleAlone(thing), ...(menu ? { menu } : {}) }];
  });

  const nodes = projects.map((project): TreeNode => {
    const { live } = orderWorkspaces(
      workspaces.filter((workspace) => workspace.projectId === project.id),
      settings?.workspaceOrder[project.id],
    );
    const chats = sessions.filter(
      (session) => session.projectId === project.id && !session.workspaceId,
    );
    const place = directlyIn(project.id);
    return {
      ...thingOf(step.project(project.id), known)!,
      unfoldedAtFirst: true,
      order: ordered("projects", project.id, step.project, idsOf(projects), (projectOrder) =>
        save({ projectOrder }),
      ),
      add: {
        label: t("shell.newIn", { place: project.name }),
        items: [
          ...newPageItems(router, place),
          {
            label: t("things.newChat"),
            run: () => void router.navigate(newChatLink({ projectId: project.id })),
          },
          // A Workspace works on a repository.
          ...(hasRepository(project)
            ? [
                {
                  label: t("projects.newWorkspace"),
                  run: () => useNew.getState().setWorkspaceIn(project.id),
                },
              ]
            : []),
        ],
      },
      menu: projectMenu(project),
      takesPage: takesPageInto(router, place),
      children: [
        ...live.map((workspace) => ({
          ...workspaceNode(router, workspace, known, held),
          order: ordered(
            `workspaces:${project.id}`,
            workspace.id,
            step.workspace,
            idsOf(live),
            (ids) => save({ workspaceOrder: { ...settings?.workspaceOrder, [project.id]: ids } }),
          ),
        })),
        ...pageNodes(router, place, known, held),
        ...chatNodes(project, chats, known),
        ...(hasRepository(project) ? [thingOf(step.code({ projectId: project.id }), known)!] : []),
      ],
    };
  });
  return { projects: nodes, favourites };
}

const idsOf = (things: readonly { id: string }[]) => things.map(({ id }) => id);

/** A row's place among its like, which the person arranges. */
function ordered(
  group: string,
  id: string,
  keyOf: (id: string) => string,
  ids: string[],
  save: (ids: string[]) => void,
): TreeNode["order"] {
  const at = ids.indexOf(id);
  return {
    group,
    drop: (key, edge) => {
      const dropped = ids.find((each) => keyOf(each) === key);
      if (dropped) save(placeId(ids, dropped, id, edge));
    },
    up: at > 0 ? () => save(moveId(ids, id, -1)) : undefined,
    down: at < ids.length - 1 ? () => save(moveId(ids, id, 1)) : undefined,
  };
}

function workspaceNode(
  router: AnyRouter,
  workspace: Workspace,
  known: Known,
  held: HeldPages,
): TreeNode {
  const checkout = { projectId: workspace.projectId, workspaceId: workspace.id };
  const place: PagePlace = { ...checkout, parentId: null };
  const session = workspaceSession(workspace, known.sessions);
  const { startSession } = workspaceActions(workspace, session);
  // Its current chat is on its own page; the others have rows, the newest first.
  const further = known.sessions.filter(
    (each) => each.workspaceId === workspace.id && each.id !== workspace.sessionId,
  );
  return {
    ...thingOf(step.workspace(workspace.id), known)!,
    add: {
      label: t("shell.newIn", { place: workspace.title }),
      items: [
        ...newPageItems(router, place),
        {
          label: t("things.newChat"),
          run: () => void router.navigate(newChatLink(checkout)),
          withheld: startSession.allowed ? null : withheldWords("newChat", startSession.reason),
        },
      ],
    },
    menu: workspaceMenu(router, workspace, session),
    takesPage: takesPageInto(router, place),
    children: [
      ...pageNodes(router, place, known, held),
      ...further.map((chat) => thingOf(step.chat(chat.id), known)!),
      // Until its Worktree is made there are no files to show.
      ...(workspace.worktree ? [thingOf(step.code(checkout), known)!] : []),
    ],
  };
}

/** What each place holds, by `pageHolder`. */
type HeldPages = ReadonlyMap<string, readonly Page[]>;

/** The Pages directly in a place, all of them in the person's order, each with those inside it. */
function pageNodes(router: AnyRouter, place: PagePlace, known: Known, held: HeldPages): TreeNode[] {
  const pages = held.get(pageHolder(place)) ?? [];
  const beside = (page: Page, other: Page | undefined, edge: "before" | "after") =>
    other &&
    (() =>
      void movePageTo(router.options.context.queryClient, page.id, { beside: other.id, edge }));
  return pages.map((page, index): TreeNode => {
    const inside = insideOf(page);
    const into = takesPageInto(router, inside);
    return {
      ...thingOf(step.page(page.id), known)!,
      add: {
        label: t("shell.newIn", { place: pageTitle(page) }),
        items: page.database
          ? [{ label: t("shell.newRow"), run: () => void newRow(router, page) }]
          : newPageItems(router, inside),
      },
      order: {
        group: draggedPages,
        up: beside(page, pages[index - 1], "before"),
        down: beside(page, pages[index + 1], "after"),
        to: () => askWhereTo(page.id),
        copy: {
          label: t("shell.duplicate"),
          run: () => void duplicatePage(router.options.context.queryClient, page),
          withheld: whyNoDuplicate(router.options.context.queryClient, page),
        },
      },
      menu: pageItems(router, page),
      takesPage: (key, spot) => {
        const dragged = known.pages.find(({ id }) => step.page(id) === key);
        // Not into itself, nor into anything in it.
        if (!dragged || pagesUnder(known.pages, dragged.id).includes(page)) return undefined;
        return spot === "into" ? into(key, spot) : beside(dragged, page, spot);
      },
      // A Database's rows show on its page alone.
      children: page.database ? [] : pageNodes(router, inside, known, held),
    };
  });
}

/** Puts a Page dropped on the row of a Project, a Workspace or a Page on top of the Pages there. */
const takesPageInto =
  (router: AnyRouter, place: PagePlace): NonNullable<TreeNode["takesPage"]> =>
  (key, spot) =>
    spot === "into"
      ? () =>
          void movePageTo(router.options.context.queryClient, key.slice(step.page("").length), {
            in: place,
          })
      : undefined;

const newPageItems = (router: AnyRouter, place: PagePlace): TreeMenuLine[] => [
  { label: t("shell.newPage"), run: () => void newPage(router, place) },
  { label: t("shell.newDatabase"), choices: newDatabaseChoices(router, () => place) },
];

/** The one of today where a day has only one. */
const newRow = (router: AnyRouter, database: Page): Promise<void> =>
  isDailyNotes(router.options.context.queryClient, database.id)
    ? openToday(router)
    : newPage(router, insideOf(database));

/** What a Page's row offers besides its place among the others. */
const pageItems = (router: AnyRouter, page: Page): TreeMenuItem[] => [
  copyMarkdownItem(router.options.context.queryClient, page),
  ...(page.database ? [importItem(page)] : []),
  exportItem({ kind: "page", id: page.id }),
  {
    label: t("shell.delete"),
    run: () => void deletePage(router.options.context.queryClient, page),
    separated: true,
  },
];

/** A Project's newest Chats, and the way to the rest. */
function chatNodes(project: Project, chats: readonly Session[], known: Known): TreeNode[] {
  const nodes: TreeNode[] = chats
    .slice(0, chatsShown)
    .map((chat) => thingOf(step.chat(chat.id), known)!);
  if (chats.length > chatsShown) {
    nodes.push({
      key: `all-chats:${project.id}`,
      title: t("things.allChats"),
      icon: <MessagesSquare />,
      link: { ...projectLink(project.id), hash: allChatsHash },
    });
  }
  return nodes;
}

/** The Project page's list of chats, which "All chats" scrolls to. */
export const allChatsHash = "chats";
