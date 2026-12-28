import type { Workspace } from "@loom/contract";
import { expect, waitFor } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { seedQueryError } from "../../.storybook/story-data.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { monacoReady } from "../code/monaco.ts";
import { layoutQueryKey } from "../workbench/layout-query.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { useDiffView } from "./diff-view-store.ts";
import { compareDiffKey, compareKey } from "./git-query.ts";
import { cleanStatus, seedGit } from "./git-samples.ts";

// The Compare with base tab in the whole workbench: a Workspace's whole change
// against where its branch forked from main, its files listed, the chosen one's
// diff beside them.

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
  beforeEach: () => {
    useDiffView.setState({ sides: {}, sideBySide: true });
    return seedWorkspaceStream({ workspace: open, output: { setup: "", check: "" }, sessions: [] });
  },
});

const slow = { timeout: 5000 };

/** The Workspace, its files, its git and its comparison in the cache, with no stored layout. */
const withWorkspace = seeded((queryClient) => {
  queryClient.setQueryData(workspacesQuery.queryKey, [open]);
  queryClient.setQueryData(layoutQueryKey({ workspaceId: open.id }), null);
  seedCheckoutFiles(queryClient, { workspaceId: open.id });
  seedGit(queryClient, open.id, cleanStatus);
});

/** The branch's change: every file it changed, the first one's diff open. */
/**
 * Monaco set up before the story starts: its first setup in a test browser
 * (workers, Shiki, fonts) took past the 5 s a play waits on a busy CI runner,
 * while the diff showed only its suspense placeholder.
 */
const monacoFirst = [async () => void (await monacoReady())];

export const AgainstTheBase = meta.story({
  ...appAt(`/projects/loom/workspaces/${open.id}/code?tab=compare`),
  loaders: monacoFirst,
  beforeEach: withWorkspace,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await expect(
      await canvas.findByRole("tab", { name: "Compare with base", selected: true }, slow),
    ).toBeVisible();
    const files = await canvas.findByRole("list", { name: "Files changed against main" }, slow);
    await expect(files.querySelectorAll("li")).toHaveLength(3);
    await expect(canvas.getByRole("button", { name: /^README\.md modified/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await userEvent.click(canvas.getByRole("button", { name: /^src\/count-lines\.ts modified/ }));
    await expect(
      canvas.getByRole("button", { name: /^src\/count-lines\.ts modified/ }),
    ).toHaveAttribute("aria-current", "true");
    await waitFor(() => {
      const surface = canvasElement.querySelector('[data-code-surface="review-diff"]');
      expect(surface).toHaveAttribute("aria-busy", "false");
    }, slow);
    // Each side is named by the file's own path, not the models' scoped one.
    await waitFor(() => {
      const names = [...canvasElement.querySelectorAll(".native-edit-context")].map((side) =>
        side.getAttribute("aria-label"),
      );
      expect(names).toEqual(["Original src/count-lines.ts", "Changed src/count-lines.ts"]);
    }, slow);
  },
});

/** A branch that matches where it started has nothing to compare. */
export const NothingChanged = meta.story({
  ...appAt(`/projects/loom/workspaces/${open.id}/code?tab=compare`),
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [open]);
    queryClient.setQueryData(layoutQueryKey({ workspaceId: open.id }), null);
    seedCheckoutFiles(queryClient, { workspaceId: open.id });
    seedGit(queryClient, open.id, cleanStatus);
    queryClient.setQueryData(compareKey(open.id), { base: "f707c23", files: [] });
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(/Nothing changed: the Workspace matches main/, {}, slow),
    ).toBeVisible();
  },
});

/** A Workspace whose Worktree is still being made has nothing to compare yet. */
export const NotOpen = meta.story({
  ...appAt(`/projects/loom/workspaces/${open.id}/code?tab=compare`),
  beforeEach: async (context) => {
    const creating: Workspace = { ...open, state: "creating" };
    seeded((queryClient) => {
      queryClient.setQueryData(workspacesQuery.queryKey, [creating]);
      queryClient.setQueryData(layoutQueryKey({ workspaceId: open.id }), null);
    })(context);
    return seedWorkspaceStream({
      workspace: creating,
      output: { setup: "", check: "" },
      sessions: [],
    });
  },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(
        "The comparison shows while the Workspace's Worktree is there.",
        {},
        slow,
      ),
    ).toBeVisible();
  },
});

/** A comparison the server couldn't make says what failed. */
export const CompareError = meta.story({
  name: "Error",
  ...appAt(`/projects/loom/workspaces/${open.id}/code?tab=compare`),
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [open]);
    queryClient.setQueryData(layoutQueryKey({ workspaceId: open.id }), null);
    seedCheckoutFiles(queryClient, { workspaceId: open.id });
    seedGit(queryClient, open.id, cleanStatus);
    queryClient.removeQueries({ queryKey: compareKey(open.id), exact: true });
    seedQueryError(queryClient, compareKey(open.id), "main isn't a branch of this Project.");
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(
        "The comparison couldn't be made. main isn't a branch of this Project.",
        {},
        slow,
      ),
    ).toBeVisible();
  },
});

/** A renamed file names where it came from, in its row and above its diff. */
export const Renamed = meta.story({
  ...appAt(`/projects/loom/workspaces/${open.id}/code?tab=compare`),
  loaders: monacoFirst,
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [open]);
    queryClient.setQueryData(layoutQueryKey({ workspaceId: open.id }), null);
    seedCheckoutFiles(queryClient, { workspaceId: open.id });
    seedGit(queryClient, open.id, cleanStatus);
    queryClient.setQueryData(compareKey(open.id), {
      base: "f707c23",
      files: [
        {
          path: "src/lines.ts",
          oldPath: "src/count-lines.ts",
          status: "renamed",
          additions: 1,
          deletions: 1,
          binary: false,
        },
      ],
    });
    queryClient.setQueryData(compareDiffKey(open.id, "src/lines.ts"), {
      path: "src/lines.ts",
      original: "export const limit = 10_000;\n",
      modified: "export const limit = 20_000;\n",
      unshown: null,
    });
  }),
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await canvas.findByRole(
        "button",
        { name: /^src\/lines\.ts renamed from src\/count-lines\.ts/ },
        slow,
      ),
    ).toHaveAttribute("aria-current", "true");
    await expect(canvas.getByText("src/count-lines.ts → src/lines.ts")).toBeVisible();
    await waitFor(() => {
      const surface = canvasElement.querySelector('[data-code-surface="review-diff"]');
      expect(surface).toHaveAttribute("aria-busy", "false");
    }, slow);
  },
});
