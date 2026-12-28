// What the sidebar's tree holds: the Projects in the person's order and, under
// each, its open Workspaces, its newest Chats and its code, a new thing on top
// of its like (docs/adr/0001-workspace-tree.md). A later kind of thing adds a
// function here that makes its rows.

import {
  workspaceActions,
  workspaceSession,
  type Project,
  type Session,
  type Workspace,
} from "@loom/contract";
import { StatusMark } from "@loom/ui/components/status";
import { useQuery } from "@tanstack/react-query";
import { useRouter, type AnyRouter } from "@tanstack/react-router";
import {
  GitPullRequestArrow,
  LoaderCircle,
  MessageCircle,
  MessagesSquare,
  SquareTerminal,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { useSessions } from "../chats/sessions-query.ts";
import { ProjectMark } from "../projects/project-mark.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { useRemoveProject } from "../projects/use-remove-project.ts";
import { useSaveSettings, useSettings } from "../settings/settings-query.ts";
import { useWorkspaceCommands } from "../workspaces/workspace-commands.ts";
import { moveId, orderWorkspaces, placeId } from "../workspaces/workspace-order.ts";
import { workspaceStatus } from "../workspaces/workspace-summary.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { copyText } from "./copy-text.ts";
import {
  chatLink,
  codeLink,
  newChatLink,
  projectLink,
  settingsLink,
  workspaceLink,
  type Checkout,
} from "./links.ts";
import { useNew } from "./new-store.ts";
import { step } from "./trail.ts";
import type { TreeMenuItem } from "./tree-menu.tsx";
import type { TreeNode } from "./tree.tsx";

/** How many of a Project's Chats have a row; its page lists them all. */
export const chatsShown = 3;

/** The tree's rows, or undefined until the Projects are known. */
export function useTreeNodes(): TreeNode[] | undefined {
  const router = useRouter();
  const projects = useProjects();
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const sessions = useSessions() ?? [];
  const settings = useSettings();
  const save = useSaveSettings();
  const { remove } = useRemoveProject();
  if (!projects) return undefined;

  return projects.map((project): TreeNode => {
    const { live } = orderWorkspaces(
      workspaces.filter((workspace) => workspace.projectId === project.id),
      settings?.workspaceOrder[project.id],
    );
    const chats = sessions.filter(
      (session) => session.projectId === project.id && !session.workspaceId,
    );
    return {
      key: step.project(project.id),
      title: project.name,
      icon: <ProjectMark project={project} />,
      link: projectLink(project.id),
      unfoldedAtFirst: true,
      order: ordered("projects", project.id, step.project, idsOf(projects), (projectOrder) =>
        save({ projectOrder }),
      ),
      add: {
        label: `New in ${project.name}`,
        items: [
          {
            label: "New chat",
            run: () => void router.navigate(newChatLink({ projectId: project.id })),
          },
          { label: "New Workspace", run: () => useNew.getState().setWorkspaceIn(project.id) },
        ],
      },
      menu: [
        {
          label: "Project settings",
          run: () => void router.navigate(settingsLink),
          separated: true,
        },
        {
          label: "Remove Project",
          run: () => remove(project),
          destructive: true,
          separated: true,
        },
      ],
      children: [
        ...live.map((workspace) => ({
          ...workspaceNode(router, workspace, sessions),
          order: ordered(
            `workspaces:${project.id}`,
            workspace.id,
            step.workspace,
            idsOf(live),
            (ids) => save({ workspaceOrder: { ...settings?.workspaceOrder, [project.id]: ids } }),
          ),
        })),
        ...chatNodes(project, chats),
        codeNode({ projectId: project.id }),
      ],
    };
  });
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
  sessions: readonly Session[],
): TreeNode {
  const checkout: Checkout = { projectId: workspace.projectId, workspaceId: workspace.id };
  const session = workspaceSession(workspace, sessions);
  // Its current chat is on its own page; the others have rows, the newest first.
  const further = sessions.filter(
    (each) => each.workspaceId === workspace.id && each.id !== workspace.sessionId,
  );
  return {
    key: step.workspace(workspace.id),
    title: workspace.title,
    icon: <GitPullRequestArrow />,
    link: workspaceLink(workspace),
    mark: <WorkspaceMark workspace={workspace} session={session} />,
    add: {
      label: `New chat in ${workspace.title}`,
      items: [
        {
          label: "New chat",
          run: () => void router.navigate(newChatLink(checkout)),
          withheld: workspace.worktree ? null : "The Worktree isn't made yet.",
        },
      ],
    },
    menu: workspaceMenu(router, workspace, session),
    children: [
      ...further.map(chatNode),
      // Until its Worktree is made there are no files to show.
      ...(workspace.worktree ? [codeNode(checkout)] : []),
    ],
  };
}

/** A Workspace's status at the end of its row, each with a shape of its own; quiet when idle. */
function WorkspaceMark({
  workspace,
  session,
}: {
  workspace: Workspace;
  session: Session | undefined;
}): ReactNode {
  const status = workspaceStatus(workspace, session);
  switch (status.kind) {
    case "status":
      return <StatusMark status={status.status} />;
    case "failure":
      return (
        <TriangleAlert
          role="img"
          aria-label={status.text}
          className="size-3.5 shrink-0 text-destructive"
        />
      );
    case "spinner":
      return (
        <LoaderCircle
          role="img"
          aria-label={status.label}
          className="size-3.5 shrink-0 animate-spin text-muted-foreground"
        />
      );
    case "age":
      return null;
  }
}

function workspaceMenu(
  router: AnyRouter,
  workspace: Workspace,
  session: Session | undefined,
): TreeMenuItem[] {
  const can = workspaceActions(workspace, session);
  /** Land and Close are in Code's Changes, with their dialogs: go there, and ask. */
  const ask = async (asking: "setLanding" | "setClosing") => {
    await router.navigate(
      codeLink({ projectId: workspace.projectId, workspaceId: workspace.id }, { panel: "changes" }),
    );
    useWorkspaceCommands.getState()[asking](workspace.id);
  };
  const branch = workspace.worktree?.branch;
  const path = workspace.worktree?.path;
  return [
    {
      label: "Copy branch name",
      run: () => branch && copyText(branch, "Branch name"),
      withheld: branch ? null : "The Worktree isn't made yet.",
    },
    {
      label: "Copy Worktree path",
      run: () => path && copyText(path, "Worktree path"),
      withheld: path ? null : "The Worktree isn't made yet.",
    },
    {
      label: "Land…",
      run: () => void ask("setLanding"),
      withheld: can.land.allowed ? null : withheldWords("Landing", can.land.reason),
      separated: true,
    },
    {
      label: "Close",
      run: () => void ask("setClosing"),
      withheld: can.close.allowed
        ? null
        : workspace.state === "landing"
          ? "Landing closes the Workspace itself."
          : withheldWords("Closing", can.close.reason),
      destructive: true,
    },
  ];
}

/** A Project's newest Chats, and the way to the rest. */
function chatNodes(project: Project, chats: readonly Session[]): TreeNode[] {
  const nodes = chats.slice(0, chatsShown).map(chatNode);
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

function chatNode(chat: Session): TreeNode {
  return {
    key: step.chat(chat.id),
    title: chat.title,
    icon: <MessageCircle />,
    link: chatLink(chat),
    mark:
      chat.state === "needs-you" || chat.state === "working" ? (
        <StatusMark status={chat.state} />
      ) : null,
  };
}

function codeNode(checkout: Checkout): TreeNode {
  return {
    key: step.code(checkout),
    title: "Code",
    icon: <SquareTerminal />,
    link: codeLink(checkout),
  };
}
