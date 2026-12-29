// The Workspace actions in the palette and the keyboard (spec #9, story 69):
// what the Workspace's page offers, for the Workspace the person is at. One the lifecycle withholds is
// still listed, with its reason in the web app's words, as the buttons say.

import {
  workspaceActions,
  workspaceSession,
  type Project,
  type Session,
  type Workspace,
  type WorkspaceAction,
} from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type MutationOptions } from "@tanstack/react-query";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { wholeChangeKey } from "../git/git-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { workspaceIdHere } from "../shell/here.ts";
import { workspaceLink } from "../shell/links.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { askForDialog } from "../workspaces/workspace-commands.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import type { Action, ActionContext } from "./actions.ts";

type Router = ActionContext["router"];

const noShortcut = { mac: [], windows: [], linux: [] };

/** The Workspace the person is at, as the cache has it. */
function workspaceHere(router: Router): Workspace | undefined {
  const id = workspaceIdHere(router);
  if (!id) return undefined;
  const workspaces = router.options.context.queryClient.getQueryData<Workspace[]>(
    workspacesQuery.queryKey,
  );
  return workspaces?.find((workspace) => workspace.id === id);
}

/** Why `action` is withheld at the Workspace, in words; null when it may run. */
function lifecycleWords(
  router: Router,
  workspace: Workspace,
  action: WorkspaceAction,
  doing: string,
): string | null {
  const sessions = router.options.context.queryClient.getQueryData<Session[]>(
    sessionsQuery.queryKey,
  );
  const session = sessions && workspaceSession(workspace, sessions);
  const answer = workspaceActions(workspace, session)[action];
  return answer.allowed ? null : withheldWords(doing, answer.reason);
}

/** The Workspace's Project has no check command, so there is no check to run. */
function noCheckCommand(router: Router, workspace: Workspace): string | null {
  const projects = router.options.context.queryClient.getQueryData<Project[]>(
    projectsQuery.queryKey,
  );
  const project = projects?.find((candidate) => candidate.id === workspace.projectId);
  return project && !project.checkCommand
    ? "The Project has no check command: set one in Project settings."
    : null;
}

/** The Check is in the bar of what changed, which isn't there while nothing has. */
function nothingChanged(router: Router, workspace: Workspace): string | null {
  const change = router.options.context.queryClient.getQueryData(wholeChangeKey(workspace.id));
  return change?.files.length === 0 ? "Nothing has changed yet." : null;
}

/** Why setup can't run: the Workspace's Project has no setup command. */
function noSetupCommand(router: Router, workspace: Workspace): string | null {
  const projects = router.options.context.queryClient.getQueryData<Project[]>(
    projectsQuery.queryKey,
  );
  const project = projects?.find((candidate) => candidate.id === workspace.projectId);
  return project && !project.setupCommand
    ? "The Project has no setup command: set one in Project settings."
    : null;
}

/** Calls the server through Query; a failure says what failed, and why. */
function call<O, I>(
  router: Router,
  options: MutationOptions<O, Error, I>,
  input: I,
  failed: string,
  done?: string,
): void {
  new MutationObserver(router.options.context.queryClient, options).mutate(input).then(
    () => done && toast.success(done),
    (error: unknown) =>
      toast.error(failed, { description: error instanceof Error ? error.message : undefined }),
  );
}

interface WorkspaceCommand {
  id: string;
  title: string;
  keywords: string[];
  /** The lifecycle's action, and the action named as a noun for its withheld words. */
  action: WorkspaceAction;
  doing: string;
  /** Another reason it can't run, beyond the lifecycle's. */
  also?: (router: Router, workspace: Workspace) => string | null;
  /** Listed only when this holds; listed always when absent. */
  shown?: (workspace: Workspace) => boolean;
  run: (router: Router, workspace: Workspace) => void;
}

