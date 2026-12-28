import { expect } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Textarea } from "./textarea.tsx";

const meta = preview.meta({
  component: Textarea,
  args: { "aria-label": "Message", placeholder: "What should change?" },
  decorators: [
    (Story) => (
      <div className="w-96">
        <Story />
      </div>
    ),
  ],
});

export const Default = meta.story({
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Message" });
    await userEvent.type(field, "Make the checkout faster");
    await expect(field).toHaveValue("Make the checkout faster");
  },
});

/** The chat's message box: rounder than any other field, in the chat's type. */
export const Message = meta.story({
  args: { variant: "message", defaultValue: "Make the checkout faster" },
});

export const Invalid = meta.story({
  args: { "aria-invalid": true, defaultValue: "wip" },
});

export const Disabled = meta.story({ args: { disabled: true } });
