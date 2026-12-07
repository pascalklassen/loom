import { defineFixture } from "@loom/ui/lib/fixture";
import { loadHighlighter } from "./highlighter.ts";
import { FileView } from "./file-view.tsx";
import { Markdown } from "./markdown.tsx";
import { monacoReady } from "./monaco.ts";
import { ReviewDiff } from "./review-diff.tsx";
import { sampleMarkdown, sampleModified, sampleOriginal } from "./code-samples.ts";

export const fileView = defineFixture({
  width: 720,
  setup: async () => void (await monacoReady()),
  render: () => (
    <div className="h-48 overflow-hidden rounded-lg border">
      <FileView path="src/count-lines.ts" language="typescript" code={sampleModified} />
    </div>
  ),
});

export const reviewDiff = defineFixture({
  width: 1100,
  setup: async () => void (await monacoReady()),
  render: () => (
    <div className="h-56 overflow-hidden rounded-lg border">
      <ReviewDiff
        path="src/count-lines.ts"
        language="typescript"
        original={sampleOriginal}
        modified={sampleModified}
      />
    </div>
  ),
});

export const markdownCodeBlock = defineFixture({
  width: 720,
  setup: async () => void (await loadHighlighter()),
  render: () => <Markdown text={sampleMarkdown} />,
});
