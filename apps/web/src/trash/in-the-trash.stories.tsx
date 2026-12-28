import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { pagesQuery } from "../pages/pages-query.ts";
import { deletePage } from "./deleting.ts";
import {
  beansGone,
  beds,
  coloursGone,
  everything,
  greenhouse,
  kitchenChat,
  seedTrash,
  shelves,
} from "../../.storybook/trash-data.ts";

// The address of something in the Trash.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: seeded(seedTrash(everything)),
});

type Canvas = ReturnType<typeof within>;
const heading = (canvas: Canvas, name: string) => canvas.findByRole("heading", { level: 1, name });
const way = (canvas: Canvas) => canvas.getByRole("navigation", { name: "Breadcrumb" });

/** It says since when and by whom; the way over it starts at the Trash. */
export const APage = meta.story({
  ...appAt(`/pages/${greenhouse.id}`),
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "Greenhouse")).toBeVisible();
    await expect(
      canvas.getByText(
        /^In the Trash since yesterday, .+, deleted by Claude in “.+”, with 5 Pages\.$/,
      ),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Restore" })).toBeVisible();
    await expect(way(canvas)).toHaveTextContent("Trash/🏡 Greenhouse");
    await expect(within(way(canvas)).getByRole("link", { name: "Trash" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Favourite" })).toBeNull();
  },
});

/** One that went along with the Page it is in: Restore brings that back, with all in it. */
export const APageThatWentWithAnother = meta.story({
  ...appAt(`/pages/${shelves.id}`),
  play: async ({ canvas }) => {
    await heading(canvas, "Shelves");
    await expect(canvas.getByText(/^It went with “Greenhouse”\. In the Trash since/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Restore “Greenhouse”" })).toBeVisible();
  },
});

export const RestoredWithAnother = meta.story({
  ...appAt(`/pages/${shelves.id}`),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Restore “Greenhouse”" }));
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toBeVisible();
    await expect(way(canvas)).toHaveTextContent("Garden/🏡 Greenhouse/Shelves");
  },
});

/** Its Project is in the Trash too, and comes back with it. */
export const APageOfADeletedProject = meta.story({
  ...appAt(`/pages/${coloursGone.id}`),
  play: async ({ canvas }) => {
    await heading(canvas, "Colours for the walls");
    await expect(canvas.getByText(/Its Project “Kitchen” comes back with it\.$/)).toBeVisible();
  },
});

/** Once it is restored, a line says that its Project is back too. */
export const RestoredWithItsProject = meta.story({
  ...appAt(`/pages/${coloursGone.id}`),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Restore" }));
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toBeVisible();
    const line = await within(document.body).findByText(
      "“Colours for the walls” is back in Kitchen, and so is the Project “Kitchen”.",
    );
    await waitFor(() => expect(line).toBeVisible());
  },
});

export const AProject = meta.story({
  ...appAt("/projects/kitchen"),
  play: async ({ canvas }) => {
    await heading(canvas, "Kitchen");
    await expect(
      canvas.getByText(/^In the Trash since .+, deleted by you, with 2 Pages and 1 chat\.$/),
    ).toBeVisible();
    await expect(way(canvas)).toHaveTextContent("Trash/Kitchen");
  },
});

export const AProjectRestored = meta.story({
  ...appAt("/projects/kitchen"),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Restore" }));
    await expect(await canvas.findByRole("form", { name: "Start a Chat" })).toBeVisible();
    await expect(way(canvas)).toHaveTextContent(/^Kitchen$/);
  },
});

/** Every address of it leads there, also one that needs its repository. */
export const AChatOfADeletedProject = meta.story({
  ...appAt(`/projects/kitchen/chats/${kitchenChat.id}`),
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "Kitchen")).toBeVisible();
  },
});
export const TheCodeOfADeletedProject = meta.story({
  ...appAt("/projects/kitchen/code"),
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "Kitchen")).toBeVisible();
  },
});

/** Deleted while it shows, on another device say: the focus goes to the name, not nowhere. */
export const DeletedMeanwhile = meta.story({
  ...appAt(`/pages/${beds.id}`),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await canvas.findByRole("textbox", { name: "Page title" }));
    const queryClient = loaded.queryClient as QueryClient;
    const page = queryClient.getQueryData(pagesQuery.queryKey)!.find(({ id }) => id === beds.id)!;
    await deletePage(queryClient, page);
    // Until then the Page's own title has that name.
    await canvas.findByText(/^In the Trash since today/);
    const name = await heading(canvas, "Beds");
    await waitFor(() => expect(name).toHaveFocus());
  },
});

export const OnAPhone = meta.story({
  ...appAt(`/pages/${beansGone.id}`),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Restore" })).toBeVisible();
  },
});
