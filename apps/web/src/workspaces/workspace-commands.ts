// The Workspace actions' dialogs, for the palette, the keyboard and the
// sidebar: asking to land or close a Workspace opens its page, whose Land and
// Close then take it from here, with their own dialogs. Each request names the Workspace
// it is for.

import { create } from "zustand";

interface WorkspaceCommandsState {
  /** The Workspace whose Land dialog should open. */
  landing: string | null;
  setLanding(workspaceId: string | null): void;
  /** The Workspace to close, asking first when its Worktree holds uncommitted changes. */
  closing: string | null;
  setClosing(workspaceId: string | null): void;
}

export const useWorkspaceCommands = create<WorkspaceCommandsState>()((set) => ({
  landing: null,
  setLanding: (landing) => set({ landing }),
  closing: null,
  setClosing: (closing) => set({ closing }),
}));
