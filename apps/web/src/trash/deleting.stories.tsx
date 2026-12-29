import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import { beds, seedTrash, tools } from "../../.storybook/trash-data.ts";

// "Delete" on a Page, at once and with Undo, and taking a Project out of Loom.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: seeded(seedTrash([])),
});

type Canvas = ReturnType<typeof within>;
type Click = (on: Element) => Promise<void>;
const phone = { viewport: { value: "phone" } };
const body = () => within(document.body);
const tree = async (canvas: Canvas) =>
  within(await canvas.findByRole("list", { name: "Projects" }));

/** A line at the edge fades in. */
const shows = async (found: Promise<HTMLElement>) => {
  const element = await found;
  await waitFor(() => expect(element).toBeVisible());
};

async function pickInRow(nav: Canvas, click: Click, row: string, item: string) {
  nav.getByRole("link", { name: row }).focus();
  await click(nav.getByRole("button", { name: `${row} actions` }));
  const menu = within(await body().findByRole("menu"));
  const offered = menu.getAllByRole("menuitem").map((each) => each.textContent);
  await expect(offered).toEqual([...new Set(offered)]);
  await click(menu.getByRole("menuitem", { name: item }));
}

/** From its row: gone at once with all in it, a line offers Undo, and the focus stays in the tree. */
export const APageDeleted = meta.story({
  ...appAt(`/pages/${tools.id}`),
  play: async ({ canvas, userEvent }) => {
    const nav = await tree(canvas);
    await pickInRow(nav, userEvent.click, "Beds", "Delete");
    await waitFor(() => expect(nav.queryByRole("link", { name: "Beds" })).toBeNull());
    await shows(body().findByText("Deleted “Beds”"));
    await shows(body().findByText("It's in the Trash, with the Page inside it."));
    await shows(body().findByRole("button", { name: "Undo" }));
    await expect(body().queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(nav.getByRole("link", { name: "Tools to buy" })).toHaveFocus());
  },
});

/** "Delete" is a plain item, set apart: nothing is lost by it. */
export const ItsMenu = meta.story({
  ...appAt(`/pages/${beds.id}`),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^More for/ }));
    const item = await body().findByRole("menuitem", { name: "Delete" });
    await expect(item).toHaveAttribute("data-variant", "default");
  },
});

/** The Page that shows, from its own "…": its address says where it is now. Undo opens it again. */
export const Undone = meta.story({
  ...appAt(`/pages/${beds.id}`),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^More for/ }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await expect(await canvas.findByText(/^In the Trash since today/)).toBeVisible();
    await userEvent.click(await body().findByRole("button", { name: "Undo" }));
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toBeVisible();
    const nav = await tree(canvas);
    await expect(nav.getByRole("button", { name: "Unfold Beds" })).toBeVisible();
  },
});

/** The server refuses: the Page is back, and a line says why. */
export const Refused = meta.story({
  ...appAt(`/pages/${tools.id}`),
  beforeEach: seeded((queryClient) =>
    queryClient.setMutationDefaults(orpc.page.remove.mutationKey(), {
      mutationFn: async () => {
        throw new Error("The database is locked.");
      },
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    const nav = await tree(canvas);
    await pickInRow(nav, userEvent.click, "Beds", "Delete");
    await shows(body().findByText("Couldn't delete “Beds”"));
    await expect(body().getByText("The database is locked.")).toBeVisible();
    await expect(nav.getByRole("link", { name: "Beds" })).toBeVisible();
  },
});

export const DeletedOnAPhone = meta.story({
  ...appAt(`/pages/${beds.id}`),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^More for/ }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await shows(body().findByRole("button", { name: "Undo" }));
  },
});

/** Before a Project with Pages leaves Loom: how many go along. */
export const RemovingAProject = meta.story({
  ...appAt("/projects/garden"),
  play: async ({ canvas, userEvent }) => {
    await pickInRow(await tree(canvas), userEvent.click, "Garden", "Remove from Loom…");
    const dialog = within(await body().findByRole("dialog", { name: "Remove Garden from Loom?" }));
    await expect(
      dialog.getByText("It goes to the Trash with its 3 Pages, and can be restored from there."),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus();
  },
});

/** Undo puts it back in its place in the tree, with its Pages. */
export const AProjectRemoved = meta.story({
  ...appAt("/projects/garden"),
  play: async ({ canvas, userEvent }) => {
    const nav = await tree(canvas);
    await pickInRow(nav, userEvent.click, "Garden", "Remove from Loom…");
    await userEvent.click(await body().findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(nav.queryByRole("link", { name: "Garden" })).toBeNull());
    await expect(await canvas.findByText(/^In the Trash since today/)).toBeVisible();
    await userEvent.click(await body().findByRole("button", { name: "Undo" }));
    await expect(await nav.findByRole("link", { name: "Garden" })).toBeVisible();
    await expect(nav.getAllByRole("link")[0]).toHaveAccessibleName("Garden");
    await expect(nav.getByRole("link", { name: "Beds" })).toBeVisible();
  },
});

const removed = fn();

/** One without Pages goes at once, with Undo. */
export const AProjectWithoutPages = meta.story({
  ...appAt("/"),
  beforeEach: seeded((queryClient) => {
    removed.mockReset();
    removed.mockImplementation(async (input) => input);
    queryClient.setMutationDefaults(orpc.project.remove.mutationKey(), {
      mutationFn: (input) => removed(input),
    });
  }),
  play: async ({ canvas, userEvent }) => {
    const nav = await tree(canvas);
    await pickInRow(nav, userEvent.click, "loom-docs", "Remove from Loom");
    await shows(body().findByText("Removed loom-docs"));
    await shows(body().findByText("It's in the Trash. Its files are untouched."));
    await expect(removed.mock.calls).toEqual([[{ id: "docs" }]]);
  },
});

export const RemovingAProjectOnAPhone = meta.story({
  ...appAt("/projects/garden"),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for Garden" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Remove from Loom…" }));
    await shows(body().findByRole("dialog"));
  },
});
