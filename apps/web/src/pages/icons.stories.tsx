import { optionColours, type Page } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { gardenFirst, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { callout, docOf, line, samplePage, SamplePageServer } from "./page-samples.ts";
import type { SamplePageServers } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Loom's own icons, which a Page and a callout can have in place of an emoji: how they are
// picked and colored, and how they stand wherever an emoji does. The panel's emoji are in
// pages-in-pages.stories.tsx.

const id = (last: number) => `9c000000-0000-4000-8000-00000000000${last}`;
const garden = { projectId: "garden" };
const plain = samplePage(id(1), "Plan for the spring", 30, garden);
const beds = samplePage(id(2), "Beds", 31, { ...garden, icon: ":psychiatry/green:" });
const tools = samplePage(id(3), "Tools to buy", 40, { ...garden, icon: ":home_repair_service:" });
const bills = samplePage(id(4), "Bills", 50, { ...garden, icon: ":receipt/orange:" });
const trip = samplePage(id(5), "Garden show", 60, { ...garden, icon: "🌷" });
const covered = samplePage(id(6), "By the pond", 70, {
  ...garden,
  icon: ":set_meal/blue:",
  style: {
    cover: {
      of: { type: "gradient", colours: ["#2f7f86", "#a9d6c9"], angle: 90 },
      height: "low",
      at: 50,
    },
  },
});
const later = samplePage(id(7), "From a newer Loom", 80, { ...garden, icon: ":hologram/red:" });
// From when Loom had Lucide's icons: this one has a match among those it has now, the other none.
const matched = samplePage(id(8), "Greenhouse", 90, { ...garden, icon: ":shopping-cart/orange:" });
const kept = samplePage(id(9), "Who eats the bulbs", 95, {
  ...garden,
  icon: ":squirrel/orange:",
  style: covered.style,
});
const pages: Page[] = [plain, beds, tools, bills, trip, covered, later, matched, kept];

const seedPages = (queryClient: QueryClient) => {
  const undo = seedSidebar(queryClient);
  queryClient.setQueryData(projectsQuery.queryKey, gardenFirst);
  queryClient.setQueryData(pagesQuery.queryKey, pages);
  return undo;
};

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: ({ loaded }) => {
    const servers = loaded.pageServers as SamplePageServers;
    for (const page of pages) {
      const text = docOf(
        line("Sow in April, once the soil is warm."),
        callout(":info/blue:", "The well is shut until March."),
        callout(":water_drop:", "Water early."),
      );
      servers.put(page.id, new SamplePageServer(page.title, text));
    }
    return seeded(seedPages)({ loaded });
  },
});

type Canvas = ReturnType<typeof within>;
type User = { click: (at: Element) => Promise<void> };
const at = (page: Page) => appAt(`/pages/${page.id}`);
const phone = { viewport: { value: "phone" } };
const iconOf = (canvas: Canvas) => canvas.findByRole("button", { name: "Change the icon" });
const topOf = (each: Element) => each.getBoundingClientRect().top;
const drawn = (place: Element, name: string) => place.querySelector(`svg[data-icon="${name}"]`);
/** Once it is loaded. */
const colourOf = async (place: Element, name: string) => {
  await waitFor(() => expect(drawn(place, name)).not.toBeNull());
  return getComputedStyle(drawn(place, name)!).color;
};

async function openPanel(canvas: Canvas, userEvent: User): Promise<Canvas> {
  await userEvent.click(await iconOf(canvas));
  return within(await screen.findByRole("dialog", { name: "Pick an icon" }));
}
async function openIcons(canvas: Canvas, userEvent: User): Promise<Canvas> {
  const panel = await openPanel(canvas, userEvent);
  await userEvent.click(panel.getByRole("tab", { name: "Icons" }));
  return panel;
}

const signsIn = (panel: Canvas, kind = "Icons") =>
  within(panel.getByRole("group", { name: kind })).findAllByRole("button");
const category = (panel: Canvas, name: string) =>
  within(panel.getByRole("toolbar", { name: "Categories" })).findByRole("button", { name });
