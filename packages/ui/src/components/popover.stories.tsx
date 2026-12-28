import { expect, fn, screen, waitFor } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx";

const picked = fn();

// No `component`: Radix's props can't be named in this package's declarations.
const meta = preview.meta({
  tags: ["ai-generated"],
  render: () => (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">Size</Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Pick a size" className="flex gap-1">
        {["Small", "Medium", "Large"].map((size) => (
          <Button key={size} variant="ghost" size="sm" onClick={() => picked(size)}>
            {size}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  ),
  beforeEach: () => {
    picked.mockClear();
  },
});

/** Closed until the person opens it. */
export const Closed = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Size" })).toBeVisible();
    await expect(screen.queryByRole("dialog")).toBeNull();
  },
});

/** Open, it is a dialog by its name, with the focus on its first control. */
export const Open = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Size" }));
    await expect(await screen.findByRole("dialog", { name: "Pick a size" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Small" })).toHaveFocus());
    await userEvent.keyboard("{Tab}{Enter}");
    await expect(picked).toHaveBeenCalledWith("Medium");
  },
});

/** Esc closes it, and the button that opened it has the focus again. */
export const ClosedWithEsc = meta.story({
  play: async ({ canvas, userEvent }) => {
    const size = canvas.getByRole("button", { name: "Size" });
    await userEvent.click(size);
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(size).toHaveFocus());
  },
});
