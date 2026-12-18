// What the person has filled into New Workspace and not created yet, per
// Project, kept until a Create succeeds (docs/adr/0002-new-workspace-from-a-source.md).
// The first message's words and chips live in the composer store, under
// `newWorkspaceComposerKey`, like every composer's.

import type { WorkspaceSource } from "@loom/contract";
import { create } from "zustand";

/** What the Workspace is made from, besides a name. */
export type Picked =
  | { kind: "source"; source: WorkspaceSource }
  /** A branch the person has, checked out as it is. */
  | { kind: "branch"; name: string };

/** Where Create From looks: anything, GitHub's issues and PRs, branches, or a name typed. */
export type CreateFromTab = "smart" | "github" | "branch" | "name";

export interface NewWorkspaceDraft {
  tab: CreateFromTab;
  /** What is typed into Create From. */
  query: string;
  picked: Picked | null;
  /** The title as typed; empty takes it from what is picked, or the first message. */
  name: string;
  /** Null for the Project's base branch. */
  baseBranch: string | null;
  /** The new branch's exact name; null for `<prefix>/<slug>`. */
  branchName: string | null;
  runSetup: boolean;
}

export const emptyDraft: NewWorkspaceDraft = {
  tab: "smart",
  query: "",
  picked: null,
  name: "",
  baseBranch: null,
  branchName: null,
  runSetup: true,
};

interface NewWorkspaceState {
  drafts: Record<string, NewWorkspaceDraft>;
  update(projectId: string, patch: Partial<NewWorkspaceDraft>): void;
  /** After a Create: everything goes, or with "Create more" all but where it starts. */
  created(projectId: string, more: boolean): void;
}

export const useNewWorkspaceStore = create<NewWorkspaceState>()((set) => ({
  drafts: {},
  update: (projectId, patch) =>
    set((state) => ({
      drafts: {
        ...state.drafts,
        [projectId]: { ...(state.drafts[projectId] ?? emptyDraft), ...patch },
      },
    })),
  created: (projectId, more) =>
    set((state) => {
      const { [projectId]: draft, ...rest } = state.drafts;
      if (!more || !draft) return { drafts: rest };
      return {
        drafts: {
          ...rest,
          [projectId]: {
            ...emptyDraft,
            tab: draft.tab,
            baseBranch: draft.baseBranch,
            runSetup: draft.runSetup,
          },
        },
      };
    }),
}));

/** The Project's draft. */
export function useNewWorkspaceDraft(projectId: string): NewWorkspaceDraft {
  return useNewWorkspaceStore((state) => state.drafts[projectId] ?? emptyDraft);
}
