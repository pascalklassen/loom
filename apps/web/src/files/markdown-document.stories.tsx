import { expect, fn } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { TabOpenerContext } from "../workbench/tab-opener.ts";
import { MarkdownDocument } from "./markdown-document.tsx";

// A markdown file rendered, as a markdown tab opens it: a link to another file
// of the checkout opens it in a tab, an image of the checkout loads from the
// image source, and an image from elsewhere isn't loaded.

const openTab = fn();

const meta = preview.meta({
  component: MarkdownDocument,
  tags: ["ai-generated"],
  args: { checkout: { projectId: "loom" }, path: "docs/README.md" },
  decorators: [
    (Story) => (
      <TabOpenerContext value={openTab}>
        <div className="h-[420px] w-[720px] overflow-hidden rounded-lg border bg-background">
          <Story />
        </div>
      </TabOpenerContext>
    ),
  ],
  beforeEach: () => openTab.mockClear(),
});

/** Headings, a list and a code block, set as a document. */
export const Document = meta.story({
  args: {
    text: [
      "# Loom",
      "",
      "A personal software factory.",
      "",
      "## Building",
      "",
      "- `pnpm install`",
      "- `pnpm dev`",
      "",
      "```ts",
      'export const app = "loom";',
      "```",
    ].join("\n"),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("document", { name: "docs/README.md" })).toBeVisible();
    await expect(canvas.getByRole("heading", { level: 1, name: "Loom" })).toBeVisible();
    await expect(canvas.getAllByRole("listitem")).toHaveLength(2);
  },
});

/** A link to a file of the checkout opens it in a tab; one elsewhere is a plain link. */
export const Links = meta.story({
  args: {
    text: "Read [the setup](./setup.md#first-run), then [the site](https://example.com).",
  },
  play: async ({ canvas, userEvent }) => {
    const setup = canvas.getByRole("button", { name: "the setup" });
    await expect(setup).toHaveAttribute("title", "Open docs/setup.md");
    await userEvent.click(setup);
    await expect(openTab).toHaveBeenCalledWith({ kind: "markdown", path: "docs/setup.md" });
    await expect(canvas.getByRole("link", { name: "the site" })).toHaveAttribute(
      "target",
      "_blank",
    );
  },
});

/** An image of the checkout loads; one from elsewhere shows its words instead. */
export const Images = meta.story({
  args: {
    text: "![The workbench](../assets/workbench.svg)\n\n![A badge](https://example.com/badge.svg)",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "The workbench" })).toBeVisible();
    await expect(canvas.getByText("[A badge]")).toBeVisible();
    await expect(canvas.queryByRole("img", { name: "A badge" })).toBeNull();
  },
});

/** A task list: each task's box says whether it is done, and can't be ticked here. */
export const Tasks = meta.story({
  args: {
    text: ["## Before release", "", "- [x] Bump the version", "- [ ] Write the notes"].join("\n"),
  },
  play: async ({ canvas }) => {
    const done = canvas.getByRole("checkbox", { name: "Done" });
    const open = canvas.getByRole("checkbox", { name: "Not done" });
    await expect(done).toBeChecked();
    await expect(open).not.toBeChecked();
    await expect(open).toBeDisabled();
    // The kit's box, not the browser's.
    await expect(open).toHaveAttribute("data-slot", "checkbox");
  },
});
