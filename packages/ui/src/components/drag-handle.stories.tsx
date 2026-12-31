import { expect } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { DragHandle } from "./drag-handle.tsx";

const meta = preview.meta({ component: DragHandle });

/** A button, which a press opens a menu from: beside a block of a Page. */
export const WithAName = meta.story({
  args: { "aria-label": "Move or change this block" },
  play: async ({ canvas }) => {
    const handle = canvas.getByRole("button", { name: "Move or change this block" });
    // The keys have their own way to do what it does.
    await expect(handle).toHaveAttribute("tabindex", "-1");
    await expect(getComputedStyle(handle).cursor).toBe("grab");
  },
});

/** For the pointer alone, in lines that have a menu and keys for the same. */
export const InALine = meta.story({
  render: () => (
    <ul aria-label="Beds" className="flex w-56 flex-col">
      {["Beans", "Peas", "Squash"].map((name) => (
        <li key={name} className="flex h-row items-center gap-1 text-row">
          <DragHandle />
          {name}
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button")).toBeNull();
    await expect(canvas.getAllByRole("listitem")).toHaveLength(3);
  },
});

/** On the edge of what it drags, which it hides: over a column and beside a row of a table in a Page. */
export const OnAnEdge = meta.story({
  args: { "aria-label": "Move this row", isOnEdge: true },
  render: (args) => (
    <div className="relative w-56 border p-3 text-row">
      <DragHandle {...args} className="absolute top-1/2 left-0 -translate-1/2" />
      Beans
    </div>
  ),
});
