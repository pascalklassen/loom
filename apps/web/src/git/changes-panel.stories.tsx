import type { GitStatus, Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, fn } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import {
  ActiveTabContext,
  WorkbenchPlaceContext,
  type WorkbenchPlace,
} from "../workbench/place.ts";
import { TabOpenerContext } from "../workbench/tab-opener.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { ChangesPanel } from "./changes-panel.tsx";
import { cleanStatus, conflictedStatus, mixedStatus, seedGit } from "./git-samples.ts";

// The Changes panel (plan steps 8.9 and 8.11) in the left area's width: a
// Workspace's actions, its staged, unstaged and conflicted files, each with
// its line counts and its Stage or Unstage button, its recent commits, and the
// commit box.

/** What the panel asks the workbench to open. */
const openTab = fn();

const open: Workspace = {
  id: "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f",
  projectId: "loom",
  title: "Make the checkout faster",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\make-the-checkout-faster",
    branch: "loom/make-the-checkout-faster",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: null,
  setup: null,
  check: null,
  landing: null,
  lastError: null,
  createdAt: 1,
  updatedAt: 1,
};

const at = (workspace: Workspace): WorkbenchPlace => ({
  projectId: workspace.projectId,
  workspaceId: workspace.id,
  threadId: null,
});

interface Where {
  place: WorkbenchPlace;
  workspace?: Workspace;
  status?: GitStatus;
  activeTab?: string;
}

/** The panel at a place, its Workspace, its stream and git status in the cache. */
function where({ place, workspace, status, activeTab }: Where) {
  return {
    beforeEach: () =>
      workspace
        ? seedWorkspaceStream({ workspace, output: { setup: "", check: "" }, sessions: [] })
        : undefined,
    decorators: [
      (Story: () => ReactNode, context: { loaded: Record<string, unknown> }) => {
        const queryClient = context.loaded.queryClient as QueryClient;
        if (workspace) queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
        if (workspace && status) seedGit(queryClient, workspace.id, status);
        return (
          <WorkbenchPlaceContext value={place}>
            <ActiveTabContext value={activeTab}>
              <TabOpenerContext value={openTab}>
                <div className="h-[560px] w-[280px]">
                  <Story />
                </div>
              </TabOpenerContext>
            </ActiveTabContext>
          </WorkbenchPlaceContext>
        );
      },
    ],
  };
}

const meta = preview.meta({
  component: ChangesPanel,
  tags: ["ai-generated"],
  beforeEach: () => {
    openTab.mockClear();
  },
});

/** Nothing changed since the last commit. */
export const Clean = meta.story({
  ...where({ place: at(open), workspace: open, status: cleanStatus }),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(/No changes: the Worktree matches its last commit/),
    ).toBeVisible();
    await expect(canvas.getByText("loom/make-the-checkout-faster")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Stage all" })).toBeNull();
  },
});

/**
 * Staged and unstaged files apart, with their counts; a file changed again
 * after staging is in both. A row opens its diff in a preview tab.
 */
export const Mixed = meta.story({
  ...where({ place: at(open), workspace: open, status: mixedStatus }),
  play: async ({ canvas, userEvent }) => {
    const staged = canvas.getByRole("list", { name: /Staged/ });
    const unstaged = canvas.getByRole("list", { name: /Changes/ });
    await expect(staged.querySelectorAll("li")).toHaveLength(2);
    await expect(unstaged.querySelectorAll("li")).toHaveLength(4);
    await expect(
      canvas.getByRole("button", { name: /^count-lines\.ts src modified 4 added, 2 removed$/ }),
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: /^app\.ts src untracked 1 added, 0 removed$/ }),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Unstage all" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Stage all" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Stage README.md" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Unstage src/count-lines.ts" })).toBeEnabled();

    await userEvent.click(canvas.getByRole("button", { name: /^README\.md modified/ }));
    await expect(openTab).toHaveBeenCalledWith({ kind: "diff", path: "README.md", preview: true });
  },
});

/** A merge left a conflict: it is listed first, on its own, and staging marks it resolved. */
export const Conflicted = meta.story({
  ...where({ place: at(open), workspace: open, status: conflictedStatus }),
  play: async ({ canvas }) => {
    const conflicts = canvas.getByRole("list", { name: /Conflicts/ });
    await expect(conflicts.querySelectorAll("li")).toHaveLength(1);
    await expect(canvas.getByRole("button", { name: /^app\.ts src conflicted$/ })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Mark src/app.ts resolved" })).toBeEnabled();
  },
});

/** The diff open in the active tab marks its row. */
export const WithTheActiveDiff = meta.story({
  ...where({
    place: at(open),
    workspace: open,
    status: mixedStatus,
    activeTab: "diff:README.md",
  }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /^README\.md modified/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
  },
});

/** Setup failed: the changes show, but staging and committing wait for an open Workspace. */
export const StagingWithheld = meta.story({
  ...where({
    place: at({ ...open, state: "setup-failed" }),
    workspace: { ...open, state: "setup-failed" },
    status: mixedStatus,
  }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Stage all" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Stage all" })).toHaveAccessibleDescription(
      "Staging waits until the workspace is open.",
    );
    await expect(canvas.getByRole("button", { name: "Stage README.md" })).toBeDisabled();
    await expect(
      canvas.getByRole("button", { name: "Stage README.md" }),
    ).toHaveAccessibleDescription("Staging waits until the workspace is open.");
    await expect(
      canvas.getByRole("button", { name: "Commit staged (2)" }),
    ).toHaveAccessibleDescription("Committing waits until the workspace is open.");
  },
});

