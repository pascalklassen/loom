import { expect, waitFor, within } from "storybook/test";
import type { Canvas } from "../../.storybook/page-story.ts";
import { openSteps } from "../../.storybook/open-steps.ts";
import preview from "../../.storybook/preview.tsx";
import { loadHighlighter } from "../code/highlighter.ts";
import { chatsInStates, tell } from "./chat-samples.ts";
import { ThreadView } from "./thread-view.tsx";

// A turn with many steps, in a chat: tool calls and thinking, between two messages one line.

const { manySteps, manyStepsSoFar, commandsAllowed, approvalsOver } = chatsInStates;
const german = { language: "de-DE" };
const phone = { viewport: { value: "phone" } };

const meta = preview.meta({
  component: ThreadView,
  parameters: { layout: "fullscreen" },
  loaders: [async () => void (await loadHighlighter())],
  args: { sessionId: manySteps.session.id, checkout: "D:\\loom-reimagined" },
  decorators: [
    (Story) => (
      <main className="h-svh">
        <Story />
      </main>
    ),
  ],
});

const transcriptOf = async (canvas: Canvas) =>
  within(await canvas.findByRole("log", { name: "Transcript" }));

const before = "Searched 2 times, read 3 files and ran 1 command";
const after = "Ran 3 commands and read 1 file 1 failed";

/** The turn is over: each stretch says what it came to, and what Claude said stands between them. */
export const Folded = meta.story({
  play: async ({ canvas }) => {
    const transcript = await transcriptOf(canvas);
    await expect(await transcript.findByRole("button", { name: before })).toBeVisible();
    await expect(transcript.getByRole("button", { name: after })).toBeVisible();
    await expect(transcript.getByText(/so one change covers them all/)).toBeVisible();
    await expect(transcript.queryByRole("button", { name: /^(Read fetch|Thought)/ })).toBeNull();
  },
});

/** Open, every step is a line of its own. All of them are as wide, and their arrows stand in one column. */
export const FoldedOpen = meta.story({
  play: async ({ canvas, userEvent, step }) => {
    const transcript = await transcriptOf(canvas);
    const stretch = await transcript.findByRole("button", { name: before });
    await userEvent.click(stretch);
    await expect(stretch).toHaveAttribute("aria-expanded", "true");
    const steps = transcript.getAllByRole("button", {
      name: /^(Thought|Searched for|Read \w+\.|Ran git)/,
    });
    await expect(steps).toHaveLength(8);
    await step("All as wide", async () => {
      const rights = [stretch, ...steps].map((line) => line.getBoundingClientRect().right);
      await expect(new Set(rights.map(Math.round)).size).toBe(1);
      const lefts = steps.map((line) => line.getBoundingClientRect().left);
      await expect(new Set(lefts.map(Math.round)).size).toBe(1);
    });
    await step("A thought opens to all of it", async () => {
      await userEvent.click(steps[0]!);
      await expect(
        transcript.getByText(/one place they all go through\.$/, { selector: "p" }),
      ).toBeVisible();
    });
    await step("Closed again, the line keeps the focus", async () => {
      await userEvent.click(stretch);
      await expect(transcript.queryByRole("button", { name: /^Thought/ })).toBeNull();
      await expect(stretch).toHaveFocus();
      await userEvent.click(stretch);
    });
  },
});

/** Claude is at it: the line is the step it is at, with how many there were. */
export const Working = meta.story({
  args: { sessionId: manyStepsSoFar.session.id },
  play: async ({ canvas }) => {
    const transcript = await transcriptOf(canvas);
    await expect(
      await transcript.findByRole("button", { name: "Running pnpm exec vitest run rpc 8 steps" }),
    ).toBeVisible();
    await expect(transcript.queryByText("Claude is working")).toBeNull();
  },
});

