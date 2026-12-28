import type { GitStatus, Workspace } from "@loom/contract";
import { expect, waitFor, within } from "storybook/test";
import type { QueryClient } from "@tanstack/react-query";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { seedQueryError } from "../../.storybook/story-data.ts";
import { monacoReady } from "../code/monaco.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { layoutQueryKey } from "../workbench/layout-query.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { useDiffView } from "./diff-view-store.ts";
import { gitDiffKey } from "./git-query.ts";
import { conflictedStatus, mixedStatus, seedGit } from "./git-samples.ts";

// Diff tabs in the whole workbench, at an address (`appAt`): one file's
// unstaged or staged change in Monaco's DiffEditor, side by side or in one
// column, with Stage hunk or Unstage hunk on each hunk, opened from the Changes
// panel, with Next file. No story presses a staging button: that call needs the
// server, and no story has one.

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
  source: null,
  lastError: null,
  createdAt: 1,
  updatedAt: 1,
};

const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  // Monaco's first setup in a test browser can outlast a play's 5 s wait.
  loaders: [async () => void (await monacoReady())],
  beforeEach: () => {
    // Which side each tab shows, and side by side, are local UI state: every story starts afresh.
    useDiffView.setState({ sides: {}, sideBySide: true });
    return seedWorkspaceStream({ workspace: open, output: { setup: "", check: "" }, sessions: [] });
  },
});

/**
 * The Workspace, its files and its git status in the cache, with no
 * stored layout; `more` seeds what a story adds.
 */
function withGit(
  status: GitStatus,
  workspace: Workspace = open,
  more?: (queryClient: QueryClient) => void,
) {
  return seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
    queryClient.setQueryData(layoutQueryKey({ workspaceId: open.id }), null);
    seedCheckoutFiles(queryClient, { workspaceId: open.id });
    seedGit(queryClient, open.id, status);
    more?.(queryClient);
  });
}

/** `mixedStatus` with one more unstaged file. */
const withUnstaged = (path: string): GitStatus => ({
  ...mixedStatus,
  unstaged: [
    ...mixedStatus.unstaged,
    { path, status: "modified", additions: 0, deletions: 0, binary: true },
  ],
});

const at = (path: string) => appAt(`/projects/loom/workspaces/${open.id}/code?tab=diff:${path}`);

const slow = { timeout: 5000 };

/** The diff editor once Monaco has drawn it. */
async function diffEditor(canvasElement: HTMLElement): Promise<HTMLElement> {
  return waitFor(() => {
    const surface = canvasElement.querySelector<HTMLElement>('[data-code-surface="review-diff"]');
    expect(surface).toHaveAttribute("aria-busy", "false");
    return surface!;
  }, slow);
}

/** Whether the diff shows the two versions side by side rather than in one column. */
function isSideBySide(surface: HTMLElement): boolean {
  return surface.querySelector(".monaco-diff-editor.side-by-side") !== null;
}

/** A file changed again after it was staged: its unstaged change shows first, side by side. */
export const SideBySide = meta.story({
  ...at("src/count-lines.ts"),
  beforeEach: withGit(mixedStatus),
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await canvas.findByRole("tab", { name: "count-lines.ts · Diff", selected: true }, slow),
    ).toBeVisible();
    const surface = await diffEditor(canvasElement);
    await waitFor(() => expect(isSideBySide(surface)).toBe(true), slow);
    const which = canvas.getByRole("group", { name: "Which change" });
    await expect(within(which).getByRole("button", { name: "Unstaged" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(canvas.getByRole("button", { name: "Stage" })).toBeEnabled();
    // Each hunk of the change can be staged alone.
    const hunks = await canvas.findAllByRole("button", { name: /^Stage hunk, / }, slow);
    for (const hunk of hunks) await expect(hunk).toBeEnabled();
  },
});

/** The toggle puts the change in one column, and back. */
export const Unified = meta.story({
  ...at("src/count-lines.ts"),
  beforeEach: withGit(mixedStatus),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const surface = await diffEditor(canvasElement);
    const toggle = canvas.getByRole("button", { name: "Side by side" });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await waitFor(() => expect(isSideBySide(surface)).toBe(false), slow);
  },
});

