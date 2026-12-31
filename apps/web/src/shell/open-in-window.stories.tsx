import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from "storybook/test";
import { appAt, cornerMore, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { host } from "../host.ts";

// "Open in new window", which only the desktop app has: in the "…" of what opens as a
// page, and on its row in the sidebar. That a window comes of it is in e2e/windows.spec.ts.

const chat = chats[1]!;
const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: [
    seeded(seedSidebar),
    () => {
      const browser = host.windows;
      host.windows = { open: fn(() => {}).mockName("open") };
      return () => {
        host.windows = browser;
      };
    },
  ],
});

/** Radix hides the page behind an open menu from screen readers and keeps the focus in the menu. */
const underAMenu = {
  a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
};
const openInNewWindow = () => screen.findByRole("menuitem", { name: "Open in new window" });

/** On a chat's own page. */
export const OfAChat = meta.story({
  ...appAt(`/projects/loom/chats/${chat.id}`),
  play: async ({ canvas }) => {
    await userEvent.click(await cornerMore(canvas));
    await userEvent.click(await openInNewWindow());
    await expect(host.windows!.open).toHaveBeenCalledExactlyOnceWith(
      `${window.location.origin}/projects/loom/chats/${chat.id}`,
    );
  },
});

/** On a row of the sidebar, by a right-click. */
export const OnARow = meta.story({
  ...appAt("/projects/loom"),
  parameters: { ...appAt("/projects/loom").parameters, ...underAMenu },
  play: async ({ canvas }) => {
    const nav = within(await canvas.findByRole("navigation", { name: "Sidebar" }));
    fireEvent.contextMenu(await nav.findByRole("link", { name: "Rewrite the README" }));
    await waitFor(async () => expect(await openInNewWindow()).toBeVisible());
  },
});
