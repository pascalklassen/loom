// The sign of each place in Loom, by its step in the trail: the same in the sidebar, in a row,
// on a card and on a window's tab. A Page has its own icon, once it has one.

import {
  CalendarDays,
  GitPullRequestArrow,
  House,
  Inbox,
  ListTodo,
  MessageCircle,
  Settings,
  SquareTerminal,
  Trash2,
} from "lucide-react";
import type { ReactNode } from "react";
import { PageIcon } from "../pages/page-icon.tsx";
import { ProjectMark } from "../projects/project-mark.tsx";
import { step, type Known } from "./trail.ts";

const own: Record<string, ReactNode> = {
  [step.home]: <House aria-hidden />,
  [step.today]: <CalendarDays aria-hidden />,
  [step.allTasks]: <ListTodo aria-hidden />,
  [step.inbox]: <Inbox aria-hidden />,
  [step.trash]: <Trash2 aria-hidden />,
  [step.settings]: <Settings aria-hidden />,
};

/** Nothing for an address that names no place, and for a Project or a Page that isn't known. */
export function placeIcon(key: string, known: Pick<Known, "projects" | "pages">): ReactNode {
  const [kind, id] = key.split(":");
  switch (kind) {
    case "project": {
      const project = known.projects.find((each) => each.id === id);
      return project && <ProjectMark project={project} />;
    }
    case "page": {
      const page = known.pages.find((each) => each.id === id);
      return page && <PageIcon {...page} />;
    }
    case "project-settings":
      return <Settings aria-hidden />;
    case "workspace":
      return <GitPullRequestArrow aria-hidden />;
    case "chat":
    case "new-chat":
      return <MessageCircle aria-hidden />;
    case "code":
      return <SquareTerminal aria-hidden />;
  }
  return own[key];
}

/** The sign of a page of Loom's own, such as the Inbox. */
export const ownIcon = (key: string): ReactNode => own[key];
