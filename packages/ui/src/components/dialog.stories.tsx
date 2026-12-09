import { expect, within } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./dialog.tsx";
import { Input } from "./input.tsx";

/** The rename dialog from the fixture, open from the start. */
function RenameDialog() {
  return (
    <Dialog defaultOpen>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename project</DialogTitle>
          <DialogDescription>The name shows in the sidebar.</DialogDescription>
        </DialogHeader>
        <Input aria-label="Project name" defaultValue="loom" />
        <DialogFooter showCloseButton>
          <Button>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// No `component`: Radix's DialogProps can't be named in this package's declarations.
const meta = preview.meta({
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  render: () => <RenameDialog />,
});

export const Open = meta.story({
  play: async ({ canvasElement }) => {
    // Radix portals the dialog into <body>, outside the story's canvas.
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole("dialog", { name: "Rename project" });
    await expect(within(dialog).getByRole("textbox", { name: "Project name" })).toHaveValue("loom");
  },
});

export const ClosesOnClose = meta.story({
  play: async ({ canvasElement, userEvent }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole("dialog", { name: "Rename project" });
    await userEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[0]!);
    await expect(body.queryByRole("dialog")).not.toBeInTheDocument();
  },
});
