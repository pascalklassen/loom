import type { Page, Settings } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, waitFor, within } from "storybook/test";
import { appAt, cornerMore, seeded } from "../../.storybook/app-at.ts";
import { inTheMorning } from "../../.storybook/clock.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { drag, pointer, whileHeld } from "../../.storybook/pointer.ts";
import preview from "../../.storybook/preview.tsx";
import { gardenFirst, ids, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { settingsQuery } from "../settings/settings-query.ts";
import { useRecent } from "../shell/recent-things.ts";
import { step } from "../shell/trail.ts";
import {
  docOf,
  line,
  samplePage,
  SamplePageServer,
  type SamplePageServers,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Pages inside Pages: in the tree, on the way in the top bar, moved about, with an
// icon of their own, and what a Page says at its end.

const id = (last: number) => `9b000000-0000-4000-8000-00000000000${last}`;
const beds = samplePage(id(1), "Beds", 30, { projectId: "garden", icon: "🌱" });
const fence = samplePage(id(2), "Along the fence", 29, { projectId: "garden", parentId: beds.id });
const beans = samplePage(id(3), "Beans", 28, {
  projectId: "garden",
  parentId: fence.id,
  icon: "🫘",
});
const peas = samplePage(id(4), "Peas", 29, { projectId: "garden", parentId: fence.id });
const path = samplePage(id(5), "By the path", 31, { projectId: "garden", parentId: beds.id });
const tools = samplePage(id(6), "Tools to buy", 40, { projectId: "garden", icon: "🧰" });
const plants = samplePage(id(7), "Plants from last year", 50, { projectId: "garden" });
const palette = samplePage(id(8), "Colors that were tried", 60, {
  workspaceId: ids.closed,
  icon: "🎨",
});
const pages: Page[] = [beds, fence, beans, peas, path, tools, plants, palette];

const seedPages = (queryClient: QueryClient) => {
  const undo = seedSidebar(queryClient);
  queryClient.setQueryData(projectsQuery.queryKey, gardenFirst);
  queryClient.setQueryData(pagesQuery.queryKey, pages);
  return undo;
};

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: ({ loaded }) => {
    const servers = loaded.pageServers as SamplePageServers;
    for (const page of pages) {
      servers.put(
        page.id,
        new SamplePageServer(page.title, docOf(line("Sow in April, once the soil is warm."))),
      );
    }
    return seeded(seedPages)({ loaded });
  },
});

type Canvas = ReturnType<typeof within>;
const at = (page: Page) => appAt(`/pages/${page.id}`);
const phone = { viewport: { value: "phone" } };
const body = () => within(document.body);
const tree = async (canvas: Canvas) =>
  within(await canvas.findByRole("list", { name: "Projects" }));
const rowOf = (nav: Canvas, title: string) => nav.getByRole("link", { name: title });
/** What is directly in a row, by title. */
const inside = (nav: Canvas, title: string) =>
  [...nav.getByRole("list", { name: `In ${title}` }).children].map(
    (row) => row.querySelector("a")!.title,
  );
const way = (canvas: Canvas) => canvas.getByRole("navigation", { name: "Breadcrumb" });
const changes = (queryClient: QueryClient, change: Partial<Settings>) =>
  queryClient.setQueryData<Settings>(settingsQuery.queryKey, (now) => ({ ...now!, ...change }));

/** Three levels: each Page under the one it is in, and the way to it over the page. */
export const ThreeLevels = meta.story({
  ...at(beans),
  play: async ({ canvas }) => {
    const nav = await tree(canvas);
    await waitFor(() => expect(rowOf(nav, "Beans")).toHaveAttribute("aria-current", "page"));
    await expect(inside(nav, "Garden")).toEqual(["Beds", "Tools to buy", "Plants from last year"]);
    await expect(inside(nav, "Beds")).toEqual(["Along the fence", "By the path"]);
    await expect(inside(nav, "Along the fence")).toEqual(["Beans", "Peas"]);
    // Its icon stands before its name, here and in the row.
    await expect(way(canvas)).toHaveTextContent("Garden/🌱 Beds/Along the fence/🫘 Beans");
    await expect(rowOf(nav, "Beans")).toHaveTextContent("🫘Beans");
    await expect(within(way(canvas)).getByRole("link", { name: "Along the fence" })).toBeVisible();
  },
});

