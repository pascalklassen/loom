// The things that open as a page and that the person comes back to: a Project,
// a Workspace, a chat, a Page, some code. Each by its step in the trail, as it shows
// in a row or on a card: the tree, the Favourites, Home. A later kind of
// thing is one more case here.

import { t } from "@loom/language";
import {
  pagesAbove,
  pageTitle,
  workspaceSession,
  workspaceStateFacts,
  type Session,
  type Workspace,
} from "@loom/contract";
import { StatusMark } from "@loom/ui/components/status";
import type { NavigateOptions } from "@tanstack/react-router";
import { GitPullRequestArrow, MessageCircle, SquareTerminal } from "lucide-react";
import type { ReactNode } from "react";
import { PageIcon } from "../pages/page-icon.tsx";
import { ProjectMark } from "../projects/project-mark.tsx";
import { workspaceStatus } from "../workspaces/workspace-summary.ts";
import { step, stepOf, useKnown, type Known } from "./trail.ts";

export interface Thing {
  /** Its step in the trail. */
  key: string;
  title: string;
  icon: ReactNode;
  link: NavigateOptions;
  /** How it is doing, in one mark with a name; nothing while that is nothing special. */
  mark?: ReactNode;
  /** Null for a chat across all Projects. */
  projectId: string | null;
  /** The names of what it is in, the outermost first. */
  within: string[];
  /** Its Workspace is closed, or it is one that is. */
  closed?: boolean;
}

/** A thing by its step; undefined for what is none, isn't known yet, or is gone. */
export function thingOf(key: string, known: Known): Thing | undefined {
  const found = stepOf(key, known);
  if (!found) return undefined;
  const kind = key.slice(0, key.indexOf(":"));
  const id = key.slice(kind.length + 1);
  const project = (projectId: string) => known.projects.find((each) => each.id === projectId);
  const workspace = (workspaceId: string | undefined) =>
    known.workspaces.find((each) => each.id === workspaceId);
  switch (kind) {
    case "project":
      return {
        key,
        ...found,
        icon: <ProjectMark project={project(id)!} />,
        projectId: id,
        within: [],
      };
    case "workspace": {
      const own = workspace(id)!;
      const holder = project(own.projectId);
      return (
        holder && {
          key,
          ...found,
          icon: <GitPullRequestArrow />,
          mark: workspaceMark(own, workspaceSession(own, known.sessions)),
          projectId: holder.id,
          within: [holder.name],
          closed: hasEnded(own),
        }
      );
    }
    case "chat": {
      const chat = known.sessions.find((each) => each.id === id)!;
      const own = {
        key,
        ...found,
        icon: <MessageCircle />,
        mark:
          chat.state === "needs-you" || chat.state === "working" ? (
            <StatusMark status={chat.state} />
          ) : null,
      };
      if (chat.projectId === null)
        return { ...own, projectId: null, within: [t("things.allProjects")] };
      const holder = project(chat.projectId);
      const between = workspace(chat.workspaceId);
      return (
        holder && {
          ...own,
          projectId: holder.id,
          within: [holder.name, ...(between ? [between.title] : [])],
          closed: hasEnded(between),
        }
      );
    }
    case "page": {
      const own = known.pages.find((each) => each.id === id)!;
      const holder = project(own.projectId);
      const between = workspace(own.workspaceId ?? undefined);
      return (
        holder && {
          key,
          ...found,
          icon: <PageIcon {...own} />,
          projectId: holder.id,
          within: [
            holder.name,
            ...(between ? [between.title] : []),
            ...pagesAbove(known.pages, own).map(pageTitle),
          ],
          closed: hasEnded(between),
        }
      );
    }
    case "code": {
      const between = workspace(id);
      const holder = project(between?.projectId ?? id);
      // A Workspace that ended has no files left to show.
      if (!holder || hasEnded(between)) return undefined;
      return {
        key,
        ...found,
        icon: <SquareTerminal />,
        projectId: holder.id,
        within: [holder.name, ...(between ? [between.title] : [])],
      };
    }
  }
  return undefined;
}

const hasEnded = (workspace: Workspace | undefined) =>
  workspace !== undefined && workspaceStateFacts[workspace.state].ended;

/** Finds things by their steps, in what is known now. */
export function useThings(): (key: string) => Thing | undefined {
  const known = useKnown();
  return (key) => thingOf(key, known);
}

/** What a thing is called away from its place: code by whose it is. */
export function titleAlone({ key, title, within }: Thing): string {
  return key.startsWith("code:") ? t("shell.codeIn", { place: within.at(-1)! }) : title;
}

/** Whether a step is a thing, not a page of Loom's own such as the Inbox, or a chat not started yet. */
export function isThing(key: string): boolean {
  return [step.project(""), step.workspace(""), step.chat(""), step.page(""), "code:"].some(
    (kind) => key.startsWith(kind),
  );
}

/** A Workspace's status, each with a shape of its own; quiet when idle. */
function workspaceMark(workspace: Workspace, session: Session | undefined): ReactNode {
  const status = workspaceStatus(workspace, session);
  switch (status.kind) {
    case "status":
      return <StatusMark status={status.status} />;
    case "failure":
      return <StatusMark status="failed" label={status.text} />;
    case "spinner":
      return <StatusMark status="busy" label={status.label} />;
    case "age":
      return null;
  }
}
