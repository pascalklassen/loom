import { expect, fn, waitFor } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { RadioGroup, RadioGroupItem, type RadioGroupProps } from "./radio-group.tsx";

const meta = preview.meta({
  component: RadioGroup,
  args: { onValueChange: fn(), "aria-label": "How to land" },
  render: (args: RadioGroupProps) => (
    <RadioGroup {...args}>
      <RadioGroupItem value="local" description="Commits to main on this machine.">
        Merge here
      </RadioGroupItem>
      <RadioGroupItem value="pr" description="Pushes the branch and opens a PR on GitHub.">
        Through a pull request
      </RadioGroupItem>
    </RadioGroup>
  ),
});

/** Nothing chosen yet; each choice says what it does. */
export const Unchecked = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("radiogroup", { name: "How to land" })).toBeVisible();
    for (const radio of canvas.getAllByRole("radio")) await expect(radio).not.toBeChecked();
    await expect(
      canvas.getByRole("radio", { name: "Through a pull request" }),
    ).toHaveAccessibleDescription("Pushes the branch and opens a PR on GitHub.");
  },
});

export const Checked = meta.story({
  args: { defaultValue: "local" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("radio", { name: "Merge here" })).toBeChecked();
  },
});

/** A click on a choice, or on its label, chooses it and unchooses the other. */
export const Choosing = meta.story({
  args: { defaultValue: "local" },
  play: async ({ canvas, userEvent, args }) => {
    const local = canvas.getByRole("radio", { name: "Merge here" });
    const pr = canvas.getByRole("radio", { name: "Through a pull request" });
    await userEvent.click(canvas.getByText("Through a pull request"));
    await expect(pr).toBeChecked();
    await expect(local).not.toBeChecked();
    await expect(args.onValueChange).toHaveBeenLastCalledWith("pr");
  },
});

/** Disabled: no choice can be changed, and each fades, label too. */
export const Disabled = meta.story({
  args: { defaultValue: "local", disabled: true },
  play: async ({ canvas }) => {
    for (const radio of canvas.getAllByRole("radio")) await expect(radio).toBeDisabled();
  },
});

/** Focused from the keyboard: a ring marks the chosen one, and the arrows move the choice. */
export const Focused = meta.story({
  args: { defaultValue: "local" },
  play: async ({ canvas, userEvent, args }) => {
    const local = canvas.getByRole("radio", { name: "Merge here" });
    const pr = canvas.getByRole("radio", { name: "Through a pull request" });
    await userEvent.tab();
    await expect(local).toHaveFocus();
    await expect(getComputedStyle(local).boxShadow).not.toBe("none");
    // Held as a person presses it: Radix chooses on the focus that follows.
    await userEvent.keyboard("{ArrowDown>}");
    await waitFor(() => expect(pr).toBeChecked());
    await userEvent.keyboard("{/ArrowDown}");
    await expect(args.onValueChange).toHaveBeenLastCalledWith("pr");
    await userEvent.keyboard("{ArrowUp>}");
    await waitFor(() => expect(local).toBeChecked());
    await userEvent.keyboard("{/ArrowUp}");
    await expect(local).toHaveFocus();
  },
});

/** On a phone: each choice's label row is a thumb's 44 px tall (the touch check measures it). */
export const OnAPhone = meta.story({
  args: { defaultValue: "local" },
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("radio", { name: "Merge here" })).toBeChecked();
  },
});