/** "+" on a Page's row makes one inside it, on top. */
export const MadeInsideAPage = meta.story({
  ...at(beds),
  play: async ({ canvas, userEvent }) => {
    const nav = await tree(canvas);
    rowOf(nav, "Beds").focus();
    await userEvent.click(nav.getByRole("button", { name: "New in Beds" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "New Page" }));
    // The one it was made from stays until it can be drawn.
    await waitFor(() => expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveFocus());
    await expect(way(canvas)).toHaveTextContent("Garden/🌱 Beds/Untitled");
    await expect(inside(nav, "Beds")).toEqual(["Untitled", "Along the fence", "By the path"]);
  },
});

/** Where on a row the pointer is, from its top (0) to its bottom (1). */
const onRow = (row: HTMLElement, down: number) => {
  const { left, top, height } = row.getBoundingClientRect();
  return { clientX: left + 20, clientY: top + height * down };
};
/** Drags a row over another, and lets it go there unless told to `hold` it. */
function dragRow(nav: Canvas, from: string, onto: string, down: number, hold = false) {
  const [dragged, target] = [rowOf(nav, from).parentElement!, rowOf(nav, onto).parentElement!];
  drag(dragged, target, onRow(target, down));
  if (!hold) pointer("pointerup", target, onRow(target, down));
}

const draggingBetweenTwo = at(beans);
/** A Page dragged between two rows: a line shows where it lands. */
export const DraggingBetweenTwo = meta.story({
  ...draggingBetweenTwo,
  parameters: { ...draggingBetweenTwo.parameters, ...whileHeld },
  play: async ({ canvas }) => {
    const nav = await tree(canvas);
    await waitFor(() => expect(rowOf(nav, "Peas")).toBeVisible());
    dragRow(nav, "Plants from last year", "Peas", 0.1, true);
    const peasRow = rowOf(nav, "Peas").closest("li")!;
    await waitFor(() =>
      expect(
        Math.abs(
          peasRow.firstElementChild!.getBoundingClientRect().top -
            peasRow.getBoundingClientRect().top,
        ),
      ).toBeLessThan(4),
    );
  },
});

const draggingOntoOne = at(beans);
/** Dragged onto one: that row is filled in blue, since the Page goes into it. */
export const DraggingOntoOne = meta.story({
  ...draggingOntoOne,
  parameters: { ...draggingOntoOne.parameters, ...whileHeld },
  play: async ({ canvas }) => {
    const nav = await tree(canvas);
    dragRow(nav, "Plants from last year", "Tools to buy", 0.5, true);
    const row = rowOf(nav, "Tools to buy").parentElement!;
    await waitFor(() => expect(row).toHaveAttribute("data-drop-into"));
    // Over what takes no Page, nothing shows.
    const code = nav.getAllByRole("link", { name: "Code" })[0]!;
    pointer("pointermove", code, onRow(code, 0.5));
    await waitFor(() => expect(row).not.toHaveAttribute("data-drop-into"));
    pointer("pointermove", row, onRow(row, 0.5));
    // Near its lower edge the sidebar scrolled, by as much as there was time for.
    canvas.getByRole("list", { name: "Projects" }).parentElement!.scrollTop = 0;
    pointer("pointermove", row, onRow(row, 0.5));
    await waitFor(() => expect(row).toHaveAttribute("data-drop-into"));
  },
});

/** Dropped: beside a row, onto one, and onto a Project. What is inside goes along. */
export const Dropped = meta.story({
  ...at(beans),
  play: async ({ canvas }) => {
    const nav = await tree(canvas);
    await waitFor(() => expect(rowOf(nav, "Peas")).toBeVisible());
    // A finished drag shows at once, before the server has answered.
    dragRow(nav, "Plants from last year", "Peas", 0.1);
    await waitFor(() =>
      expect(inside(nav, "Along the fence")).toEqual(["Beans", "Plants from last year", "Peas"]),
    );
    // Not into itself, nor into what is in it.
    dragRow(nav, "Beds", "Along the fence", 0.5);
    dragRow(nav, "Beds", "Beans", 0.9);
    await expect(inside(nav, "Garden")).toEqual(["Beds", "Tools to buy"]);
    // The lower edge of an unfolded row leads into it: what follows it is in it.
    dragRow(nav, "Tools to buy", "Along the fence", 0.9);
    await waitFor(() => expect(inside(nav, "Along the fence")[0]).toBe("Tools to buy"));
    dragRow(nav, "Along the fence", "loom-docs", 0.5);
    await waitFor(() => expect(inside(nav, "loom-docs")).toContain("Along the fence"));
    await expect(inside(nav, "Along the fence")).toHaveLength(4);
    await expect(way(canvas)).toHaveTextContent("loom-docs/Along the fence/🫘 Beans");
  },
});

