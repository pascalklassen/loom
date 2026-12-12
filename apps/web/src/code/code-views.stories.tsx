import { expect, fn, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleMarkdown, sampleModified } from "./code-samples.ts";
import { FileView } from "./file-view.tsx";
import { loadHighlighter } from "./highlighter.ts";
import { Markdown } from "./markdown.tsx";
import { monacoReady, peekMonaco } from "./monaco.ts";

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

/** Editable: what the person types reaches `onChange` as the whole text. */
export const EditableFile = meta.story({
  loaders: [async () => void (await monacoReady())],
  args: {
    path: "edit/src/app.ts",
    language: "typescript",
    code: 'export const app = "loom";\n',
    onChange: fn(),
  },
  render: (args) => (
    <div className="h-48 w-[720px] overflow-hidden rounded-lg border">
      <FileView {...args} />
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-code-surface="file-view"]')).toHaveAttribute(
        "aria-busy",
        "false",
      ),
    );
    // Typed as Monaco types a key: its own "type" command on the focused editor.
    const editor = await waitFor(() => {
      const found = peekMonaco()
        ?.editor.getEditors()
        .find((candidate) => candidate.getModel()?.uri.path.endsWith("/edit/src/app.ts"));
      expect(found).toBeDefined();
      return found!;
    });
    editor.focus();
    editor.trigger("keyboard", "type", { text: "// " });
    await expect(args.onChange).toHaveBeenCalledWith('// export const app = "loom";\n');
  },
});

export const MarkdownCodeBlock = meta.story({
  loaders: [async () => void (await loadHighlighter())],
  render: () => (
    <div className="w-[720px]">
      <Markdown text={sampleMarkdown} />
    </div>
  ),
});
