import { expect, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, seedSidebar } from "../../.storybook/sidebar-data.ts";

// A Project's page, in the frame: the sidebar has its open Workspaces and its
// newest Chats, the page all its Chats and what is closed.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: seeded(seedSidebar),
});

/** Every Chat of the Project with its state, under the composer that starts another. */
export const WithChats = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas }) => {
    const main = within(await canvas.findByRole("main"));
    const list = within(await main.findByRole("list", { name: "Chats" }));
    await expect(list.getAllByRole("link").map((link) => link.textContent)).toEqual(
      chats.map((chat) => chat.title),
    );
    await expect(list.getAllByRole("listitem")[0]).toHaveTextContent("Needs you");
    await expect(main.getByRole("form", { name: "Start a Chat" })).toBeVisible();
    await expect(main.getByRole("form", { name: "Commands" })).toBeVisible();
    // Its files are one press away.
    await expect(canvas.getByRole("banner")).toHaveTextContent("Code");
  },
});

/** Closed Workspaces, folded until asked for: how each ended, and the way to it. */
export const ClosedWorkspaces = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const main = within(await canvas.findByRole("main"));
    await userEvent.click(await main.findByText("Closed Workspaces"));
    const list = within(main.getByRole("list", { name: "Closed Workspaces" }));
    await expect(list.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Fix the flaky test",
      "Try a new palette",
      "Bump Electron",
    ]);
    await expect(list.getByText(/Landed through PR/)).toBeVisible();
  },
});

/** A Project without a Chat: the composer starts the first. */
export const WithoutChats = meta.story({
  ...appAt("/projects/dotfiles"),
  play: async ({ canvas }) => {
    const main = within(await canvas.findByRole("main"));
    await expect(await main.findByText(/No chats yet/)).toBeVisible();
    await expect(main.queryByRole("list", { name: "Chats" })).toBeNull();
    await expect(main.getByRole("form", { name: "Start a Chat" })).toBeVisible();
  },
});

/** On a phone. */
export const OnAPhone = meta.story({
  ...appAt("/projects/loom"),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("list", { name: "Chats" })).toBeVisible();
  },
});
