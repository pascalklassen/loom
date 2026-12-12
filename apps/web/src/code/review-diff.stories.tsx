import { expect, fn } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleModified, sampleOriginal } from "./code-samples.ts";
import { monacoReady } from "./monaco.ts";
import { ReviewDiff } from "./review-diff.tsx";

const meta = preview.meta({
  component: ReviewDiff,
  tags: ["ai-generated"],
  loaders: [async () => void (await monacoReady())],
  decorators: [
    (Story) => (
      <div className="h-56 w-[1100px] overflow-hidden rounded-lg border">
        <Story />
      </div>
    ),
  ],
  args: {
    path: "src/count-lines.ts",
    language: "typescript",
    original: sampleOriginal,
    modified: sampleModified,
  },
});

export const SideBySide = meta.story();

export const OneColumn = meta.story({ args: { sideBySide: false } });

const slow = { timeout: 5000 };

/**
 * A button on each hunk, here Stage hunk, on a band above its lines: it names
 * the hunk's lines and hands the hunk over.
 */
export const WithHunkActions = meta.story({
  args: { hunkAction: { label: "Stage hunk", onAction: fn() } },
  play: async ({ args, canvas, userEvent }) => {
    const buttons = await canvas.findAllByRole("button", { name: /^Stage hunk/ }, slow);
    await expect(buttons).toHaveLength(2);
    await expect(buttons[0]).toHaveAccessibleName("Stage hunk, lines 3 to 4");
    await expect(buttons[1]).toHaveAccessibleName("Stage hunk, lines 6 to 7");
    await userEvent.click(buttons[0]!);
    await expect(args.hunkAction!.onAction).toHaveBeenCalledWith({
      original: { start: 3, end: 5 },
      modified: { start: 3, end: 5 },
    });
  },
});

/** In one column, while a call runs: the bars stay, their buttons wait. */
export const HunkActionsWaiting = meta.story({
  args: {
    sideBySide: false,
    hunkAction: { label: "Unstage hunk", onAction: fn(), disabled: true },
  },
  play: async ({ canvas }) => {
    const buttons = await canvas.findAllByRole("button", { name: /^Unstage hunk/ }, slow);
    for (const button of buttons) await expect(button).toBeDisabled();
  },
});
