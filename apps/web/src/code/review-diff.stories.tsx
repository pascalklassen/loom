import { useState } from "react";
import { expect, fn, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleModified, sampleOriginal } from "./code-samples.ts";
import { FileView } from "./file-view.tsx";
import { monacoReady, peekMonaco } from "./monaco.ts";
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

const slow = { timeout: 5000 };

/** Each side in the colors of its language, to its last line. */
export const SideBySide = meta.story({
  play: async ({ canvasElement }) => {
    const colorOf = (side: string, word: string) => {
      const spans = canvasElement.querySelectorAll(`.editor.${side} .view-line span > span`);
      const found = [...spans].find((each) => each.textContent.trim() === word);
      return found && getComputedStyle(found).color;
    };
    await waitFor(
      async () => {
        for (const side of ["original", "modified"]) {
          const keyword = colorOf(side, "import");
          await expect(keyword).toBeTruthy();
          await expect(colorOf(side, "return")).toBe(keyword);
        }
      },
      { timeout: 10_000 },
    );
  },
});

/** One column: an added line is green all the way across, the old line numbers' column too. */
export const OneColumn = meta.story({
  args: { sideBySide: false },
  play: async ({ canvasElement }) => {
    const fill = (selector: string) => {
      const found = canvasElement.querySelector(selector);
      return found && getComputedStyle(found).backgroundColor;
    };
    await waitFor(async () => {
      const added = fill(".editor.modified .gutter-insert");
      await expect(added).toBeTruthy();
      await expect(fill(".editor.original .margin-view-zones .gutter-delete")).toBe(added);
      await expect(fill(".editor.original .margin-view-overlays .gutter-delete")).not.toBe(added);
    }, slow);
  },
});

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

/** A file tab beside a diff tab, and a button that closes the diff. */
function FileBesideDiff() {
  const [diffShown, setDiffShown] = useState(true);
  return (
    <div className="flex h-full flex-col gap-2">
      <button type="button" onClick={() => setDiffShown(false)}>
        Close the diff
      </button>
      <div className="h-24">
        <FileView
          path="beside/src/app.ts"
          language="typescript"
          code={'export const app = "loom";\n'}
          onChange={() => {}}
        />
      </div>
      {diffShown && (
        <div className="h-24">
          <ReviewDiff
            path="src/count-lines.ts"
            original={sampleOriginal}
            modified={sampleModified}
          />
        </div>
      )}
    </div>
  );
}

const editorAt = (suffix: string) =>
  peekMonaco()
    ?.editor.getEditors()
    .find((candidate) => candidate.getModel()?.uri.path.endsWith(suffix));

/**
 * After a diff closes, the editors left still build their widgets: the
 * suggest list a file editor makes once it is asked for one used to throw
 * "InstantiationService has been disposed".
 */
export const AfterADiffCloses = meta.story({
  render: () => <FileBesideDiff />,
  play: async ({ canvas, canvasElement, userEvent }) => {
    // Each wait gets the 5 s a slow runner needs: the diff is computed in a worker.
    await waitFor(
      () =>
        expect(
          canvasElement.querySelectorAll('[data-code-surface][aria-busy="false"]'),
        ).toHaveLength(2),
      slow,
    );
    // The diff is computed before it closes.
    await waitFor(
      () =>
        expect(
          canvasElement.querySelector('[data-code-surface="review-diff"] .line-insert'),
        ).not.toBeNull(),
      slow,
    );
    await userEvent.click(canvas.getByRole("button", { name: "Close the diff" }));
    await waitFor(
      () => expect(canvasElement.querySelector('[data-code-surface="review-diff"]')).toBeNull(),
      slow,
    );
    const editor = await waitFor(() => {
      const found = editorAt("/beside/src/app.ts");
      expect(found).toBeDefined();
      return found!;
    }, slow);
    editor.focus();
    expect(() => editor.trigger("keyboard", "editor.action.triggerSuggest", {})).not.toThrow();
  },
});

/** With no language given, the file's name picks it, as a file tab's does: the diff is highlighted. */
export const LanguageFromThePath = meta.story({
  args: { language: undefined },
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(
        [
          ...canvasElement.querySelectorAll('[data-code-surface="review-diff"] .view-line span'),
        ].some((span) => span.children.length === 0 && span.textContent?.trim() === "export"),
      ).toBe(true),
    );
  },
});