/** Step after step, the same line says it; then Claude writes, and it says what they came to. */
export const TheStepsGoOn = meta.story({
  args: { sessionId: manyStepsSoFar.session.id },
  play: async ({ canvas, step }) => {
    const { session } = manyStepsSoFar;
    const transcript = await transcriptOf(canvas);
    const line = await transcript.findByRole("button", { name: /^Running pnpm exec vitest/ });
    line.focus();
    await step("Between two steps", async () => {
      tell(session, {
        type: "tool-result",
        toolCallId: "b-b5",
        isError: false,
        output: "1 passed",
      });
      await waitFor(() =>
        expect(line).toHaveAccessibleName("Claude is working Ran pnpm exec vitest run rpc 8 steps"),
      );
    });
    await step("It thinks", async () => {
      tell(session, { type: "text-delta", blockId: "b-t9", kind: "thinking", text: "All of them" });
      await waitFor(() =>
        expect(line).toHaveAccessibleName("Claude is working Thinking All of them 9 steps"),
      );
    });
    await step("It writes", async () => {
      tell(session, { type: "text-delta", blockId: "b9", kind: "text", text: "Every request is" });
      await waitFor(() =>
        expect(line).toHaveAccessibleName(
          "Edited 2 files, ran 4 commands and read 1 file 1 failed",
        ),
      );
      await expect(line).toHaveFocus();
    });
  },
});

/** Someone reads what the first step printed while the second one starts: it stays open. */
export const OpenAsTheNextStepStarts = meta.story({
  args: { sessionId: chatsInStates.firstStep.session.id },
  play: async ({ canvas, userEvent }) => {
    const transcript = await transcriptOf(canvas);
    await userEvent.click(await transcript.findByRole("button", { name: /Ran pnpm install/ }));
    const output = transcript.getByRole("region", { name: "Output" });
    await expect(output).toBeVisible();
    tell(chatsInStates.firstStep.session, {
      type: "tool-call",
      toolCallId: "o-b2",
      name: "Bash",
      input: { command: "pnpm test" },
    });
    await expect(
      await transcript.findByRole("button", { name: "Running pnpm test" }),
    ).toBeVisible();
    await expect(transcript.getByRole("region", { name: "Output" })).toHaveTextContent(
      "Done in 2s",
    );
    // What is done so far; that the second runs, its own line says.
    await expect(transcript.getByRole("button", { name: "Ran 1 command" })).toBeVisible();
  },
});

/** What the person allowed is among the steps too, with the answer they gave. */
export const CommandsAllowed = meta.story({
  args: { sessionId: commandsAllowed.session.id },
  play: async ({ canvas, userEvent }) => {
    const transcript = await transcriptOf(canvas);
    const line = await transcript.findByRole("button", { name: "Ran 2 commands" });
    await expect(transcript.queryByRole("region", { name: /^Approval/ })).toBeNull();
    await userEvent.click(line);
    await expect(transcript.getAllByRole("region", { name: /^Approval for Bash: / })).toHaveLength(
      2,
    );
  },
});

/** Each kind of answer, a line: allowed, denied with a reason, no longer waiting, and an edit that has gone into the summary. */
export const ApprovalsThatAreOver = meta.story({
  args: { sessionId: approvalsOver.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const transcript = await transcriptOf(canvas);
    const over = transcript.getAllByRole("region", { name: /^Approval for / });
    await expect(over.map((line) => line.textContent)).toEqual([
      "Edit: README.mdAllow. Answered in a browser.",
      "Allow for this Session. Answered on the desktop.",
      "Deny: “Leave the lockfile alone, the next release needs it as it is.”. Answered on the desktop.",
      "No longer waiting: the turn ended.",
    ]);
    // One line each, as low as a step's.
    await expect(over[1]!.clientHeight).toBeLessThanOrEqual(28);
  },
});

export const ApprovalsThatAreOverOnAPhone = meta.story({
  args: { sessionId: approvalsOver.session.id },
  globals: phone,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await openSteps(canvas, userEvent);
    const over = canvas.getAllByRole("region", { name: /^Approval for / });
    await expect(over).toHaveLength(4);
    for (const line of over) await expect(line.scrollWidth).toBe(line.clientWidth);
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});

export const InGerman = meta.story({
  globals: german,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("button", {
        name: "2-mal gesucht, 3 Dateien gelesen und 1 Befehl ausgeführt",
      }),
    ).toBeVisible();
  },
});

/** On a phone a line is cut before the count of what failed. */
export const OnAPhone = meta.story({
  globals: { ...german, ...phone },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /1 fehlgeschlagen$/ }));
    await expect(canvas.getByText("1 fehlgeschlagen")).toBeVisible();
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});
