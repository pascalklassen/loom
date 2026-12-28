// Taking a Project out of Loom, asked for by its "…" in the sidebar or over its page.
// One that holds Pages asks first; the shell shows that dialog.

import type { Project } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { knownNow, removeProject } from "../trash/deleting.ts";
import { focusedNow } from "../workspaces/workspace-commands.ts";

interface RemoveProjectState {
  open: boolean;
  /** The Project asked about, or the last one that was. */
  project: Project | null;
  /** What had the focus as it was asked for. */
  opener: HTMLElement | null;
}

export const useRemoveProject = create<RemoveProjectState>()(() => ({
  open: false,
  project: null,
  opener: null,
}));

export function askToRemove(queryClient: QueryClient, project: Project): void {
  if (knownNow(queryClient).pages.some(({ projectId }) => projectId === project.id)) {
    useRemoveProject.setState({ open: true, project, opener: focusedNow() });
  } else {
    void removeProject(queryClient, project);
  }
}
