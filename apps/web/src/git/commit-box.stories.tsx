import type { GitStatus, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { commitMessageKey, useComposerStore } from "../chats/composer-store.ts";
import { CommitBox, DraftButton, DraftingWords } from "./commit-box.tsx";
import { orpc } from "../rpc/client.ts";
import { conflictedStatus, mixedStatus } from "./git-samples.ts";

// The commit box at the foot of the Changes panel: a message, Draft message,
// and Commit staged.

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

const staged: GitStatus = { ...mixedStatus, unstaged: [] };
const onlyUnstaged: GitStatus = { ...mixedStatus, staged: [] };

const meta = preview.meta({
  component: CommitBox,
  tags: ["ai-generated"],
  args: { workspace: open, status: staged },
  decorators: [
    (Story) => (
      <div className="w-[280px] bg-sidebar text-sidebar-foreground">
        <Story />
      </div>
    ),
  ],
  // The message is kept in the composer store: every story starts without one.
  beforeEach: () => {
    useComposerStore.setState({ words: {} });
    return () => useComposerStore.setState({ words: {} });
  },
});

/** Files staged, no message yet: Commit waits for one; Draft message can write it. */
export const Empty = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Commit staged (2)" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Draft message" })).toBeEnabled();
  },
});

/** A message typed: Commit staged is ready. */
export const WithAMessage = meta.story({
  beforeEach: () => {
    useComposerStore.setState({
      words: { [commitMessageKey(open.id)]: "Count lines in streams" },
    });
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Commit message" })).toHaveValue(
      "Count lines in streams",
    );
    await expect(canvas.getByRole("button", { name: "Commit staged (2)" })).toBeEnabled();
  },
});

/** Nothing staged: Commit and Draft message wait, and the box says why. */
export const NothingStaged = meta.story({
  args: { status: onlyUnstaged },
  play: async ({ canvas }) => {
    const commit = canvas.getByRole("button", { name: "Commit" });
    await expect(commit).toBeDisabled();
    await expect(commit).toHaveAccessibleDescription("Committing waits until something is staged.");
    await expect(canvas.getByRole("button", { name: "Draft message" })).toBeDisabled();
  },
});

/** Unresolved conflicts hold the commit back; a message can still be drafted. */
export const WithConflicts = meta.story({
  args: { status: conflictedStatus },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("button", { name: "Commit staged (1)" }),
    ).toHaveAccessibleDescription("Committing waits until the conflicts are resolved and staged.");
    await expect(canvas.getByRole("button", { name: "Draft message" })).toBeEnabled();
  },
});

/** A Workspace that isn't open takes no message at all. */
export const Withheld = meta.story({
  args: { workspace: { ...open, state: "setup-failed" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Commit message" })).toBeDisabled();
    await expect(
      canvas.getByRole("button", { name: "Commit staged (2)" }),
    ).toHaveAccessibleDescription("Committing waits until the Workspace is open.");
  },
});

/**
 * Drafting a message: the button disables at once, a spinner comes in after
 * about 200 ms, and words saying what is happening after about 3 s.
 */
export const Drafting = meta.story({
  render: () => (
    <div className="flex flex-col gap-2 p-3">
      <DraftingWords drafting />
      <DraftButton drafting disabled onDraft={() => {}} />
    </div>
  ),
  play: async ({ canvas, canvasElement }) => {
    const button = canvas.getByRole("button", { name: "Draft message" });
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await waitFor(() => expect(canvasElement.querySelector(".animate-spin")).not.toBeNull());
    await expect(
      await canvas.findByText("Drafting a message from the staged change…", {}, { timeout: 5000 }),
    ).toBeVisible();
  },
});

type Loaded = Record<string, unknown>;
/** A call hangs until the story answers it. */
function hanging<T>(loaded: Loaded, mutationKey: readonly unknown[]) {
  const answer = Promise.withResolvers<T>();
  (loaded.queryClient as QueryClient).setMutationDefaults(mutationKey, {
    mutationFn: () => answer.promise,
  });
  return answer;
}

/** What is typed while a commit is made is the next one's message. */
export const TypedWhileCommitting = meta.story({
  play: async ({ canvas, loaded, userEvent }) => {
    const answer = hanging(loaded, orpc.git.commit.mutationKey());
    const message = canvas.getByRole("textbox", { name: "Commit message" });
    await userEvent.type(message, "Count lines{Control>}{Enter}{/Control}");
    await userEvent.type(message, "Count words");
    answer.resolve({ status: staged });
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Commit staged (2)" })).toBeEnabled(),
    );
    await expect(message).toHaveValue("Count words");
  },
});

/** A commit that fails gives its message back, before what was typed since. */
export const CommitFails = meta.story({
  play: async ({ canvas, loaded, userEvent }) => {
    const answer = hanging(loaded, orpc.git.commit.mutationKey());
    const message = canvas.getByRole("textbox", { name: "Commit message" });
    await userEvent.type(message, "Count lines{Control>}{Enter}{/Control}");
    await userEvent.type(message, "In streams");
    answer.reject(new Error("A hook refused it"));
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "Couldn't commit: A hook refused it.",
    );
    await expect(message).toHaveValue("Count lines\n\nIn streams");
  },
});

/** A message drafted takes the place of what was there, and comes before what was typed since. */
export const TypedWhileDrafting = meta.story({
  play: async ({ canvas, loaded, userEvent }) => {
    const message = canvas.getByRole("textbox", { name: "Commit message" });
    const draft = canvas.getByRole("button", { name: "Draft message" });
    const first = hanging<{ message: string }>(loaded, orpc.git.draftMessage.mutationKey());
    await userEvent.type(message, "wip");
    await userEvent.click(draft);
    first.resolve({ message: "Count lines in streams" });
    await waitFor(() => expect(message).toHaveValue("Count lines in streams"));
    const second = hanging<{ message: string }>(loaded, orpc.git.draftMessage.mutationKey());
    await userEvent.clear(message);
    await userEvent.click(draft);
    await userEvent.type(message, "Closes #12");
    second.resolve({ message: "Count words" });
    await waitFor(() => expect(message).toHaveValue("Count words\n\nCloses #12"));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Commit staged (2)" }).getAnimations()).toEqual([]),
    );
  },
});
