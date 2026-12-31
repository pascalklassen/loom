import { iconNames, optionColours, type Page } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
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
const beds = samplePage(id(2), "Beds", 31, { ...garden, icon: ":sprout/green:" });
const tools = samplePage(id(3), "Tools to buy", 40, { ...garden, icon: ":shovel:" });
const bills = samplePage(id(4), "Bills", 50, { ...garden, icon: ":receipt/orange:" });
const trip = samplePage(id(5), "Garden show", 60, { ...garden, icon: "🌷" });
const covered = samplePage(id(6), "By the pond", 70, {
  ...garden,
  icon: ":fish/blue:",
  style: {
    cover: {
      of: { type: "gradient", colours: ["#2f7f86", "#a9d6c9"], angle: 90 },
      height: "low",
      at: 50,
    },
  },
});
const later = samplePage(id(7), "From a newer Loom", 80, { ...garden, icon: ":hologram/red:" });
const pages: Page[] = [plain, beds, tools, bills, trip, covered, later];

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
        callout(":droplet:", "Water early."),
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
const drawn = (place: Element, name: string) => place.querySelector(`svg.lucide-${name}`);
const colourOf = (place: Element, name: string) => getComputedStyle(drawn(place, name)!).color;

async function openPanel(canvas: Canvas, userEvent: User): Promise<Canvas> {
  await userEvent.click(await iconOf(canvas));
  return within(await screen.findByRole("dialog", { name: "Pick an icon" }));
}
async function openIcons(canvas: Canvas, userEvent: User): Promise<Canvas> {
  const panel = await openPanel(canvas, userEvent);
  await userEvent.click(panel.getByRole("tab", { name: "Icons" }));
  return panel;
}

/** All of them, without a color at first. */
export const TheIcons = meta.story({
  ...at(plain),
  play: async ({ canvas, userEvent }) => {
    const panel = await openIcons(canvas, userEvent);
    await expect(panel.getByRole("tab", { name: "Icons" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const icons = within(panel.getByRole("group", { name: "Icons" })).getAllByRole("button");
    await expect(icons).toHaveLength(iconNames.length);
    const colours = within(panel.getByRole("group", { name: "Color" })).getAllByRole("button");
    await expect(colours).toHaveLength(optionColours.length + 1);
    await expect(panel.getByRole("button", { name: "No color" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(panel.getByRole("textbox", { name: "Search icons" })).toHaveFocus();
  },
});

/** A color, then a name and Enter: the tree, the top bar and the page show it. */
export const AnIconPicked = meta.story({
  ...at(plain),
  play: async ({ canvas, userEvent }) => {
    const panel = await openIcons(canvas, userEvent);
    await userEvent.click(panel.getByRole("button", { name: "Purple" }));
    await userEvent.click(panel.getByRole("textbox", { name: "Search icons" }));
    await userEvent.keyboard("rocket{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const places = [
      await iconOf(canvas),
      canvas.getByRole("navigation", { name: "Breadcrumb" }),
      within(await canvas.findByRole("list", { name: "Projects" })).getByRole("link", {
        name: plain.title,
      }),
    ];
    const colours = places.map((place) => colourOf(place, "rocket"));
    await expect(new Set(colours).size).toBe(1);
  },
});

/** Another color changes the icon at once, and the panel stays; it opens on the next Page as it was left. */
export const AnotherColor = meta.story({
  ...at(beds),
  play: async ({ canvas, userEvent }) => {
    const button = await iconOf(canvas);
    const green = colourOf(button, "sprout");
    const panel = await openPanel(canvas, userEvent);
    await expect(panel.getByRole("tab", { name: "Icons" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(panel.getByRole("button", { name: "Green" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(panel.getByRole("button", { name: "Pink" }));
    await waitFor(() => expect(colourOf(button, "sprout")).not.toBe(green));
    await expect(panel.getByRole("button", { name: "Remove" })).toBeVisible();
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
    await userEvent.keyboard("baum");
    const found = within(panel.getByRole("group", { name: "Symbole" })).getAllByRole("button");
    await expect(found.length).toBeGreaterThan(2);
    await expect(found.every((each) => /b[aä]um/i.test(each.ariaLabel!))).toBe(true);
  },
});

/** On a phone. */
export const OnAPhone = meta.story({
  ...at(beds),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const panel = await openPanel(canvas, userEvent);
    await expect(panel.getByRole("button", { name: "Green" })).toBeVisible();
  },
});

/** Its lines would be lost in a cover, so it stands below one, as the plain sign does. */
export const UnderACover = meta.story({
  ...at(covered),
  play: async ({ canvas }) => {
    const icon = await iconOf(canvas);
    const cover = await canvas.findByRole("img", { name: "Cover", hidden: true });
    await expect(icon.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      cover.getBoundingClientRect().bottom,
    );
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
    await userEvent.click(panel.getByRole("button", { name: "Red" }));
    await userEvent.click(panel.getByRole("textbox", { name: "Search icons" }));
    await userEvent.keyboard("bell{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(async () => expect(drawn(await icon(), "bell")).toBeVisible());
  },
});

/** An icon that only a newer Loom has is the plain sign. */
export const OneThatIsUnknown = meta.story({
  ...at(later),
  play: async ({ canvas }) => {
    await expect(drawn(await iconOf(canvas), "file-text")).toBeVisible();
    await expect(document.body).not.toHaveTextContent("hologram");
  },
});
