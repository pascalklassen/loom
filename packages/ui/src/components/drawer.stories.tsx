import { useState } from "react";
import { expect, waitFor, within } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import { Drawer, DrawerContent } from "./drawer.tsx";

/** A page with a drawer of places over it. */
function PlacesDrawer({ startsOpen = false }: { startsOpen?: boolean }) {
  const [open, setOpen] = useState(startsOpen);
  return (
    <div className="p-4">
      <Button onClick={() => setOpen(true)}>Show the places</Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent label="Places">
          <nav aria-label="Places" className="flex flex-col gap-1 p-3">
            {["Inbox", "Projects", "Settings"].map((place) => (
              <a
                key={place}
                href="#place"
                onClick={(event) => event.preventDefault()}
                className="flex h-11 items-center rounded-lg px-2 text-row outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                {place}
              </a>
            ))}
          </nav>
        </DrawerContent>
      </Drawer>
    </div>
  );
}

// No `component`: Radix's DialogProps can't be named in this package's declarations.
const meta = preview.meta({
  parameters: { layout: "fullscreen" },
});

/** Over the page, from the left edge, as wide as leaves room to press beside it. */
export const Open = meta.story({
  render: () => <PlacesDrawer startsOpen />,
  play: async () => {
    const drawer = await within(document.body).findByRole("dialog", { name: "Places" });
    await expect(within(drawer).getByRole("link", { name: "Inbox" })).toBeVisible();
    await expect(drawer.getBoundingClientRect().left).toBe(0);
    // Tab goes on to the first place; until then nothing in it has a ring.
    await expect(drawer).toHaveFocus();
  },
});

/** Esc shuts it, and the focus goes back to what opened it. */
export const ShutByEsc = meta.story({
  render: () => <PlacesDrawer />,
  play: async ({ canvas, userEvent }) => {
    const body = within(document.body);
    const opener = canvas.getByRole("button", { name: "Show the places" });
    await userEvent.click(opener);
    await body.findByRole("dialog", { name: "Places" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  },
});
