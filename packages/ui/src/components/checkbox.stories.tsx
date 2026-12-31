import { expect, fn } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Checkbox } from "./checkbox.tsx";

const meta = preview.meta({
  component: Checkbox,
  args: { onCheckedChange: fn(), children: "Run setup" },
});

export const Unchecked = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("checkbox", { name: "Run setup" })).not.toBeChecked();
  },
});

export const Checked = meta.story({
  args: { defaultChecked: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("checkbox", { name: "Run setup" })).toBeChecked();
  },
});

/** A dash: some of what it stands for are ticked. A press asks for all of them. */
export const SomeOfThem = meta.story({
  args: { checked: "indeterminate", children: "All rows" },
  play: async ({ canvas, userEvent, args }) => {
    const box = canvas.getByRole("checkbox", { name: "All rows" });
    await expect(box).toBePartiallyChecked();
    await userEvent.click(box);
    await expect(args.onCheckedChange).toHaveBeenLastCalledWith(true);
  },
});

/** A click on the box, or on its label, ticks it or clears it. */
export const Ticking = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    const box = canvas.getByRole("checkbox", { name: "Run setup" });
    await userEvent.click(box);
    await expect(box).toBeChecked();
    await expect(args.onCheckedChange).toHaveBeenLastCalledWith(true);
    await userEvent.click(canvas.getByText("Run setup"));
    await expect(box).not.toBeChecked();
    await expect(args.onCheckedChange).toHaveBeenLastCalledWith(false);
    await userEvent.click(canvas.getByText("Run setup"));
    await expect(box).toBeChecked();
  },
});

/** Disabled: it can't be changed, and box and label both fade. */
export const Disabled = meta.story({
  args: { disabled: true, defaultChecked: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("checkbox", { name: "Run setup" })).toBeDisabled();
  },
});

/** Focused from the keyboard: a ring marks it, and Space ticks it. */
export const Focused = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    const box = canvas.getByRole("checkbox", { name: "Run setup" });
    await userEvent.tab();
    await expect(box).toHaveFocus();
    await expect(getComputedStyle(box).boxShadow).not.toBe("none");
    await userEvent.keyboard(" ");
    await expect(box).toBeChecked();
    await userEvent.keyboard(" ");
    await expect(box).not.toBeChecked();
    await expect(args.onCheckedChange).toHaveBeenCalledTimes(2);
  },
});

/** Read-only, without a label row, as a markdown task's box: in full ink, and it can't be changed. */
export const ReadOnly = meta.story({
  args: { children: undefined, "aria-label": "Not done", readOnly: true },
  play: async ({ canvas }) => {
    const box = canvas.getByRole("checkbox", { name: "Not done" });
    await expect(box).not.toBeChecked();
    await expect(box).toBeDisabled();
    await expect(getComputedStyle(box).opacity).toBe("1");
  },
});

/** On a phone: the label row is a thumb's 44 px tall (the touch check measures it). */
export const OnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("checkbox", { name: "Run setup" })).toBeVisible();
  },
});