/** From the keyboard: up and down among its like, and to another place. */
export const FromTheKeyboard = meta.story({
  ...at(beds),
  play: async ({ canvas, userEvent }) => {
    const nav = await tree(canvas);
    rowOf(nav, "Beds").focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{ArrowDown}{ArrowUp}{/Alt}");
    await waitFor(() =>
      expect(inside(nav, "Garden")).toEqual(["Tools to buy", "Beds", "Plants from last year"]),
    );
    await expect(rowOf(nav, "Beds")).toHaveFocus();
    await userEvent.keyboard("{Alt>}{Shift>}m{/Shift}{/Alt}");
    await body().findByRole("dialog", { name: "Move “Beds” to…" });
    await userEvent.keyboard("tools{Enter}");
    await waitFor(() => expect(inside(nav, "Tools to buy")).toEqual(["Beds"]));
    // The focus is on its row, in its new place.
    await waitFor(() => expect(rowOf(nav, "Beds")).toHaveFocus());
  },
});

async function askWhere(canvas: Canvas, userEvent: { click: (at: Element) => Promise<void> }) {
  await userEvent.click(await cornerMore(canvas));
  await userEvent.click(await body().findByRole("menuitem", { name: /^Move to…/ }));
  return within(await body().findByRole("dialog", { name: /^Move “/ }));
}
const placesIn = (dialog: Canvas) =>
  dialog.getAllByRole("option").map((option: HTMLElement) => option.textContent);

/** "Move to…": every place, its own Project's first, but not itself and what is in it. */
export const MoveTo = meta.story({
  ...at(fence),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askWhere(canvas, userEvent);
    await expect(placesIn(dialog).slice(0, 5)).toEqual([
      "Garden",
      "🌱BedsIt's here now",
      "By the pathGarden › Beds",
      "🧰Tools to buyGarden",
      "Plants from last yearGarden",
    ]);
    // Neither what is in it, nor what is closed.
    await expect(dialog.queryByRole("option", { name: /Beans/ })).toBeNull();
    await expect(dialog.queryByRole("option", { name: /Try a new palette/ })).toBeNull();
    await expect(dialog.getByRole("option", { name: /^Rewrite the README/ })).toBeInTheDocument();
  },
});

/** Its search finds a place by its name and by what it is in. */
export const MoveToFound = meta.story({
  ...at(fence),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askWhere(canvas, userEvent);
    await userEvent.type(dialog.getByRole("combobox"), "beds");
    await expect(placesIn(dialog)).toEqual(["🌱BedsIt's here now", "By the pathGarden › Beds"]);
    await userEvent.clear(dialog.getByRole("combobox"));
    await userEvent.type(dialog.getByRole("combobox"), "readme");
    await expect(placesIn(dialog)).toEqual(["Rewrite the READMEloom-reimagined"]);
  },
});

/** A place is found without its accents, as in Search. */
export const MoveToFoundWithoutItsAccent = meta.story({
  ...at(fence),
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(pagesQuery.queryKey, [
      ...pages,
      samplePage(id(9), "Café", 20, { projectId: "garden" }),
    ]),
  ),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askWhere(canvas, userEvent);
    await userEvent.type(dialog.getByRole("combobox"), "cafe");
    await expect(placesIn(dialog)).toEqual(["CaféGarden"]);
  },
});

/** Picked: the Page is there, with everything in it. */
export const MovedToAWorkspace = meta.story({
  ...at(fence),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askWhere(canvas, userEvent);
    await userEvent.type(dialog.getByRole("combobox"), "readme{Enter}");
    await waitFor(() =>
      expect(way(canvas)).toHaveTextContent("loom-reimagined/Rewrite the README/Along the fence"),
    );
    const nav = await tree(canvas);
    await expect(inside(nav, "Rewrite the README")[0]).toBe("Along the fence");
    await userEvent.click(nav.getByRole("button", { name: "Unfold Along the fence" }));
    await expect(inside(nav, "Along the fence")).toEqual(["Beans", "Peas"]);
  },
});

