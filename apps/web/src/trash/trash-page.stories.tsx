import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import {
  beansGone,
  coloursGone,
  everything,
  greenhouseGone,
  kitchenGone,
  peasGone,
  seedsGone,
  seedTrash,
  seedTrashWithAProperty,
} from "../../.storybook/trash-data.ts";

const meta = preview.meta({
  ...appAt("/trash"),
  parameters: { ...appAt("/trash").parameters, layout: "fullscreen" },
  beforeEach: seeded(seedTrash(everything)),
});

type Canvas = ReturnType<typeof within>;
const phone = { viewport: { value: "phone" } };
const body = () => within(document.body);
const deleted = async (canvas: Canvas) =>
  within(await canvas.findByRole("list", { name: "Deleted" }));
const rows = (list: Canvas) => list.getAllByRole("listitem");
/** The question an entry's "…" leads to. */
async function askAbout(canvas: Canvas, title: string, click: (on: Element) => Promise<void>) {
  await click((await deleted(canvas)).getByRole("button", { name: `More for ${title}` }));
  await click(await body().findByRole("menuitem", { name: "Delete for good" }));
  return within(await body().findByRole("dialog", { name: `Delete “${title}” for good?` }));
}

/** A Page, a Page with five in it, a Project, and a Page deleted from that before, the newest on top. */
export const Everything = meta.story({
  play: async ({ canvas }) => {
    const list = await deleted(canvas);
    const texts = rows(list).map((row: HTMLElement) => row.textContent);
    await expect(texts[0]).toMatch(
      /^🫘BeansGarden › Beds › Along the fenceToday, .+, by youRestore$/,
    );
    await expect(texts[1]).toMatch(
      /^🏡GreenhouseGarden, with 5 PagesYesterday, .+, by Claude in “.+”Restore$/,
    );
    await expect(texts[2]).toMatch(
      /^KitchenProject, with 2 Pages and 1 chat.*12.*, by youRestore$/,
    );
    await expect(texts[3]).toMatch(/^🎨Colors for the wallsKitchen.*10.*, by youRestore$/);
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await expect(nav.getByRole("link", { name: "Trash" })).toHaveAttribute("aria-current", "page");
    await expect(nav.queryByRole("link", { name: "Kitchen" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Favorite" })).toBeNull();
  },
});

/** Reached from Search: only what holds what was looked for, with the way to the rest. */
export const FoundBySearch = meta.story({
  ...appAt("/trash?find=shelves"),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("Only what has “shelves” in it.")).toBeVisible();
    // The Page that was deleted, though one inside it has that name.
    await expect(rows(await deleted(canvas)).map((row: HTMLElement) => row.textContent)).toEqual([
      expect.stringMatching(/^🏡Greenhouse/),
    ]);
    // It would empty more than what shows.
    await expect(canvas.queryByRole("button", { name: "Empty trash" })).toBeNull();
    await userEvent.click(canvas.getByRole("link", { name: "Show everything" }));
    await waitFor(async () => expect(rows(await deleted(canvas))).toHaveLength(4));
  },
});

/** What Search led to has been restored, or is gone for good. */
export const FoundNoMore = meta.story({
  ...appAt("/trash?find=pergola"),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("Nothing in the Trash has “pergola” in it anymore."),
    ).toBeVisible();
  },
});

export const FoundBySearchOnAPhone = meta.story({
  ...appAt("/trash?find=kitchen"),
  globals: phone,
});

export const OnePage = meta.story({ beforeEach: seeded(seedTrash([beansGone])) });
export const APageWithFiveInIt = meta.story({ beforeEach: seeded(seedTrash([greenhouseGone])) });
export const AProject = meta.story({ beforeEach: seeded(seedTrash([kitchenGone])) });

export const Empty = meta.story({
  beforeEach: seeded(seedTrash([])),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^Nothing in the Trash\./)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Empty trash" })).toBeNull();
  },
});

/** "Delete for good" asks, says what goes too, and that backups keep it. */
export const DeletingAPageForGood = meta.story({
  play: async ({ canvas, userEvent }) => {
    const dialog = await askAbout(canvas, "Greenhouse", userEvent.click);
    await expect(
      dialog.getByText(
        "This also deletes the 5 Pages inside it, with all history. Backups keep it for up to 12 months.",
      ),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus();
  },
});

/** With a Database go the values of a row that was deleted before it, and stays in the Trash. */
export const DeletingADatabaseForGood = meta.story({
  beforeEach: seeded(seedTrash([seedsGone, peasGone])),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askAbout(canvas, "Seeds", userEvent.click);
    await expect(
      dialog.getByText(
        "This also deletes its 2 rows, with all history. A row deleted before it stays in the Trash, without its values. Backups keep it for up to 12 months.",
      ),
    ).toBeVisible();
  },
});

