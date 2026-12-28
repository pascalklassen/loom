import { Ellipsis } from "lucide-react";
import { expect, fn, waitFor, within } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu.tsx";
import { Withheld } from "./withheld.tsx";

const splitRight = fn();
const restored = fn();

/** A group's menu, as the workbench's group header offers it. */
function GroupMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Group menu">
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label="Group menu" align="end">
        <DropdownMenuItem onSelect={splitRight}>Split right</DropdownMenuItem>
        <DropdownMenuItem disabled>Split down</DropdownMenuItem>
        <DropdownMenuItem disabled>
          <Withheld why="It's the only group.">Move to the next group</Withheld>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Restore layout</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem onSelect={restored}>Review</DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem>Close group</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// No `component`: Radix's props can't be named in this package's declarations.
const meta = preview.meta({
  tags: ["ai-generated"],
  render: () => <GroupMenu />,
  beforeEach: () => {
    splitRight.mockClear();
    restored.mockClear();
  },
});

/** Closed until the person opens it. */
export const Closed = meta.story({
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByRole("button", { name: "Group menu" })).toBeVisible();
    await expect(within(canvasElement.ownerDocument.body).queryByRole("menu")).toBeNull();
  },
});

/** Open: the first item has the focus, two are withheld, one of them with why, one leads to a submenu. */
export const Open = meta.story({
  parameters: {
    // Radix hides the page behind an open menu from screen readers and keeps
    // the focus in the menu, so the trigger left in that page can't be reached.
    a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    canvas.getByRole("button", { name: "Group menu" }).focus();
    await userEvent.keyboard("{Enter}");
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole("menu", { name: "Group menu" });
    await waitFor(() => expect(menu).toBeVisible());
    await expect(within(menu).getByRole("menuitem", { name: "Split right" })).toHaveFocus();
    await expect(within(menu).getByRole("menuitem", { name: "Close group" })).toBeVisible();
    // Why one is withheld stays readable: only its own words fade.
    const why = within(menu).getByText("It's the only group.");
    await expect(getComputedStyle(why.closest("[role=menuitem]")!).opacity).toBe("1");
  },
});

/** A click opens it; a withheld item can't be picked, and picking one closes the menu. */
export const PickingAnItem = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Group menu" }));
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole("menu", { name: "Group menu" });
    const withheld = within(menu).getByRole("menuitem", { name: "Split down" });
    await expect(withheld).toHaveAttribute("aria-disabled", "true");
    // An item shows the pointer; a withheld one keeps the arrow (globals.css).
    await expect(getComputedStyle(withheld).cursor).not.toBe("pointer");
    await expect(
      getComputedStyle(within(menu).getByRole("menuitem", { name: "Split right" })).cursor,
    ).toBe("pointer");
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Split right" }));
    await expect(splitRight).toHaveBeenCalledOnce();
    await expect(body.queryByRole("menu")).toBeNull();
  },
});

/** From the keyboard: Enter opens it, the right arrow opens a submenu, Enter picks. */
export const ASubmenuFromTheKeyboard = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    canvas.getByRole("button", { name: "Group menu" }).focus();
    await userEvent.keyboard("{Enter}");
    const body = within(canvasElement.ownerDocument.body);
    await body.findByRole("menu", { name: "Group menu" });
    // The withheld Split down is passed over.
    await userEvent.keyboard("{ArrowDown}");
    await expect(body.getByRole("menuitem", { name: "Restore layout" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    // A submenu is named by the item that opens it.
    const saved = await body.findByRole("menu", { name: "Restore layout" });
    await expect(within(saved).getByRole("menuitem", { name: "Review" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(restored).toHaveBeenCalledOnce();
    await expect(body.queryByRole("menu")).toBeNull();
  },
});