/** The staged change of the same file: what the next commit takes, with Unstage. */
export const StagedChange = meta.story({
  ...at("src/count-lines.ts"),
  beforeEach: withGit(mixedStatus),
  play: async ({ canvas, canvasElement, userEvent }) => {
    await diffEditor(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Staged" }));
    await expect(canvas.getByRole("button", { name: "Staged" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(canvas.getByRole("button", { name: "Unstage" })).toBeEnabled();
    await diffEditor(canvasElement);
    await expect(
      (await canvas.findAllByRole("button", { name: /^Unstage hunk, / }, slow)).length,
    ).toBeGreaterThan(0);
    await expect(canvas.getByRole("button", { name: /2 files staged/ })).toBeVisible();
  },
});

/** A side without a change says so, and offers nothing to stage. */
export const NothingStaged = meta.story({
  ...at("README.md"),
  beforeEach: withGit(mixedStatus),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Staged" }, slow));
    await expect(await canvas.findByText("No staged changes in README.md.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Unstage" })).toBeDisabled();
  },
});

/** Next file goes on to the next unstaged file, in the preview tab. */
export const NextFile = meta.story({
  ...at("README.md"),
  beforeEach: withGit(mixedStatus),
  play: async ({ canvas, canvasElement, userEvent }) => {
    await diffEditor(canvasElement);
    // How many there are, which leads to Changes.
    await userEvent.click(canvas.getByRole("button", { name: /4 files unstaged/ }));
    await expect(await canvas.findByRole("button", { name: /^Changes/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(canvas.getByRole("button", { name: "Next file" }));
    await expect(
      await canvas.findByRole("tab", { name: "old.txt · Diff", selected: true }, slow),
    ).toBeVisible();
    await diffEditor(canvasElement);
  },
});

/** A conflicted file's diff offers to mark it resolved. */
export const AConflict = meta.story({
  ...at("src/app.ts"),
  beforeEach: withGit(conflictedStatus),
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("button", { name: "Mark resolved" }, slow)).toBeEnabled();
    // A conflict is staged whole: its hunks have no buttons.
    await diffEditor(canvasElement);
    await expect(canvas.queryByRole("button", { name: /hunk/ })).toBeNull();
  },
});

/**
 * From Changes: a row opens its file's diff in an italic preview
 * tab, on the side of its list.
 */
export const FromChanges = meta.story({
  ...appAt(`/projects/loom/workspaces/${open.id}/code`),
  beforeEach: withGit(mixedStatus),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const side = await canvas.findByRole("region", { name: "Right sidebar" }, slow);
    await userEvent.click(await within(side).findByRole("button", { name: /^Changes/ }, slow));
    const staged = await canvas.findByRole("list", { name: /Staged/ }, slow);
    await userEvent.click(within(staged).getByRole("button", { name: /^count-lines\.ts/ }));
    const tab = await canvas.findByRole("tab", { name: "count-lines.ts · Diff" }, slow);
    await expect(getComputedStyle(within(tab).getByText("count-lines.ts · Diff")).fontStyle).toBe(
      "italic",
    );
    await expect(canvas.getByRole("button", { name: "Staged" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await diffEditor(canvasElement);
  },
});

/** Setup failed: the change shows, but staging waits for an open Workspace, and says so. */
export const StagingWithheld = meta.story({
  ...at("src/count-lines.ts"),
  beforeEach: async (context) => {
    const workspace: Workspace = { ...open, state: "setup-failed" };
    withGit(mixedStatus, workspace)(context);
    return seedWorkspaceStream({ workspace, output: { setup: "", check: "" }, sessions: [] });
  },
  play: async ({ canvas, canvasElement }) => {
    const why = "Staging waits until the Workspace is open.";
    const stage = await canvas.findByRole("button", { name: "Stage" }, slow);
    await expect(stage).toBeDisabled();
    await expect(stage).toHaveAccessibleDescription(why);
    await diffEditor(canvasElement);
    const hunks = await canvas.findAllByRole("button", { name: /^Stage hunk, / }, slow);
    for (const hunk of hunks) {
      await expect(hunk).toBeDisabled();
      await expect(hunk).toHaveAccessibleDescription(why);
    }
  },
});

/** A binary file's change isn't drawn; the tab says so. */
export const ABinaryFile = meta.story({
  ...at("assets/logo.png"),
  beforeEach: withGit(withUnstaged("assets/logo.png"), open, (queryClient) =>
    queryClient.setQueryData(gitDiffKey(open.id, "assets/logo.png", "unstaged"), {
      path: "assets/logo.png",
      original: "",
      modified: "",
      unshown: "binary",
      hash: "sample:binary",
    }),
  ),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("assets/logo.png is a binary file, whose change isn't shown here."),
    ).toBeVisible();
  },
});

/** A file too large to diff says so instead. */
export const TooLarge = meta.story({
  ...at("data/export.csv"),
  beforeEach: withGit(withUnstaged("data/export.csv"), open, (queryClient) =>
    queryClient.setQueryData(gitDiffKey(open.id, "data/export.csv", "unstaged"), {
      path: "data/export.csv",
      original: "",
      modified: "",
      unshown: "too-large",
      hash: "sample:too-large",
    }),
  ),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("data/export.csv is too large to compare here."),
    ).toBeVisible();
  },
});

/** A diff the server couldn't read says what failed. */
export const ReadError = meta.story({
  name: "Error",
  ...at("src/gone.ts"),
  beforeEach: withGit(withUnstaged("src/gone.ts"), open, (queryClient) =>
    seedQueryError(
      queryClient,
      gitDiffKey(open.id, "src/gone.ts", "unstaged"),
      "The Workspace is closing.",
    ),
  ),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(
        /The diff of src\/gone\.ts couldn't be read\. The Workspace is closing\./,
      ),
    ).toBeVisible();
  },
});
