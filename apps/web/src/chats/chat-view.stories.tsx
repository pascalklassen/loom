import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { loadHighlighter } from "../code/highlighter.ts";
import { sampleSessions } from "./chat-samples.ts";
import { ChatView } from "./chat-view.tsx";

const meta = preview.meta({
  component: ChatView,
  tags: ["ai-generated"],
  loaders: [async () => void (await loadHighlighter())],
  decorators: [
    (Story) => (
      <div className="flex h-[900px] w-[900px] flex-col overflow-hidden rounded-lg border">
        <Story />
      </div>
    ),
  ],
});

/** A Chat that waits on an approval, with every kind of Transcript row. */
export const WaitingOnApproval = meta.story({
  args: { sessionId: sampleSessions[0]!.id },
  play: async ({ canvas, userEvent }) => {
    const note = await canvas.findByRole("textbox", { name: "Note to the agent" });
    await userEvent.type(note, "Use the existing helper");
    await expect(note).toHaveValue("Use the existing helper");
  },
});

export const Idle = meta.story({ args: { sessionId: sampleSessions[1]!.id } });

/** A Chat cut off by a restart, offering Resume. */
export const Interrupted = meta.story({
  args: { sessionId: sampleSessions[2]!.id },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: /resume/i })).toBeEnabled();
  },
});