const commands: WorkspaceCommand[] = [
  {
    id: "workspace.runCheck",
    title: "Run the check",
    keywords: ["check", "test", "verify", "ci"],
    action: "runCheck",
    doing: "Running the check",
    also: (router, workspace) =>
      noCheckCommand(router, workspace) ?? nothingChanged(router, workspace),
    run: (router, workspace) => {
      void router.navigate(workspaceLink(workspace));
      call(
        router,
        orpc.workspace.runCheck.mutationOptions(),
        { workspaceId: workspace.id },
        "Couldn't run the check",
      );
    },
  },
  {
    id: "workspace.stopCheck",
    title: "Stop the check",
    keywords: ["check", "cancel"],
    action: "stopCheck",
    doing: "Stopping the check",
    shown: (workspace) => workspace.check?.state === "running",
    run: (router, workspace) =>
      call(
        router,
        orpc.workspace.stopCheck.mutationOptions(),
        { workspaceId: workspace.id },
        "Couldn't stop the check",
      ),
  },
  {
    id: "workspace.sendCheck",
    title: "Send the failed check to Claude",
    keywords: ["check", "fix", "output"],
    action: "sendCheck",
    doing: "Sending the check",
    run: (router, workspace) =>
      call(
        router,
        orpc.workspace.sendCheck.mutationOptions(),
        { workspaceId: workspace.id },
        "Couldn't send the check output",
        "The check's output went to Claude",
      ),
  },
  {
    id: "workspace.land",
    title: "Land the Workspace…",
    keywords: ["merge", "squash", "pull request", "pr", "ship"],
    action: "land",
    doing: "Landing",
    run: (router, workspace) => {
      void router.navigate(workspaceLink(workspace));
      askForDialog("landing", workspace.id);
    },
  },
  {
    id: "workspace.close",
    title: "Close the Workspace…",
    keywords: ["remove", "discard", "worktree"],
    action: "close",
    doing: "Closing",
    run: (router, workspace) => {
      void router.navigate(workspaceLink(workspace));
      askForDialog("closing", workspace.id);
    },
  },
  {
    id: "workspace.retrySetup",
    title: "Run the setup again",
    keywords: ["setup", "retry", "install"],
    action: "retrySetup",
    doing: "Running the setup again",
    run: (router, workspace) =>
      call(
        router,
        orpc.workspace.retrySetup.mutationOptions(),
        { workspaceId: workspace.id },
        "Couldn't run the setup again",
      ),
  },
  {
    // An open Workspace's setup: again, or for the first time when it was skipped.
    id: "workspace.runSetup",
    title: "Run the setup",
    keywords: ["setup", "install", "run setup"],
    action: "runSetup",
    doing: "Running the setup",
    also: noSetupCommand,
    run: (router, workspace) =>
      call(
        router,
        orpc.workspace.runSetup.mutationOptions(),
        { workspaceId: workspace.id },
        "Couldn't run the setup",
      ),
  },
  {
    id: "workspace.startAnyway",
    title: "Start without the setup",
    keywords: ["setup", "skip", "start anyway"],
    action: "startAnyway",
    doing: "Starting without the setup",
    run: (router, workspace) =>
      call(
        router,
        orpc.workspace.startAnyway.mutationOptions(),
        { workspaceId: workspace.id },
        "Couldn't start the Workspace",
      ),
  },
];

/** Why the command can't run at the Workspace now, or null. */
function why(command: WorkspaceCommand, router: Router, workspace: Workspace): string | null {
  return (
    lifecycleWords(router, workspace, command.action, command.doing) ??
    command.also?.(router, workspace) ??
    null
  );
}

/** The palette's and the keyboard's Workspace actions, at a Workspace only. */
export const workspaceCommands: Action[] = commands.map((command) => ({
  id: command.id,
  title: command.title,
  group: "Workspaces",
  keywords: command.keywords,
  shortcuts: noShortcut,
  available: ({ router }) => {
    const workspace = workspaceHere(router);
    return workspace !== undefined && (command.shown?.(workspace) ?? true);
  },
  withheld: ({ router }) => {
    const workspace = workspaceHere(router);
    return workspace ? why(command, router, workspace) : null;
  },
  run: ({ router }) => {
    const workspace = workspaceHere(router);
    if (!workspace) return;
    // A key bound to it says why it waits; the palette shows it beside the entry.
    const reason = why(command, router, workspace);
    if (reason) toast(reason);
    else command.run(router, workspace);
  },
}));
