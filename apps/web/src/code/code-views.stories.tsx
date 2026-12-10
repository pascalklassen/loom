import preview from "../../.storybook/preview.tsx";
import { sampleMarkdown, sampleModified } from "./code-samples.ts";
import { FileView } from "./file-view.tsx";
import { loadHighlighter } from "./highlighter.ts";
import { Markdown } from "./markdown.tsx";
import { monacoReady } from "./monaco.ts";

const meta = preview.meta({
  component: FileView,
  tags: ["ai-generated"],
});

export const File = meta.story({
  loaders: [async () => void (await monacoReady())],
  render: () => (
    <div className="h-48 w-[720px] overflow-hidden rounded-lg border">
      <FileView path="src/count-lines.ts" language="typescript" code={sampleModified} />
    </div>
  ),
});

export const MarkdownCodeBlock = meta.story({
  loaders: [async () => void (await loadHighlighter())],
  render: () => (
    <div className="w-[720px]">
      <Markdown text={sampleMarkdown} />
    </div>
  ),
});