/** No place has that name. */
export const MoveToNone = meta.story({
  ...at(fence),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askWhere(canvas, userEvent);
    await userEvent.type(dialog.getByRole("combobox"), "greenhouse");
    await expect(await dialog.findByText("No place by that name.")).toBeVisible();
  },
});

/** "Move to…" on a phone, where nothing is dragged. */
export const MoveToOnAPhone = meta.story({
  ...at(fence),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const dialog = await askWhere(canvas, userEvent);
    await expect(dialog.getByRole("option", { name: /^Garden/ })).toBeVisible();
  },
});

/** The server wouldn't have it: the Page is back where it was, and the person is told. */
export const CouldntBeMoved = meta.story({
  ...at(beds),
  beforeEach: seeded((queryClient) =>
    queryClient.setMutationDefaults(orpc.page.move.mutationKey(), {
      mutationFn: () => Promise.reject(new Error("The disk is full.")),
    }),
  ),
  play: async ({ canvas }) => {
    const nav = await tree(canvas);
    dragRow(nav, "Beds", "Tools to buy", 0.5);
    const told = await body().findByText("Couldn't move the Page");
    await waitFor(() => expect(told).toBeVisible());
    await expect(body().getByText("The disk is full.")).toBeVisible();
    await expect(inside(nav, "Garden")).toEqual(["Beds", "Tools to buy", "Plants from last year"]);
    await waitFor(() => expect(rowOf(nav, "Beds").parentElement).not.toHaveAttribute("data-faint"));
  },
});

const iconOf = (canvas: Canvas) => canvas.findByRole("button", { name: "Change the icon" });
const openPanel = async (canvas: Canvas, userEvent: { click: (at: Element) => Promise<void> }) => {
  await userEvent.click(await iconOf(canvas));
  return within(await body().findByRole("dialog", { name: "Pick an icon" }));
};

/** The panel on a Page without an icon: there is nothing to remove. */
export const TheIconPanel = meta.story({
  ...at(plants),
  play: async ({ canvas, userEvent }) => {
    await expect((await iconOf(canvas)).querySelector("svg")).toBeVisible();
    const panel = await openPanel(canvas, userEvent);
    await waitFor(() => expect(panel.getByRole("textbox", { name: "Search icons" })).toHaveFocus());
    await expect(panel.queryByRole("button", { name: "Remove" })).toBeNull();
  },
});

/** An icon found by its name and picked: the tree, the top bar and the page show it. */
export const AnIconPicked = meta.story({
  ...at(plants),
  play: async ({ canvas, userEvent }) => {
    await openPanel(canvas, userEvent);
    await userEvent.keyboard("tulip{ArrowDown}{Enter}");
    await waitFor(() => expect(body().queryByRole("dialog")).toBeNull());
    await expect(await iconOf(canvas)).toHaveTextContent("🌷");
    await waitFor(async () => expect(await iconOf(canvas)).toHaveFocus());
    await expect(way(canvas)).toHaveTextContent("Garden/🌷 Plants from last year");
    await expect(rowOf(await tree(canvas), "Plants from last year")).toHaveTextContent("🌷");
  },
});

/** Searched for, with one to remove. */
export const TheIconPanelSearched = meta.story({
  ...at(beds),
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent);
    await userEvent.keyboard("tree");
    const found = within(panel.getByRole("group", { name: "Emoji" })).getAllByRole("button");
    await expect(found.map((each) => each.textContent)).toEqual(["🌳", "🌲", "🌴"]);
    await expect(panel.getByRole("button", { name: "Remove" })).toBeVisible();
  },
});

/** No emoji by that name. */
export const TheIconPanelWithNone = meta.story({
  ...at(beds),
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent);
    await userEvent.keyboard("zeppelin");
    await expect(panel.getByText("No icon by that name.")).toBeVisible();
  },
});

/** Removed: the plain sign is back. */
export const AnIconRemoved = meta.story({
  ...at(beds),
  play: async ({ canvas, userEvent }) => {
    await expect(await iconOf(canvas)).toHaveTextContent("🌱");
    const panel = await openPanel(canvas, userEvent);
    await userEvent.click(panel.getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect((await iconOf(canvas)).querySelector("svg")).toBeVisible());
    await expect(way(canvas)).toHaveTextContent("Garden/Beds");
  },
});

