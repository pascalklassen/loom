// Where the workbench is: a Workspace, or a Project's main checkout. The URL is
// its home; tabs, Files and Changes read it from this context rather than from
// the route, so they render the same in a story and on a phone.

import { createContext, use } from "react";

export interface WorkbenchPlace {
  projectId: string | null;
  workspaceId: string | null;
}

/** Where Code itself is: always at a Project's own checkout, or one of its Workspaces'. */
export interface CodePlace extends WorkbenchPlace {
  projectId: string;
}

export const nowhere: WorkbenchPlace = { projectId: null, workspaceId: null };

export const WorkbenchPlaceContext = createContext<WorkbenchPlace>(nowhere);

export function useWorkbenchPlace(): WorkbenchPlace {
  return use(WorkbenchPlaceContext);
}

/** One key per place, each with a layout of its own. */
export function placeKey(place: WorkbenchPlace): string {
  return place.workspaceId
    ? `workspace:${place.workspaceId}`
    : place.projectId
      ? `project:${place.projectId}`
      : "nowhere";
}

/**
 * The tab the URL names as active (`file:src/app.ts`), or undefined: what the
 * Files reveals. The workbench provides it beside the place.
 */
export const ActiveTabContext = createContext<string | undefined>(undefined);

export function useActiveTab(): string | undefined {
  return use(ActiveTabContext);
}
