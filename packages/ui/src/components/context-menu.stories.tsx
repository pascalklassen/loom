import { expect, fn, waitFor, within } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "./context-menu.tsx";

const pinned = fn();

/** A tab's menu, as the workbench's tab offers it. */
function TabMenu() {
  return (
    <ContextMenu>
      <ContextMenuTrigger className="inline-flex h-8 items-center rounded-md border px-3 text-row">
        crossfade.ts
      </ContextMenuTrigger>
      <ContextMenuContent aria-label="crossfade.ts menu">
        <ContextMenuItem onSelect={pinned}>Pin tab</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem>Close</ContextMenuItem>
        <ContextMenuItem disabled>Close to the right</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

// No `component`: Radix's props can't be named in this package's declarations.
const meta = preview.meta({
  tags: ["ai-generated"],
  render: () => <TabMenu />,
  beforeEach: () => {
    pinned.mockClear();
  },
});

/** Closed until the person asks for it. */
export const Closed = meta.story({
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByText("crossfade.ts")).toBeVisible();
    await expect(within(canvasElement.ownerDocument.body).queryByRole("menu")).toBeNull();
  },
});

/** Open, with an item under the arrow keys and one withheld. */
export const Open = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByText("crossfade.ts") });
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole("menu", { name: "crossfade.ts menu" });
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(menu).toBeVisible());
    await expect(within(menu).getByRole("menuitem", { name: "Pin tab" })).toHaveFocus();
  },
});

/** A right-click opens it; arrows and Enter pick an item, and a withheld one can't be picked. */
export const PickingFromTheKeyboard = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByText("crossfade.ts") });
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole("menu", { name: "crossfade.ts menu" });
    await expect(
      within(menu).getByRole("menuitem", { name: "Close to the right" }),
    ).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(pinned).toHaveBeenCalledOnce();
    await expect(body.queryByRole("menu")).toBeNull();
  },
});
