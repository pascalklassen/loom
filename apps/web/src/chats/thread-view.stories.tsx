import { expect, within } from "storybook/test";
import { openSteps } from "../../.storybook/open-steps.ts";
import preview from "../../.storybook/preview.tsx";
import { settled } from "../../.storybook/settled.ts";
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

/**
 * A thread that waits on an approval, with every kind of Transcript row. The
 * open approval's card waits above the composer, out of the scrolling
 * Transcript, where the call's own line says what it wants.
 */
export const WaitingOnApproval = meta.story({
  args: { sessionId: sampleSessions[0]!.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const approval = await canvas.findByRole("region", { name: "Approval" });
    const transcript = canvas.getByRole("log", { name: "Transcript" });
    await expect(transcript).not.toContainElement(approval);
    await expect(approval).toHaveTextContent("Make this edit?README.md+1−1");
    await expect(approval).toHaveTextContent("“For this Session” holds until Loom restarts.");
    await expect(
      within(transcript).getByRole("button", { name: /Wants to edit README\.md/ }),
    ).toBeVisible();
    await expect(transcript).not.toHaveTextContent("waits for your answer");
    // An answered one stays in the Transcript, as its record.
    await expect(transcript).toContainElement(canvas.getByRole("region", { name: "Question" }));
    const note = await canvas.findByRole("textbox", { name: "Note to the agent" });
    await userEvent.type(note, "Use the existing helper");
    await expect(note).toHaveValue("Use the existing helper");
    // The card shows the change it asks for; the file it names leads to Code.
    await expect(
      within(approval).getByRole("region", { name: "Changes in README.md" }),
    ).toBeVisible();
    await userEvent.click(within(transcript).getByRole("button", { name: /^Read README\.md/ }));
    await expect(within(transcript).getByRole("button", { name: "Open file" })).toBeVisible();
  },
});

/** The same, folded: the one line of the steps is the call that waits. */
export const StepsThatWait = meta.story({
  args: { sessionId: sampleSessions[0]!.id },
  play: async ({ canvas }) => {
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    await expect(
      await within(transcript).findByRole("button", { name: /Wants to edit README\.md/ }),
    ).toHaveAttribute("aria-expanded", "false");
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

/** No checkout to open files from: a tool call's file leads nowhere. */
export const WithoutACheckout = meta.story({
  args: { sessionId: sampleSessions[0]!.id, checkout: null },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const read = await canvas.findByRole("button", { name: /^Read README\.md/ });
    // Folded open sooner, it would be followed down with the rest.
    await settled();
    // A font that came late may have left it a pixel short of the end.
    const transcript = canvas.getByRole("log", { name: "Transcript" });
    transcript.scrollTop = transcript.scrollHeight;
    await userEvent.click(read);
    await expect(canvas.queryByRole("button", { name: "Open file" })).toBeNull();
  },
});
