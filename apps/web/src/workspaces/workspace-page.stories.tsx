import { expect } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { loadHighlighter } from "../code/highlighter.ts";
import { WorkspacePage } from "./workspace-page.tsx";
import { sampleWorkspace, seedSampleWorkspace, workingChat } from "./workspace-samples.ts";

const meta = preview.meta({
  component: WorkspacePage,
  parameters: { layout: "fullscreen" },
  loaders: [async () => void (await loadHighlighter())],
  decorators: [
    (Story) => (
      <main className="h-svh">
        <Story />
      </main>
    ),
  ],
  args: { projectId: "loom", workspaceId: sampleWorkspace.id },
  beforeEach: seeded(seedSampleWorkspace),
});

/**
 * A Workspace's current chat at work: its Transcript streams under the
 * Workspace's header, and the Workspace shows it working.
 */
export const Working = meta.story({
  play: async ({ canvas, userEvent }) => {
    await expect(
      await canvas.findByRole("heading", { name: sampleWorkspace.title, level: 1 }),
    ).toBeVisible();
    await expect(canvas.getByTestId("workspace-state")).toHaveTextContent("Working");
    await expect(canvas.queryByRole("status", { name: "Another chat is working" })).toBeNull();
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    await expect(transcript).toHaveTextContent("Counting the routes");
    await expect(canvas.getByRole("button", { name: "Stop" })).toBeEnabled();
    // Its actions are under the header; one that is withheld says why.
    const land = canvas.getByRole("button", { name: "Land" });
    await expect(land).toBeDisabled();
    await expect(land).toHaveAccessibleDescription("Landing waits until the agent's turn ends.");
    await expect(canvas.getByRole("button", { name: "Close" })).toBeEnabled();
    // The edit's file is named relative to the Worktree, and opens in Code.
    await userEvent.click(canvas.getByRole("button", { name: /^Edited composer\.tsx/ }));
    await expect(await canvas.findByRole("button", { name: "Open file" })).toHaveAttribute(
      "title",
      "Open apps/web/src/chats/composer.tsx in Code",
    );
  },
});

/** Before its first chat starts: the setup command's output, as it comes. */
export const SettingUp = meta.story({
  beforeEach: seeded((queryClient) =>
    seedSampleWorkspace(
      queryClient,
      { state: "setting-up", sessionId: null },
      "Installing dependencies…\n",
    ),
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("workspace-state")).toHaveTextContent("Running setup");
    await expect(canvas.getByLabelText("Setup output")).toHaveTextContent(/Installing/);
  },
});

/** Setup failed: run it again, start anyway, or close the Workspace. Its error shows once. */
export const SetupFailed = meta.story({
  beforeEach: seeded((queryClient) =>
    seedSampleWorkspace(
      queryClient,
      { state: "setup-failed", sessionId: null, lastError: "Setup failed with exit code 1." },
      "ERR_PNPM_FETCH_404 Not Found\n",
    ),
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Run setup again" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Start anyway" })).toBeEnabled();
    await expect(canvas.getByRole("alert")).toHaveTextContent("Setup failed with exit code 1.");
    await expect(canvas.getByLabelText("Setup output")).toHaveTextContent(/ERR_PNPM_FETCH_404/);
    await expect(canvas.getByRole("button", { name: "Land" })).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "Close" })).toBeEnabled();
  },
});

/** Made without a first message: no agent works in it yet, and the composer has the focus. */
export const NoAgentYet = meta.story({
  beforeEach: seeded((queryClient) => seedSampleWorkspace(queryClient, { sessionId: null })),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/No agent works here yet/)).toBeVisible();
    await expect(canvas.getByRole("textbox", { name: "Message" })).toHaveFocus();
  },
});

/** Closed: its chat can still be read. */
export const Closed = meta.story({
  beforeEach: seeded((queryClient) => seedSampleWorkspace(queryClient, { state: "closed" })),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("workspace-state")).toHaveTextContent("Closed");
    await expect(await canvas.findByRole("log", { name: "Transcript" })).toBeVisible();
    await expect(canvas.getByText(/^Closed\. Its Worktree/)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Land" })).toBeNull();
    await expect(canvas.queryByRole("heading", { name: workingChat.title, level: 1 })).toBeNull();
  },
});