/** A Project's main checkout has no changes of its own here. */
export const AtAProject = meta.story({
  ...where({ place: { projectId: "loom", workspaceId: null, threadId: null } }),
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Choose a Workspace to see what it changed/)).toBeVisible();
  },
});

const staged: GitStatus = { ...mixedStatus, unstaged: [] };
const onlyUnstaged: GitStatus = { ...mixedStatus, staged: [] };

/** The commit box takes a message; Commit staged names how many files go in. */
export const Committing = meta.story({
  ...where({ place: at(open), workspace: open, status: staged }),
  play: async ({ canvas, userEvent }) => {
    const commit = canvas.getByRole("button", { name: "Commit staged (2)" });
    // No message yet: nothing to commit with.
    await expect(commit).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Draft message" })).toBeEnabled();
    await userEvent.type(
      canvas.getByRole("textbox", { name: "Commit message" }),
      "Count lines in streams",
    );
    await expect(commit).toBeEnabled();
  },
});

/** Nothing staged: Commit and Draft message wait, and the box says why. */
export const NothingStaged = meta.story({
  ...where({ place: at(open), workspace: open, status: onlyUnstaged }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Commit message" }), "Too soon");
    const commit = canvas.getByRole("button", { name: "Commit" });
    await expect(commit).toBeDisabled();
    await expect(commit).toHaveAccessibleDescription("Committing waits until something is staged.");
    await expect(canvas.getByRole("button", { name: "Draft message" })).toBeDisabled();
  },
});

/** Unresolved conflicts hold the commit back; a message can still be drafted. */
export const CommitWithConflicts = meta.story({
  ...where({ place: at(open), workspace: open, status: conflictedStatus }),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("button", { name: "Commit staged (1)" }),
    ).toHaveAccessibleDescription("Committing waits until the conflicts are resolved and staged.");
    await expect(canvas.getByRole("button", { name: "Draft message" })).toBeEnabled();
  },
});

/** The branch's commits, the person's and the agent's, with their age; then its base's. */
export const RecentCommits = meta.story({
  ...where({ place: at(open), workspace: open, status: cleanStatus }),
  play: async ({ canvas }) => {
    const own = canvas.getByRole("list", { name: "Recent commits" });
    await expect(own.querySelectorAll("li")).toHaveLength(2);
    await expect(own).toHaveTextContent(
      /Count lines in streams.*e19ac42 · Pascal · 25 minutes ago/,
    );
    await expect(own).toHaveTextContent(/Add the workbench shell.*Claude · 2 hours ago/);
    const base = canvas.getByRole("list", { name: "On main, before this branch" });
    await expect(base.querySelectorAll("li")).toHaveLength(2);
  },
});

/** Compare with main opens the branch's whole change in a tab. */
export const CompareWithBase = meta.story({
  ...where({ place: at(open), workspace: open, status: cleanStatus }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Compare with main" }));
    await expect(openTab).toHaveBeenCalledWith({ kind: "compare" });
  },
});

const working = sampleSessions[3] as Session;

/** The Workspace's actions sit on top; one that is withheld says why. */
export const WithheldActions = meta.story({
  ...where({
    place: at(open),
    workspace: { ...open, sessionId: working.id },
    status: staged,
  }),
  play: async ({ canvas }) => {
    const land = canvas.getByRole("button", { name: "Land" });
    await expect(land).toBeDisabled();
    await expect(land).toHaveAccessibleDescription("Landing waits until the agent's turn ends.");
    await expect(canvas.getByRole("button", { name: "Close" })).toBeEnabled();
    // Committing doesn't wait for the agent.
    await expect(canvas.getByRole("textbox", { name: "Commit message" })).toBeEnabled();
  },
});

/** A closed Workspace says how it ended; there's nothing to change or commit. */
export const Closed = meta.story({
  ...where({
    place: at(open),
    workspace: { ...open, state: "closed", worktree: { ...open.worktree!, branchKept: false } },
  }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent(
      /Its Worktree and branch are removed/,
    );
    await expect(canvas.queryByRole("textbox", { name: "Commit message" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Land" })).toBeNull();
  },
});
