// Where the workbench is: a Workspace, a Project's main checkout, or nothing
// chosen yet, and the thread its Agent panel shows. The URL is its home (docs/decisions/frontend-state.md); panels
// read it from this context rather than from the route, so they render the
// same in a story and in a phone's single column.

import { createContext, use } from "react";

export interface WorkbenchPlace {
  projectId: string | null;
  workspaceId: string | null;
  /** The Session the URL names (`?thread=`); the layout doesn't depend on it. */
  threadId: string | null;
}

export const nowhere: WorkbenchPlace = { projectId: null, workspaceId: null, threadId: null };

export const WorkbenchPlaceContext = createContext<WorkbenchPlace>(nowhere);

export function useWorkbenchPlace(): WorkbenchPlace {
  return use(WorkbenchPlaceContext);
}

/** One key per place whose layout differs: a Workspace's own, or the default for the rest. */
export function placeKey(place: WorkbenchPlace): string {
  return place.workspaceId
    ? `workspace:${place.workspaceId}`
    : place.projectId
      ? `project:${place.projectId}`
      : "nowhere";
}

/**
 * The tab the URL names as active (`file:src/app.ts`), or undefined: what the
 * Files panel reveals. The workbench provides it beside the place.
 */
export const ActiveTabContext = createContext<string | undefined>(undefined);

export function useActiveTab(): string | undefined {
  return use(ActiveTabContext);
}
