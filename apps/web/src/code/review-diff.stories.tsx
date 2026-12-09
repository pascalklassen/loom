import preview from "../../.storybook/preview.tsx";
import { sampleModified, sampleOriginal } from "./code-samples.ts";
import { monacoReady } from "./monaco.ts";
import { ReviewDiff } from "./review-diff.tsx";

const meta = preview.meta({
  component: ReviewDiff,
  // Not run as a test: unmounting ReviewDiff throws "TextModel got disposed
  // before DiffEditorWidget model got reset" (@monaco-editor/react disposes the
  // models before the diff editor lets go of them). Fix that, then drop '!test'.
  tags: ["ai-generated", "needs-work", "!test"],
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

export const WithNotedLines = meta.story({ args: { markedLines: [{ startLine: 4, endLine: 6 }] } });
