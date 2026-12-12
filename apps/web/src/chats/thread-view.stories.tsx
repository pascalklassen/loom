import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { loadHighlighter } from "../code/highlighter.ts";
import { sampleSessions } from "./chat-samples.ts";
import { ThreadView } from "./thread-view.tsx";

const meta = preview.meta({
  component: ThreadView,
  tags: ["ai-generated"],
  loaders: [async () => void (await loadHighlighter())],
  // The sample Transcript's files are named relative to the checkout.
  args: { checkout: "D:\\loom-reimagined" },
  decorators: [
    (Story) => (
      <div className="flex h-[800px] w-[420px] flex-col overflow-hidden rounded-lg border">
        <Story />
      </div>
    ),
  ],
});

/** A thread that waits on an approval, with every kind of Transcript row. */
export const WaitingOnApproval = meta.story({
  args: { sessionId: sampleSessions[0]!.id },
  play: async ({ canvas, userEvent }) => {
    const note = await canvas.findByRole("textbox", { name: "Note to the agent" });
    await userEvent.type(note, "Use the existing helper");
    await expect(note).toHaveValue("Use the existing helper");
    // The edited file links to its tab and to its diff.
    await expect(canvas.getAllByRole("button", { name: "README.md" })[0]).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Open the diff of README.md" })).toBeVisible();
  },
});

export const Idle = meta.story({ args: { sessionId: sampleSessions[1]!.id } });

/** A thread cut off by a restart, offering Resume. */
export const Interrupted = meta.story({
  args: { sessionId: sampleSessions[2]!.id },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: /resume/i })).toBeEnabled();
  },
});

/** A turn runs: the composer offers Stop, and a message sent now waits for the turn. */
export const Working = meta.story({
  args: { sessionId: sampleSessions[3]!.id },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Stop" })).toBeEnabled();
    await expect(canvas.getByRole("log", { name: "Transcript" })).toHaveTextContent(
      "Counting the routes",
    );
  },
});

/** No checkout to open files from: a tool call's file is plain text. */
export const WithoutACheckout = meta.story({
  args: { sessionId: sampleSessions[0]!.id, checkout: null },
  play: async ({ canvas }) => {
    await canvas.findByRole("textbox", { name: "Note to the agent" });
    await expect(canvas.queryByRole("button", { name: "README.md" })).toBeNull();
  },
});
