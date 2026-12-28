// What the sidebar's trees hold. The tree itself: the Projects in the person's
// order and, under each, its open Workspaces, its Pages, its newest Chats and its
// code, a new thing on top of its like (docs/adr/0001-workspace-tree.md). A
// Project without a repository has no Workspaces and no code. A later kind
// of thing adds a function here that makes its rows. Over it, the Favourites.

import {
  hasRepository,
  workspaceActions,
  workspaceSession,
  type PagePlace,
  type Project,
  type Session,
  type Workspace,
} from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { MessagesSquare } from "lucide-react";
import { useSessions } from "../chats/sessions-query.ts";
import { newPage, usePages } from "../pages/pages-query.ts";
import { useProjectMenu } from "../projects/project-menu.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useSaveSettings, useSettings } from "../settings/settings-query.ts";
import { workspaceMenu } from "../workspaces/workspace-menu.ts";
import { moveId, orderWorkspaces, placeId } from "../workspaces/workspace-order.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { newChatLink, projectLink } from "./links.ts";
import { useNew } from "./new-store.ts";
import { thingOf, titleAlone } from "./things.tsx";
import { step, type Known } from "./trail.ts";
import type { TreeMenuItem } from "./tree-menu.tsx";
import type { TreeNode } from "./tree.tsx";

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

  const favourites = (settings?.favourites ?? []).flatMap((key): TreeNode[] => {
    const thing = thingOf(key, known);
    if (!thing) return [];
    const project = projects.find(({ id }) => step.project(id) === key);
    const workspace = workspaces.find(({ id }) => step.workspace(id) === key);
    const menu = project
      ? projectMenu(project)
      : workspace && workspaceMenu(router, workspace, workspaceSession(workspace, sessions));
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
    return {
      ...thingOf(step.project(project.id), known)!,
      unfoldedAtFirst: true,
      order: ordered("projects", project.id, step.project, idsOf(projects), (projectOrder) =>
        save({ projectOrder }),
      ),
      add: {
        label: `New in ${project.name}`,
        items: [
          newPageItem(router, { projectId: project.id, workspaceId: null }),
          // Chats and Workspaces work on a repository.
          ...(hasRepository(project)
            ? [
                {
                  label: "New chat",
                  run: () => void router.navigate(newChatLink({ projectId: project.id })),
                },
                {
                  label: "New Workspace",
                  run: () => useNew.getState().setWorkspaceIn(project.id),
                },
              ]
            : []),
        ],
      },
      menu: projectMenu(project),
      children: [
        ...live.map((workspace) => ({
          ...workspaceNode(router, workspace, known),
          order: ordered(
            `workspaces:${project.id}`,
            workspace.id,
            step.workspace,
            idsOf(live),
            (ids) => save({ workspaceOrder: { ...settings?.workspaceOrder, [project.id]: ids } }),
          ),
        })),
        ...pageNodes({ projectId: project.id, workspaceId: null }, known),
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

function workspaceNode(router: AnyRouter, workspace: Workspace, known: Known): TreeNode {
  const checkout = { projectId: workspace.projectId, workspaceId: workspace.id };
  const session = workspaceSession(workspace, known.sessions);
  const { startSession } = workspaceActions(workspace, session);
  // Its current chat is on its own page; the others have rows, the newest first.
  const further = known.sessions.filter(
    (each) => each.workspaceId === workspace.id && each.id !== workspace.sessionId,
  );
  return {
    ...thingOf(step.workspace(workspace.id), known)!,
    add: {
      label: `New in ${workspace.title}`,
      items: [
        newPageItem(router, checkout),
        {
          label: "New chat",
          run: () => void router.navigate(newChatLink(checkout)),
          withheld: startSession.allowed ? null : withheldWords("A new chat", startSession.reason),
        },
      ],
    },
    menu: workspaceMenu(router, workspace, session),
    children: [
      ...pageNodes(checkout, known),
      ...further.map((chat) => thingOf(step.chat(chat.id), known)!),
      // Until its Worktree is made there are no files to show.
      ...(workspace.worktree ? [thingOf(step.code(checkout), known)!] : []),
    ],
  };
}

/** The Pages directly in a Project or a Workspace: all of them, the newest on top. */
function pageNodes(place: PagePlace, known: Known): TreeNode[] {
  return known.pages
    .filter((page) => page.projectId === place.projectId && page.workspaceId === place.workspaceId)
    .toReversed()
    .map((page) => thingOf(step.page(page.id), known)!);
}

const newPageItem = (router: AnyRouter, place: PagePlace): TreeMenuItem => ({
  label: "New Page",
  run: () => void newPage(router, place),
});

/** A Project's newest Chats, and the way to the rest. */
function chatNodes(project: Project, chats: readonly Session[], known: Known): TreeNode[] {
  const nodes: TreeNode[] = chats
    .slice(0, chatsShown)
    .map((chat) => thingOf(step.chat(chat.id), known)!);
  if (chats.length > chatsShown) {
    nodes.push({
      key: `all-chats:${project.id}`,
      title: "All chats",
      icon: <MessagesSquare />,
      link: { ...projectLink(project.id), hash: allChatsHash },
    });
  }
  return nodes;
}

/** The Project page's list of chats, which "All chats" scrolls to. */
export const allChatsHash = "chats";