/** Cancel leaves all as it is, and the focus where it was. */
export const NotAfterAll = meta.story({
  play: async ({ canvas, userEvent }) => {
    const dialog = await askAbout(canvas, "Beans", userEvent.click);
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(body().queryByRole("dialog")).toBeNull());
    const list = await deleted(canvas);
    await expect(rows(list)).toHaveLength(4);
    await waitFor(() => expect(list.getByRole("button", { name: "More for Beans" })).toHaveFocus());
  },
});

/** A Project takes what was deleted from it before along, and leaves its files. */
export const DeletingAProjectForGood = meta.story({
  play: async ({ canvas, userEvent }) => {
    const dialog = await askAbout(canvas, "Kitchen", userEvent.click);
    await expect(
      dialog.getByText(
        "This also deletes its 3 Pages and 1 chat, with all history. Its files and branches stay. Backups keep it for up to 12 months.",
      ),
    ).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Delete for good" }));
    await waitFor(() => expect(body().queryByRole("dialog")).toBeNull());
    await expect(rows(await deleted(canvas))).toHaveLength(2);
    await waitFor(() => expect(canvas.getByRole("heading", { name: "Trash" })).toHaveFocus());
  },
});

const emptied = fn();

/** "Empty trash" asks about everything that is there. */
export const EmptyingIt = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Empty trash" }));
    const dialog = within(await body().findByRole("dialog", { name: "Empty the Trash?" }));
    await expect(
      dialog.getByText(
        "This deletes everything in it for good, with all history. The files and branches of its Projects stay. Backups keep it for up to 12 months.",
      ),
    ).toBeVisible();
  },
});

export const Emptied = meta.story({
  beforeEach: seeded((queryClient) => {
    emptied.mockReset();
    emptied.mockImplementation(async (input) => input);
    queryClient.setMutationDefaults(orpc.trash.deleteForGood.mutationKey(), {
      mutationFn: (input) => emptied(input),
    });
    return seedTrash(everything)(queryClient);
  }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Empty trash" }));
    const dialog = within(await body().findByRole("dialog"));
    await userEvent.click(dialog.getByRole("button", { name: "Empty trash" }));
    await expect(await canvas.findByText(/^Nothing in the Trash\./)).toBeVisible();
    await expect(emptied.mock.calls).toEqual([[{ ids: everything.map(({ id }) => id) }]]);
  },
});

/** The server refuses: the dialog says why, and nothing is gone. */
export const Refused = meta.story({
  beforeEach: seeded((queryClient: QueryClient) => {
    queryClient.setMutationDefaults(orpc.trash.deleteForGood.mutationKey(), {
      mutationFn: async () => {
        throw new Error("The Workspace “Fit the sink” is being closed. Try again after that.");
      },
    });
    return seedTrash(everything)(queryClient);
  }),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askAbout(canvas, "Kitchen", userEvent.click);
    await userEvent.click(dialog.getByRole("button", { name: "Delete for good" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("Fit the sink");
  },
});

/** Restored: gone from the list, with a line that says where it is and leads there. */
export const Restored = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click((await deleted(canvas)).getByRole("button", { name: "Restore Beans" }));
    const back = within(await canvas.findByRole("list", { name: "Restored" }));
    await expect(
      await back.findByText("“Beans” is back in Garden › Beds › Along the fence."),
    ).toBeVisible();
    await waitFor(() => expect(back.getByRole("link", { name: "Open" })).toHaveFocus());
    await expect(rows(await deleted(canvas))).toHaveLength(3);
  },
});

/** Its Project was deleted too: that comes back first, and the line says so. */
export const RestoredWithItsProject = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      (await deleted(canvas)).getByRole("button", { name: "Restore Colors for the walls" }),
    );
    await expect(
      await canvas.findByText(
        "“Colors for the walls” is back in Kitchen, and so is the Project “Kitchen”.",
      ),
    ).toBeVisible();
    await expect(rows(await deleted(canvas))).toHaveLength(2);
    const tree = within(canvas.getByRole("list", { name: "Projects" }));
    await expect(tree.getByRole("link", { name: "Kitchen" })).toBeVisible();
  },
});

