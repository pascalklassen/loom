import type { Workspace } from "@loom/contract";
import { expect, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { seedQueryError } from "../../.storybook/story-data.ts";
import { recentCommitsKey } from "./git-query.ts";
import { sampleCommits } from "./git-samples.ts";
import { RecentCommits } from "./recent-commits.tsx";

// Recent commits in the Changes panel (plan step 8.11): the branch's own
// commits, newest first with their age, then the last few of the base branch
// before the branch forked.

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

const meta = preview.meta({
  component: RecentCommits,
  tags: ["ai-generated"],
  args: { workspace: open },
  decorators: [
    (Story) => (
      <div className="w-[280px] bg-sidebar text-sidebar-foreground">
        <Story />
      </div>
    ),
  ],
});

/** The branch's two commits, then main's before it forked. */
export const OnTheBranch = meta.story({
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(recentCommitsKey(open.id), sampleCommits),
  ),
  play: async ({ canvas }) => {
    const own = canvas.getByRole("list", { name: "Recent commits" });
    await expect(within(own).getAllByRole("listitem")).toHaveLength(2);
    await expect(within(own).getByText("Count lines in streams")).toBeVisible();
    const base = canvas.getByRole("list", { name: "On main, before this branch" });
    await expect(within(base).getAllByRole("listitem")).toHaveLength(2);
  },
});

/** A branch with nothing committed yet says so, and still shows where it started. */
export const NothingCommitted = meta.story({
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(
      recentCommitsKey(open.id),
      sampleCommits.filter((commit) => !commit.onBranch),
    ),
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Nothing committed on this branch yet.")).toBeVisible();
    await expect(canvas.getByRole("list", { name: "On main, before this branch" })).toBeVisible();
  },
});

/** Commits the server couldn't read: the list says so. */
export const ReadError = meta.story({
  name: "Error",
  beforeEach: seeded((queryClient) =>
    seedQueryError(queryClient, recentCommitsKey(open.id), "The workspace is closing."),
  ),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText("The commits couldn't be read. The workspace is closing."),
    ).toBeVisible();
  },
});
