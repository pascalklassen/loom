import { expect, waitFor, within } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import { Input } from "./input.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx";

/** A panel with a field, opened from a button. */
function Panel() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">Rename</Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Rename" className="w-56">
        <Input aria-label="Name" defaultValue="Garden" />
      </PopoverContent>
    </Popover>
  );
}

// No `component`: Radix's props can't be named in this package's declarations.
const meta = preview.meta({ render: () => <Panel /> });

/** Opened from the keyboard, its field has the focus. */
export const Open = meta.story({
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("button", { name: "Rename" }).focus();
    await userEvent.keyboard("{Enter}");
    const panel = within(await within(document.body).findByRole("dialog", { name: "Rename" }));
    await waitFor(() => expect(panel.getByRole("textbox", { name: "Name" })).toHaveFocus());
  },
});

/** Esc closes it, and the focus is back on the button. */
export const Closed = meta.story({
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole("button", { name: "Rename" });
    await userEvent.click(button);
    await within(document.body).findByRole("dialog", { name: "Rename" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(within(document.body).queryByRole("dialog")).toBeNull());
    await expect(button).toHaveFocus();
  },
});
