import { expect, waitFor } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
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

/** With the caret in it, its line is darker; no ring. */
export const Focused = meta.story({
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByRole("textbox", { name: "Project name" });
    const line = getComputedStyle(input).borderColor;
    await userEvent.click(input);
    await waitFor(() => expect(getComputedStyle(input).borderColor).not.toBe(line));
    await expect(getComputedStyle(input).boxShadow).toBe("none");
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

/** A repository's folder: a path is set in mono too. */
export const Path = meta.story({
  args: {
    variant: "path",
    "aria-label": "Repository folder",
    defaultValue: "D:\\code\\garden-planner",
  },
});

/** The first Project's name, the one thing an empty Loom asks. */
export const Large = meta.story({ args: { variant: "large" } });

/** As tall as the small buttons beside it, as in a View's filter. */
export const Small = meta.story({
  args: { variant: "small", "aria-label": "Hours", defaultValue: "3.5" },
  render: (args) => (
    <div className="flex gap-1.5">
      <Button variant="outline" size="sm">
        is over
      </Button>
      <Input {...args} />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Hours" }).offsetHeight).toBe(
      canvas.getByRole("button", { name: "is over" }).offsetHeight,
    );
  },
});

/** New Workspace's branch field: a branch typed is set in mono. */
export const Branch = meta.story({
  args: {
    variant: "branch",
    "aria-label": "Branch",
    defaultValue: "pascalklassen/login-tests",
  },
  play: async ({ canvas }) => {
    const input = canvas.getByRole("textbox", { name: "Branch" });
    await expect(input).toHaveValue("pascalklassen/login-tests");
    await expect(getComputedStyle(input).fontFamily).toMatch(/mono/i);
  },
});

/** A row's value, typed where it stands: it lies on the row. */
export const InPlace = meta.story({
  args: { variant: "inPlace", "aria-label": "Length of Harbour wall", defaultValue: "1,200" },
});

/** A number typed in a table: at its column's end, as it stood there. */
export const NumberInPlace = meta.story({
  args: { variant: "numberInPlace", "aria-label": "Hours of Harbour wall", defaultValue: "3.5" },
  render: (args) => (
    <table className="w-40">
      <tbody>
        <tr>
          <td>
            <Input {...args} />
          </td>
        </tr>
      </tbody>
    </table>
  ),
  play: async ({ canvas }) => {
    const field = canvas.getByRole("textbox", { name: "Hours of Harbour wall" });
    await expect(getComputedStyle(field).textAlign).toBe("end");
  },
});
