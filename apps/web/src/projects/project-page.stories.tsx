import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { orpc } from "../rpc/client.ts";
import { projectsQuery } from "./projects-query.ts";

// A Project's page, in the frame.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: seeded(seedSidebar),
});

type Canvas = ReturnType<typeof within>;
const names = (main: Canvas, list: string) =>
  within(main.getByRole("list", { name: list }))
    .getAllByRole("link")
    .map((link) => link.textContent);

/** A busy one: its open Workspaces with how each is doing, and every one of its Chats. */
export const Busy = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas }) => {
    const main = within(await canvas.findByRole("main"));
    await expect(
      await main.findByRole("heading", { name: "loom-reimagined", level: 1 }),
    ).toBeVisible();
    await expect(main.getByRole("form", { name: "Start a Chat" })).toBeVisible();
    // In the tree's order.
    await expect(names(main, "Open Workspaces")).toEqual([
      "Add a Linux build",
      "Rewrite the README",
      "Make the app fit a phone",
      "Rename the Chat page",
      "Make the checkout faster when the repository holds thousands of files",
      "Split the server entry",
    ]);
    const rows = within(main.getByRole("list", { name: "Open Workspaces" })).getAllByRole(
      "listitem",
    );
    for (const [at, words] of [
      [0, "Running setup"],
      [1, "Needs you"],
      [2, "Working"],
      [3, "Ready to land"],
      [5, "Setup failed"],
    ] as const) {
      await expect(rows[at]).toHaveTextContent(words);
    }
    await expect(names(main, "Chats")).toEqual(chats.map((chat) => chat.title));
    // Its settings have a place of their own; its files are one press away.
    await expect(main.queryByRole("textbox", { name: "Setup command" })).toBeNull();
    await expect(
      within(canvas.getByRole("banner")).getByRole("link", { name: "Code" }),
    ).toBeVisible();
  },
});

/** Closed Workspaces, folded until asked for: how each ended, and the way to it. */
export const ClosedWorkspaces = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const main = within(await canvas.findByRole("main"));
    const group = await main.findByText("Closed Workspaces");
    await expect(main.getByText("Try a new palette")).not.toBeVisible();
    await userEvent.click(group);
    await expect(names(main, "Closed Workspaces")).toEqual([
      "Fix the flaky test",
      "Try a new palette",
      "Bump Electron",
    ]);
    await expect(main.getByText(/Landed through PR/)).toBeVisible();
  },
});

/** A new one: the message box, and the ways to a first Workspace and a first Page. */
export const New = meta.story({
  ...appAt("/projects/dotfiles"),
  // What New Workspace asks the server for as it opens.
  beforeEach: seeded((queryClient) => {
    const projectId = "dotfiles";
    queryClient.setQueryData(orpc.workspace.baseBranches.queryKey({ input: { projectId } }), {
      default: "main",
      branches: [{ name: "main", remote: true }],
      prefix: null,
    });
    queryClient.setQueryData(
      orpc.workspace.createFrom.queryKey({ input: { projectId, query: "", among: "all" } }),
      { items: [], branches: [], elsewhere: null, githubError: null },
    );
  }),
  play: async ({ canvas, userEvent }) => {
    const main = within(await canvas.findByRole("main"));
    await expect(await main.findByText(/^No chats yet/)).toBeVisible();
    await expect(main.queryByRole("list")).toBeNull();
    await expect(main.getByRole("form", { name: "Start a Chat" })).toBeVisible();
    await expect(main.getByRole("button", { name: "New Page" })).toBeVisible();
    const start = main.getByRole("button", { name: "New Workspace" });
    await userEvent.click(start);
    const dialog = await within(document.body).findByRole("dialog", { name: "New Workspace" });
    await expect(dialog).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  },
});

/** The Project's "…" over its page: its settings, its export, and taking it out of Loom. */
export const ItsMenu = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const bar = within(await canvas.findByRole("banner"));
    await userEvent.click(await bar.findByRole("button", { name: "More for loom-reimagined" }));
    const menu = within(await within(document.body).findByRole("menu"));
    await expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "New Template",
      "Project settings",
      "Export…It has no Pages.",
      "Remove from Loom",
    ]);
    // A line sets sections apart, so none stands over the first.
    await expect(menu.getAllByRole("separator")).toHaveLength(1);
    await expect(menu.getByRole("menuitem", { name: /^Export…/ })).toBe(
      menu.getByRole("separator").previousElementSibling,
    );
  },
});

/** On a phone. */
export const OnAPhone = meta.story({
  ...appAt("/projects/loom"),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("list", { name: "Chats" })).toBeVisible();
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});

/** The Project is removed, on another device say, while its page shows. */
export const RemovedMeanwhile = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, loaded }) => {
    await canvas.findByRole("heading", { name: "loom-reimagined", level: 1 });
    (loaded.queryClient as QueryClient).setQueryData(projectsQuery.queryKey, []);
    await expect(
      await canvas.findByRole("heading", { name: "Nothing here", level: 1 }),
    ).toBeVisible();
    await expect(canvas.getByText("This Project is no longer in Loom.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Favourite" })).toBeNull();
  },
});
