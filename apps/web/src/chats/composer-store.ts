// Composer drafts (docs/decisions/frontend-state.md, "Local UI"): what the
// person has typed and not sent, per Chat, kept while they move around.
// `new:<projectId>` holds a Project's next Chat.

import { create } from "zustand";

interface ComposerState {
  drafts: Record<string, string>;
  setDraft(key: string, text: string): void;
  clearDraft(key: string): void;
}

export const useComposerStore = create<ComposerState>()((set) => ({
  drafts: {},
  setDraft: (key, text) => set((state) => ({ drafts: { ...state.drafts, [key]: text } })),
  clearDraft: (key) =>
    set((state) => {
      const { [key]: _gone, ...drafts } = state.drafts;
      return { drafts };
    }),
}));

export const newChatDraftKey = (projectId: string) => `new:${projectId}`;
/** The draft of a workspace's next thread. */
export const newThreadDraftKey = (workspaceId: string) => `new-thread:${workspaceId}`;
/** The draft of a Project's next workspace. */
export const newWorkspaceDraftKey = (projectId: string) => `new-workspace:${projectId}`;
/** The commit message being written in a workspace's Changes panel. */
export const commitMessageKey = (workspaceId: string) => `commit:${workspaceId}`;
