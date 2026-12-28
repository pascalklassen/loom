// The dialogs that make something new, or give a Project its repository. The shell shows them, so the sidebar,
// a page, the palette and a shortcut all open the same ones.

import { create } from "zustand";

interface NewState {
  /** Whether New Project shows. */
  addingProject: boolean;
  setAddingProject: (adding: boolean) => void;
  /** The Project New Workspace shows for, or null while it is closed. */
  workspaceIn: string | null;
  setWorkspaceIn: (projectId: string | null) => void;
  /** The Project "Add a repository…" shows for, or null while it is closed. */
  repositoryFor: string | null;
  setRepositoryFor: (projectId: string | null) => void;
}

export const useNew = create<NewState>()((set) => ({
  addingProject: false,
  setAddingProject: (addingProject) => set({ addingProject }),
  workspaceIn: null,
  setWorkspaceIn: (workspaceIn) => set({ workspaceIn }),
  repositoryFor: null,
  setRepositoryFor: (repositoryFor) => set({ repositoryFor }),
}));
