import { expect, fn } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Switch } from "./switch.tsx";

const meta = preview.meta({
  component: Switch,
  args: { onCheckedChange: fn(), children: "Create more" },
});

/** Off: a click on it, or on its label, turns it on. */
export const Off = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    const toggle = canvas.getByRole("switch", { name: "Create more" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await userEvent.click(canvas.getByText("Create more"));
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(args.onCheckedChange).toHaveBeenCalledWith(true);
  },
});

export const On = meta.story({ args: { defaultChecked: true } });

/** Without a label row: it needs a name of its own. */
export const Bare = meta.story({
  args: { children: undefined, "aria-label": "Create more" },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Create more" }));
    await expect(args.onCheckedChange).toHaveBeenCalledWith(true);
  },
});

export const Disabled = meta.story({
  args: { disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("switch", { name: "Create more" })).toBeDisabled();
  },
});
