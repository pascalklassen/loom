import { expect } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Input } from "./input.tsx";

const meta = preview.meta({
  component: Input,
  tags: ["ai-generated"],
  args: { "aria-label": "Project name", placeholder: "Project name" },
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
});

export const Empty = meta.story({
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByRole("textbox", { name: "Project name" });
    await userEvent.type(input, "loom-reimagined");
    await expect(input).toHaveValue("loom-reimagined");
  },
});

export const Filled = meta.story({ args: { defaultValue: "loom-reimagined" } });

export const Invalid = meta.story({
  args: { defaultValue: "taken-name", "aria-invalid": true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Project name" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  },
});

export const Disabled = meta.story({ args: { disabled: true, placeholder: "Disabled" } });
