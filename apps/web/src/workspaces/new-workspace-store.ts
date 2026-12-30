// What the person has filled into New Workspace and not created yet, per
// Project, kept unless a Create succeeds (docs/adr/0002-new-workspace-from-a-source.md).
// The first message's words and chips live in the composer store, under
// `newWorkspaceComposerKey`, like every composer's. The Workspaces just
// created are watched until they are ready (new-workspace-ready.tsx).

import {
  nameFromSource,
  pageTitle,
  type GithubSource,
  type Page,
  type PermissionMode,
  type Reasoning,
  type Workspace,
} from "@loom/contract";
import { create } from "zustand";

/** What the Workspace is made from, besides a name. */
export type Picked =
  /** An issue or a PR; a PR's Workspace works on its head branch, null when unknown. */
  | { kind: "source"; source: GithubSource; headBranch: string | null }
  /** A Page, as it was when it was picked. */
  | { kind: "page"; page: Pick<Page, "id" | "title" | "icon"> }
  /** A branch the person has, checked out as it is. */
  | { kind: "branch"; name: string };

/** Whether what is picked is a PR: its Workspace works on the PR's branch, toward its base. */
export function isPullRequest(picked: Picked | null): boolean {
  return picked?.kind === "source" && picked.source.kind === "pr";
}

/** Whether what is picked brings a branch of its own (the person's, or a PR's), so none is made. */
export function bringsItsBranch(picked: Picked | null): boolean {
  return picked?.kind === "branch" || isPullRequest(picked);
}

/**
 * The branch a pick brings, which the Workspace works on: a branch picked, or a
 * PR's head branch; null for an issue, or a PR whose head isn't known.
 */
export function pickedBranch(picked: Picked | null): string | null {
  if (picked?.kind === "branch") return picked.name;
  return isPullRequest(picked) && picked?.kind === "source" ? picked.headBranch : null;
}

/** The name a pick gives the Workspace: the Source's title, or the branch's name. */
export function pickedName(picked: Picked): string {
  switch (picked.kind) {
    case "source":
      return nameFromSource(picked.source.title);
    case "page":
      return nameFromSource(pageTitle(picked.page));
    case "branch":
      return picked.name;
  }
}

/** What it says of a Page it was started from: which that is, Claude is told by Loom. */
const doThePage = "Do what this Page describes.";

/**
 * The first message a pick writes when there is none yet: an issue's or PR's
 * number, title and URL. A branch writes none. A Page isn't named: it would then be
 * mentioned, or on its way to GitHub.
 */
export function pickedMessage(picked: Picked): string | null {
  if (picked.kind === "page") return doThePage;
  if (picked.kind !== "source") return null;
  const { number, title, url } = picked.source;
  return `#${number} ${title}\n${url}`;
}

/** Where Create From looks: anything, Pages, GitHub's issues and PRs, branches, or a name typed. */
export type CreateFromTab = "anything" | "pages" | "github" | "branches" | "name";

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
  /** The first Session's model; null for the agent's own. */
  model: string | null;
  /** How much it reasons; null for what the agent's own settings say. */
  reasoning: Reasoning | null;
  permissionMode: PermissionMode;
}

export const emptyDraft: NewWorkspaceDraft = {
  tab: "anything",
  query: "",
  picked: null,
  name: "",
  baseBranch: null,
  branchName: null,
  runSetup: true,
  model: null,
  reasoning: null,
  permissionMode: "ask",
};

interface NewWorkspaceState {
  drafts: Record<string, NewWorkspaceDraft>;
  update(projectId: string, patch: Partial<NewWorkspaceDraft>): void;
  /**
   * Takes it for a Create. What is filled in from then on is the next one's, which
   * keeps where it starts and how its agent works.
   */
  take(projectId: string): TakenDraft;
  /** Puts back what a Create that failed took, except what was filled in since. */
  restore(projectId: string, taken: TakenDraft): void;
  /** After a Create the dialog closes: the next one starts from nothing, unless it was begun. */
  created(projectId: string, taken: TakenDraft): void;
  /** Workspaces created here and not ready yet, by id. */
  pending: readonly string[];
  watch(workspaceId: string): void;
  unwatch(workspaceId: string): void;
}

/** What a Create took, and what it left in its place. */
export interface TakenDraft {
  draft: NewWorkspaceDraft;
  left: NewWorkspaceDraft;
}

export const useNewWorkspaceStore = create<NewWorkspaceState>()((set, get) => ({
  drafts: {},
  update: (projectId, patch) =>
    set((state) => ({
      drafts: {
        ...state.drafts,
        [projectId]: { ...(state.drafts[projectId] ?? emptyDraft), ...patch },
      },
    })),
  take: (projectId) => {
    const draft = get().drafts[projectId] ?? emptyDraft;
    const { tab, baseBranch, runSetup, model, reasoning, permissionMode } = draft;
    const left = { ...emptyDraft, tab, baseBranch, runSetup, model, reasoning, permissionMode };
    set((state) => ({ drafts: { ...state.drafts, [projectId]: left } }));
    return { draft, left };
  },
  restore: (projectId, { draft, left }) =>
    set((state) => {
      const now = state.drafts[projectId] ?? left;
      const since = Object.entries(now).filter(
        ([field, value]) => value !== left[field as keyof NewWorkspaceDraft],
      );
      return {
        drafts: { ...state.drafts, [projectId]: { ...draft, ...Object.fromEntries(since) } },
      };
    }),
  created: (projectId, { left }) =>
    set((state) => {
      const { [projectId]: now, ...rest } = state.drafts;
      return now === left ? { drafts: rest } : {};
    }),
  pending: [],
  watch: (workspaceId) => set((state) => ({ pending: [...state.pending, workspaceId] })),
  unwatch: (workspaceId) =>
    set((state) => ({ pending: state.pending.filter((id) => id !== workspaceId) })),
}));

/** Where a Workspace being made has got to: ready, failed, or neither yet. */
export function readiness(workspace: Pick<Workspace, "state">): "ready" | "failed" | null {
  switch (workspace.state) {
    case "open":
      return "ready";
    case "setup-failed":
    case "failed":
      return "failed";
    default:
      return null;
  }
}

/** The Project's draft. */
export function useNewWorkspaceDraft(projectId: string): NewWorkspaceDraft {
  return useNewWorkspaceStore((state) => state.drafts[projectId] ?? emptyDraft);
}
