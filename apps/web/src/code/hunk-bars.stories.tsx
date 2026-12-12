import { expect, fn } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { monacoReady } from "./monaco.ts";
import { ReviewDiff } from "./review-diff.tsx";

// The hunk bars (plan step 8.10): a band above each hunk of a diff, with
// the hunk's header and one button. They live inside ReviewDiff's editor, so
// each story draws one through it.

const original = ["one", "two", "three", "four", "five", "six", ""].join("\n");

const meta = preview.meta({
  component: ReviewDiff,
  tags: ["ai-generated"],
  loaders: [async () => void (await monacoReady())],
  decorators: [
    (Story) => (
      <div className="h-56 w-[900px] overflow-hidden rounded-lg border">
        <Story />
      </div>
    ),
  ],
  args: { path: "notes.txt", original },
});

const slow = { timeout: 5000 };

/** Lines only removed: the button names where they were, and hands the hunk over. */
export const LinesRemoved = meta.story({
  args: {
    modified: ["one", "two", "five", "six", ""].join("\n"),
    hunkAction: { label: "Stage hunk", onAction: fn() },
  },
  play: async ({ args, canvas, userEvent }) => {
    const button = await canvas.findByRole("button", { name: /^Stage hunk/ }, slow);
    await expect(button).toHaveAccessibleName("Stage hunk, lines 3 to 4 removed");
    await userEvent.click(button);
    await expect(args.hunkAction!.onAction).toHaveBeenCalledWith({
      original: { start: 3, end: 5 },
      modified: { start: 3, end: 3 },
    });
  },
});

/** One line added at the end: a hunk of one line. */
export const OneLineAdded = meta.story({
  args: {
    modified: `${original}seven\n`,
    hunkAction: { label: "Stage hunk", onAction: fn() },
  },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("button", { name: /^Stage hunk/ }, slow),
    ).toHaveAccessibleName("Stage hunk, line 7");
  },
});

/** Withheld: the buttons wait, and say why through the words they point at. */
export const Withheld = meta.story({
  args: {
    modified: ["one", "two", "THREE", "four", "five", "six", ""].join("\n"),
    hunkAction: {
      label: "Stage hunk",
      onAction: fn(),
      disabled: true,
      describedBy: "staging-why",
    },
  },
  decorators: [
    (Story) => (
      <>
        <p id="staging-why" className="p-2 text-2xs text-muted-foreground">
          Staging waits until the Workspace is open.
        </p>
        <Story />
      </>
    ),
  ],
  play: async ({ canvas }) => {
    const button = await canvas.findByRole("button", { name: /^Stage hunk/ }, slow);
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription("Staging waits until the Workspace is open.");
  },
});