/** The panel on a phone. */
export const TheIconPanelOnAPhone = meta.story({
  ...at(beds),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent);
    await expect(panel.getByRole("button", { name: "Remove" })).toBeVisible();
  },
});

/** At the very end, folded shut: what is inside. */
export const TheEndOfAPage = meta.story({
  ...at(fence),
  play: async ({ canvas }) => {
    await canvas.findByRole("textbox", { name: "Text" });
    await expect(canvas.getByText("2 Pages inside")).toBeVisible();
    await expect(canvas.getByRole("list", { name: "2 Pages inside" })).not.toBeVisible();
  },
});

/** Folded open: each of them, in the tree's order, a link. */
export const TheEndOfAPageOpen = meta.story({
  ...at(fence),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText("2 Pages inside"));
    const list = within(canvas.getByRole("list", { name: "2 Pages inside" }));
    await expect(list.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "🫘Beans",
      "Peas",
    ]);
  },
});

/** The same on a phone, where "…" makes a Page inside. */
export const TheEndOfAPageOnAPhone = meta.story({
  ...at(fence),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText("2 Pages inside"));
    await userEvent.click(await cornerMore(canvas));
    await expect(await body().findByRole("menuitem", { name: "New Page inside" })).toBeVisible();
  },
});

/** A closed Workspace's Page: still there, though it has no row, with the way to the Project. */
export const InAClosedWorkspace = meta.story({
  ...at(palette),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByRole("textbox", { name: "Text" })).toHaveTextContent(/^Sow/);
    await expect(
      canvas.getByText("This Page is in “Try a new palette”, a Workspace that is closed."),
    ).toBeVisible();
    // The nearest row above it is the Project's.
    const nav = await tree(canvas);
    await expect(rowOf(nav, "loom-reimagined")).toHaveAttribute("aria-current", "true");
    await userEvent.click(await cornerMore(canvas));
    await expect(await body().findByRole("menuitem", { name: /^New Page inside/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await userEvent.keyboard("{Escape}");
  },
});

/** Moved to the Project, it has a row again. */
export const OutOfAClosedWorkspace = meta.story({
  ...at(palette),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Move to loom-reimagined" }));
    await waitFor(() => expect(canvas.queryByText(/a Workspace that is closed/)).toBeNull());
    const nav = await tree(canvas);
    await expect(rowOf(nav, palette.title)).toHaveAttribute("aria-current", "page");
    await expect(way(canvas)).toHaveTextContent("loom-reimagined/🎨 Colors that were tried");
  },
});

/** A closed Workspace's Page on a phone. */
export const InAClosedWorkspaceOnAPhone = meta.story({
  ...at(palette),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("button", { name: "Move to loom-reimagined" }),
    ).toBeVisible();
  },
});

/** The star makes a Page a favourite, listed with its icon. */
export const AFavourite = meta.story({
  ...at(beans),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Favorite" }));
    const list = within(await canvas.findByRole("list", { name: "Favorites" }));
    await expect(list.getByRole("link", { name: "Beans" })).toHaveTextContent("🫘Beans");
    fireEvent.contextMenu(list.getByRole("link", { name: "Beans" }));
    await expect(await body().findByRole("menuitem", { name: "Move to…" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
  },
});

/** On Home, among the recent things: its icon, its name, and what it is in. */
export const AmongTheRecentThings = meta.story({
  ...appAt("/"),
  beforeEach: [
    inTheMorning,
    seeded((queryClient) => {
      changes(queryClient, { favourites: [step.page(beans.id)] });
      useRecent.setState({ keys: [beans, plants].map((page) => step.page(page.id)) });
    }),
  ],
  play: async ({ canvas }) => {
    const recent = within(await canvas.findByRole("list", { name: "Recent" }));
    await expect(recent.getAllByRole("listitem").map((card) => card.textContent)).toEqual([
      "🫘BeansGarden › Beds › Along the fence",
      "Plants from last yearGarden",
    ]);
  },
});

/** In German the icons are found by German words. */
export const TheIconPanelInGerman = meta.story({
  ...at(beds),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Symbol ändern" }));
    const panel = within(await body().findByRole("dialog", { name: "Symbol auswählen" }));
    await userEvent.keyboard("baum");
    const found = within(panel.getByRole("group", { name: "Emojis" })).getAllByRole("button");
    await expect(found.map((each) => each.textContent)).toEqual(["🌳", "🌲"]);
  },
});