/** Picked from the few that the button beside the search opens. */
async function pickColour(panel: Canvas, userEvent: User, name: string): Promise<void> {
  await userEvent.click(panel.getByRole("button", { name: "Color" }));
  const colours = within(await screen.findByRole("dialog", { name: "Color" }));
  await userEvent.click(colours.getByRole("button", { name }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Color" })).toBeNull());
}

/** All of Material Symbols, filled, twelve in a row under the names of its categories, without a color at first. */
export const TheIcons = meta.story({
  ...at(plain),
  play: async ({ canvas, userEvent }) => {
    const panel = await openIcons(canvas, userEvent);
    await expect(panel.getByRole("tab", { name: "Icons" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const signs = await signsIn(panel);
    await expect(signs.filter((sign) => topOf(sign) === topOf(signs[0]!))).toHaveLength(12);
    await expect(panel.getByText("People and feelings")).toBeVisible();
    await expect(await category(panel, "People and feelings")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(() => expect(signs[0]!.querySelector("svg path")).toBeVisible());
    await expect(panel.getByRole("textbox", { name: "Search icons" })).toHaveFocus();
  },
});

/** A category's sign leads to it, and scrolling on moves the one that is filled. */
export const ACategory = meta.story({
  ...at(plain),
  play: async ({ canvas, userEvent }) => {
    const panel = await openIcons(canvas, userEvent);
    await userEvent.click(await category(panel, "Household"));
    const heading = () => panel.getByText("Household");
    const grid = panel.getByRole("group", { name: "Icons" });
    await waitFor(() => expect(heading()).toBeVisible());
    await expect(await category(panel, "Household")).toHaveAttribute("aria-pressed", "true");
    await expect(await category(panel, "People and feelings")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(
      Math.abs(heading().getBoundingClientRect().top - grid.getBoundingClientRect().top),
    ).toBeLessThan(8);
    fireEvent.wheel(grid);
    grid.scrollTop = 0;
    await waitFor(async () =>
      expect(await category(panel, "People and feelings")).toHaveAttribute("aria-pressed", "true"),
    );
  },
});

/** The last category is as short as it is; pressed, it is the one that is filled. */
export const TheLastCategory = meta.story({
  ...at(plain),
  play: async ({ canvas, userEvent }) => {
    const panel = await openIcons(canvas, userEvent);
    const last = await category(panel, "Privacy and security");
    last.scrollIntoView({ inline: "nearest", block: "nearest" });
    await userEvent.click(last);
    await waitFor(() => expect(last).toHaveAttribute("aria-pressed", "true"));
    await waitFor(() => expect(panel.getByText("Privacy and security")).toBeVisible());
  },
});

/** The arrows go from the search into the icons, across the categories, and back. */
export const WithTheArrows = meta.story({
  ...at(plain),
  play: async ({ canvas, userEvent }) => {
    const panel = await openIcons(canvas, userEvent);
    const signs = await signsIn(panel);
    await userEvent.keyboard("{ArrowDown}");
    await expect(signs[0]).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await expect(signs[13]).toHaveFocus();
    // Far down: the rows are drawn as the focus comes to them.
    await userEvent.keyboard("{ArrowDown>30/}");
    const focused = document.activeElement!;
    await expect(panel.getByRole("group", { name: "Icons" })).toContainElement(
      focused as HTMLElement,
    );
    await expect(focused).toBeVisible();
    await userEvent.keyboard("{ArrowUp>40/}");
    await expect(panel.getByRole("textbox", { name: "Search icons" })).toHaveFocus();
  },
});

/** A color, then a name and Enter: the tree, the top bar and the page show it. */
export const AnIconPicked = meta.story({
  ...at(plain),
  play: async ({ canvas, userEvent }) => {
    const panel = await openIcons(canvas, userEvent);
    await pickColour(panel, userEvent, "Purple");
    await userEvent.click(panel.getByRole("textbox", { name: "Search icons" }));
    await signsIn(panel);
    await userEvent.keyboard("rocket{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const places = [
      await iconOf(canvas),
      canvas.getByRole("navigation", { name: "Breadcrumb" }),
      within(await canvas.findByRole("list", { name: "Projects" })).getByRole("link", {
        name: plain.title,
      }),
    ];
    const colours = await Promise.all(places.map((place) => colourOf(place, "rocket")));
    await expect(new Set(colours).size).toBe(1);
  },
});

/** Another color changes the icon at once, and the panel stays; it opens on the next Page as it was left. */
export const AnotherColor = meta.story({
  ...at(beds),
  play: async ({ canvas, userEvent }) => {
    const button = await iconOf(canvas);
    const green = await colourOf(button, "psychiatry");
    const panel = await openPanel(canvas, userEvent);
    await expect(panel.getByRole("tab", { name: "Icons" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await pickColour(panel, userEvent, "Pink");
    await waitFor(async () => expect(await colourOf(button, "psychiatry")).not.toBe(green));
    await expect(panel.getByRole("button", { name: "Remove" })).toBeVisible();
  },
});

/** The colors, the one the icon has filled. */
export const TheColors = meta.story({
  ...at(beds),
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent);
    await userEvent.click(panel.getByRole("button", { name: "Color" }));
    const colours = within(await screen.findByRole("dialog", { name: "Color" }));
    await expect(colours.getAllByRole("button")).toHaveLength(optionColours.length + 1);
    await expect(colours.getByRole("button", { name: "Green" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
});

/** One at random, and another: the panel stays for the next try. */
export const AtRandom = meta.story({
  ...at(beds),
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent);
    await signsIn(panel);
    const random = panel.getByRole("button", { name: "Random icon" });
    const shows = () => canvas.getByRole("button", { name: "Change the icon", hidden: true });
    // The same one each time, for its picture. Not by a spy, which makes its own ids with it.
    const byChance = Math.random;
    Math.random = () => 0.5;
    try {
      await userEvent.click(random);
    } finally {
      Math.random = byChance;
    }
    await waitFor(() => expect(drawn(shows(), "psychiatry")).toBeNull());
    await expect(shows().querySelector("svg")).toBeVisible();
    await expect(random).toBeVisible();
  },
});

/** Found by their words, in German too. */
export const SearchedInGerman = meta.story({
  ...at(plain),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Symbol ändern" }));
    const panel = within(await screen.findByRole("dialog", { name: "Symbol auswählen" }));
    await userEvent.click(panel.getByRole("tab", { name: "Symbole" }));
    await signsIn(panel, "Symbole");
    await userEvent.keyboard("wolke");
    await waitFor(async () => {
      const found = await signsIn(panel, "Symbole");
      await expect(found[0]).toHaveAccessibleName("Wolke");
      await expect(found.some((each) => each.ariaLabel === "Wolke Hochladen")).toBe(true);
    });
  },
});

/** The names of its categories in German. */
export const TheIconsInGerman = meta.story({
  ...at(plain),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Symbol ändern" }));
    const panel = within(await screen.findByRole("dialog", { name: "Symbol auswählen" }));
    await userEvent.click(panel.getByRole("tab", { name: "Symbole" }));
    await expect(await panel.findByText("Menschen und Gefühle")).toBeVisible();
  },
});

/** On a phone. */
export const OnAPhone = meta.story({
  ...at(beds),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent);
    const signs = await signsIn(panel);
    const { width, height } = signs[0]!.getBoundingClientRect();
    await expect(Math.min(width, height)).toBeGreaterThanOrEqual(43);
  },
});

/** It overlaps the lower edge of a cover, as an emoji does. */
export const OverACover = meta.story({
  ...at(covered),
  play: async ({ canvas }) => {
    const icon = await iconOf(canvas);
    await waitFor(() => expect(drawn(icon, "set_meal")).toBeVisible());
    const cover = await canvas.findByRole("img", { name: "Cover", hidden: true });
    const edge = cover.getBoundingClientRect().bottom;
    const { top, bottom } = drawn(icon, "set_meal")!.getBoundingClientRect();
    await expect(top).toBeLessThan(edge);
    await expect(bottom).toBeGreaterThan(edge);
  },
});

/** In a callout it is picked in the same way. */
export const InACallout = meta.story({
  ...at(tools),
  play: async ({ canvas, userEvent }) => {
    const icon = async () =>
      (await canvas.findAllByRole("button", { name: "Change the callout's icon" }))[0]!;
    await waitFor(async () => expect(drawn(await icon(), "info")).toBeVisible());
    await userEvent.click(await icon());
    const panel = within(await screen.findByRole("dialog", { name: "Pick an icon" }));
    await pickColour(panel, userEvent, "Red");
    await userEvent.click(panel.getByRole("textbox", { name: "Search icons" }));
    await signsIn(panel);
    await userEvent.keyboard("bell{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(async () => expect(drawn(await icon(), "notifications")).toBeVisible());
  },
});

/** An icon that only a newer Loom has is the plain sign. */
export const OneThatIsUnknown = meta.story({
  ...at(later),
  play: async ({ canvas }) => {
    const icon = await iconOf(canvas);
    await expect(icon.querySelector("svg.lucide-file-text")).toBeVisible();
    await expect(document.body).not.toHaveTextContent("hologram");
  },
});

/** One picked while Loom had Lucide's icons is the one that stands for it now. */
export const OneFromBefore = meta.story({
  ...at(matched),
  play: async ({ canvas }) => {
    const icon = await iconOf(canvas);
    await waitFor(() => expect(drawn(icon, "shopping_cart")).toBeVisible());
  },
});

/** Where none does, it is drawn as it was. */
export const OneFromBeforeWithoutAMatch = meta.story({
  ...at(kept),
  play: async ({ canvas }) => {
    const icon = await iconOf(canvas);
    await waitFor(() => expect(drawn(icon, "squirrel")).toBeVisible());
  },
});