/** A Property says which Database it was of and how many values it had. */
export const AProperty = meta.story({
  beforeEach: seeded(seedTrashWithAProperty),
  play: async ({ canvas, userEvent }) => {
    const [, second] = rows(await deleted(canvas));
    await expect(second).toHaveTextContent(
      /^TakesProperty of Jobs in the garden, with 9 values.+, by youRestore$/,
    );
    const dialog = await askAbout(canvas, "Takes", userEvent.click);
    await expect(
      dialog.getByText("This also deletes its 9 values. Backups keep it for up to 12 months."),
    ).toBeVisible();
  },
});

/** It is back in its Database, and "Open" leads there. */
export const APropertyRestored = meta.story({
  beforeEach: seeded(seedTrashWithAProperty),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click((await deleted(canvas)).getByRole("button", { name: "Restore Takes" }));
    const back = within(await canvas.findByRole("list", { name: "Restored" }));
    await expect(await back.findByText(/^“Takes” is back in .*Jobs in the garden/)).toBeVisible();
    await expect(back.getByRole("link", { name: "Open" })).toBeVisible();
    await expect(rows(await deleted(canvas))).toHaveLength(2);
  },
});

/** What Undo took back of an import is one entry, however many rows it made. */
export const ManyRows = meta.story({
  beforeEach: seeded(seedTrashWithAProperty),
  play: async ({ canvas, userEvent }) => {
    const [first] = rows(await deleted(canvas));
    await expect(first).toHaveTextContent(
      /^48 rowsRows of Jobs in the garden, with 1 Page.+, by youRestore$/,
    );
    const dialog = await askAbout(canvas, "48 rows", userEvent.click);
    await expect(
      dialog.getByText(
        "This also deletes the 1 Page inside them, with all history. Backups keep it for up to 12 months.",
      ),
    ).toBeVisible();
  },
});

export const ManyRowsRestored = meta.story({
  beforeEach: seeded(seedTrashWithAProperty),
  play: async ({ canvas, userEvent }) => {
    const list = await deleted(canvas);
    await userEvent.click(list.getByRole("button", { name: "Restore 48 rows" }));
    const back = within(await canvas.findByRole("list", { name: "Restored" }));
    await expect(await back.findByText("48 rows are back in Jobs in the garden.")).toBeVisible();
    await expect(back.getByRole("link", { name: "Open" })).toBeVisible();
  },
});

export const APropertyOnAPhone = meta.story({
  beforeEach: seeded(seedTrashWithAProperty),
  globals: phone,
});

export const OnAPhone = meta.story({
  globals: phone,
  play: async ({ canvas, canvasElement }) => {
    await expect(rows(await deleted(canvas))).toHaveLength(4);
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});

export const RestoredOnAPhone = meta.story({
  beforeEach: seeded(seedTrash([kitchenGone, coloursGone])),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      (await deleted(canvas)).getByRole("button", { name: "Restore Colors for the walls" }),
    );
    await expect(await canvas.findByText(/and so is the Project “Kitchen”\.$/)).toBeVisible();
    await expect(await canvas.findByText(/^Nothing in the Trash\./)).toBeVisible();
  },
});

export const AskedOnAPhone = meta.story({
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await askAbout(canvas, "Kitchen", userEvent.click);
  },
});

const german = { language: "de-DE" };

/** The same in German: each sentence in its own order. Days follow with the formats. */
export const InGerman = meta.story({
  globals: german,
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByRole("heading", { name: "Papierkorb" })).toBeVisible();
    const list = within(await canvas.findByRole("list", { name: "Gelöscht" }));
    const texts = rows(list).map((row: HTMLElement) => row.textContent);
    await expect(texts[0]).toMatch(/^🫘Beans.+, von dirWiederherstellen$/);
    await expect(texts[1]).toMatch(/^🏡GreenhouseGarden, mit 5 Seiten.+, von Claude in „.+“/);
    await userEvent.click(list.getByRole("button", { name: "Mehr für Greenhouse" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Endgültig löschen" }));
    await expect(
      await body().findByRole("dialog", { name: "„Greenhouse“ endgültig löschen?" }),
    ).toHaveAccessibleDescription(
      "Auch die 5 Seiten darin und der ganze Verlauf werden gelöscht. In Backups bleibt es bis zu 12 Monate erhalten.",
    );
  },
});

/** Its longer words on the phone. */
export const InGermanOnAPhone = meta.story({
  globals: { ...phone, ...german },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const list = within(await canvas.findByRole("list", { name: "Gelöscht" }));
    await userEvent.click(list.getByRole("button", { name: "Beans wiederherstellen" }));
    await expect(
      await canvas.findByText("„Beans“ ist wieder in Garden › Beds › Along the fence."),
    ).toBeVisible();
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});
