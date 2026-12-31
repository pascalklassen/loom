import { titleColumn, type Page, type PageStyle, type View } from "@loom/contract";
import { newView } from "@loom/databases";
import { contrastRatio, linearSrgbOf } from "@loom/ui/lib/colour";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { textOf, writingOn, type Canvas, type Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  databasePage,
  jobs,
  picked,
  seedDatabase,
  setupOf,
  tenRows,
} from "../databases/database-samples.ts";
import { useOpenSections } from "./open-sections.ts";
import {
  bullets,
  callout,
  checklist,
  code,
  columns,
  docOf,
  fold,
  heading,
  line,
  linked,
  pageIds,
  samplePage,
  table,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// How a Page looks by its own style: its color, its font, its headings and its cards, and
// the panel where the person sets it.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const phone = { globals: { viewport: { value: "phone" } } };
const plain = samplePage(pageIds.plan, "Beds for next year", 50, { icon: "🌱" });

const viewOf = (asked: Partial<View>) => {
  const {
    id: _id,
    name: _name,
    position: _at,
    ...settings
  } = newView({ name: "", shown: [], ...asked }, 0, "");
  return { type: "view", attrs: { database: databasePage.id, ...settings } };
};
const text = docOf(
  line("What the garden needs before the frost."),
  viewOf({
    layout: "figures",
    totals: [
      { property: titleColumn, total: "count", label: "Left to do" },
      { property: jobs.hours.id, total: "sum", label: "Hours" },
    ],
  }),
  heading(1, "Beds"),
  columns(
    [heading(2, "Along the fence"), line("Beans go along the south fence, corn behind them.")],
    [heading(2, "By when"), viewOf({ shown: [jobs.due.id] })],
  ),
  linked("Sow them as ", "the calendar", "https://example.com/calendar"),
  heading(2, "Seeds"),
  checklist(["Mend the gate", true], ["Order seeds", false]),
  callout("💧", "Water in the evening."),
  fold("What it costs", bullets(["Posts"], ["Wire"])),
  code("ts", "const rows = 4;"),
  table(["Bed", "What"], ["North", "Peas"]),
);

/** The Page with this look, and the Database that its Views show. */
function styled(style?: PageStyle, more: Partial<Page> = {}) {
  const page: Page = { ...plain, ...(style ? { style } : {}), ...more };
  const story = writingOn(page, text);
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      useOpenSections.setState({ pages: { [page.id]: ["0 What it costs"] } });
      const undo = story.beforeEach(context);
      const queryClient = context.loaded.queryClient as QueryClient;
      queryClient.setQueryData(pagesQuery.queryKey, [
        page,
        databasePage,
        ...tenRows.map((row) => row.page),
      ]);
      const setup = setupOf([picked.state, jobs.who, jobs.due, jobs.hours], [{ name: "All" }]);
      seedDatabase(queryClient, databasePage.id, setup, tenRows.slice(0, 4));
      return undo;
    },
  };
}

const cards = {
  on: ["columns", "folds", "views"],
  fill: "plain",
  edge: "thin",
  corners: 14,
  spacing: "normal",
} satisfies PageStyle["cards"];
const sea: PageStyle = {
  cover: {
    of: { type: "gradient", colours: ["#a5d0d8", "#2f6d8c"], angle: 135 },
    height: "low",
    at: 50,
  },
  colour: { main: "#3d7ea6", tint: "soft" },
  letters: { font: "serif", size: "normal" },
  headings: { colour: "main", size: "normal", weight: "normal", mark: "none" },
  cards,
};

const headingIn = async (canvas: Canvas, name: string) =>
  within(await textOf(canvas)).findByRole("heading", { name });
const colourOf = (element: Element) => getComputedStyle(element).color;
const groundOf = (element: Element) => getComputedStyle(element).backgroundColor;

/** All of it: a tinted page, headings in its color, a serif, and what stands in cards. */
export const AllOfALook = meta.story({
  ...styled(sea),
  play: async ({ canvas }) => {
    const title = await headingIn(canvas, "Beds");
    const beans = await within(await textOf(canvas)).findByText(/Beans go along/);
    await expect(getComputedStyle(beans).fontFamily).toMatch(/^"?Literata/);
    await expect(colourOf(title)).not.toBe(colourOf(beans));
    // The tint fills all there is, and stays out of the sidebar.
    const main = canvas.getByRole("main");
    await expect(groundOf(main)).not.toBe(groundOf(document.body));
    const card = beans.closest("[data-column]")!;
    await expect(getComputedStyle(card).borderRadius).toBe("14px");
    await expect(groundOf(card)).not.toBe(groundOf(main));
    // A View in a column that is a card is no card of its own.
    const views = [...document.querySelectorAll(".database-block")];
    await expect(views.map((view) => getComputedStyle(view).borderTopWidth)).toEqual([
      "1px",
      "0px",
    ]);
  },
});

/** On a phone the cards take no more than the Page's width. */
export const AllOfALookOnAPhone = meta.story({
  ...styled(sea),
  ...phone,
  play: async ({ canvas }) => {
    await headingIn(canvas, "Beds");
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** A strong tint, tinted cards with strong edges, large letters and headings on bands. */
export const AStrongLook = meta.story(
  styled({
    colour: { main: "#a8573f", tint: "strong" },
    letters: { font: "sans", size: "large" },
    headings: { colour: "main", size: "large", weight: "heavy", mark: "band" },
    cards: { ...cards, fill: "tinted", edge: "strong", corners: 4, spacing: "roomy" },
  }),
);

/** One color of grays, in a font for code, small, with lines under quiet headings. */
export const AQuietLook = meta.story({
  ...styled({
    colour: { main: "#5d6167", tint: "none" },
    letters: { font: "mono", size: "small" },
    headings: { colour: "quiet", size: "small", weight: "light", mark: "line" },
    cards: { ...cards, edge: "thin", corners: 0, spacing: "tight" },
  }),
  play: async ({ canvas }) => {
    const title = await headingIn(canvas, "Seeds");
    await expect(getComputedStyle(title).borderBottomWidth).toBe("1px");
    await expect(getComputedStyle(title).fontWeight).toBe("500");
  },
});

/** Words in a color that can't be read as it was picked are darker, or lighter. */
export const AColorThatIsHardToRead = meta.story({
  ...styled({ colour: { main: "#ffe600", tint: "strong" } }),
  play: async ({ canvas }) => {
    const link = await within(await textOf(canvas)).findByRole("link", { name: "the calendar" });
    const [words, page] = [colourOf(link), groundOf(canvas.getByRole("main"))].map(linearSrgbOf);
    await expect(contrastRatio(words!, page!)).toBeGreaterThanOrEqual(4.5);
  },
});

async function openStyle(
  canvas: Canvas,
  userEvent: { click: (element: Element) => Promise<unknown> },
) {
  await userEvent.click((await canvas.findAllByRole("button", { name: /^More for Beds/ })).at(-1)!);
  await userEvent.click(await screen.findByRole("menuitem", { name: "Style" }));
  return within(await screen.findByRole("dialog", { name: "Style" }));
}

/** From the Theme's look to one of its own, each at a press, and back. */
export const SettingAStyle = meta.story({
  ...styled(),
  play: async ({ canvas, userEvent }) => {
    const panel = await openStyle(canvas, userEvent);
    await expect(panel.queryByRole("button", { name: "Remove style" })).toBeNull();
    await expect(panel.queryByRole("group", { name: "Tint" })).toBeNull();
    const main = canvas.getByRole("main", { hidden: true });
    await userEvent.click(panel.getByRole("button", { name: "Teal" }));
    await waitFor(() => expect(main.style.backgroundColor).not.toBe(""));
    const tint = within(panel.getByRole("group", { name: "Tint" }));
    await expect(tint.getByRole("button", { name: "Soft" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(panel.getByRole("button", { name: "Serif" }));
    await userEvent.click(panel.getByRole("switch", { name: "Columns and Views in cards" }));
    await waitFor(() =>
      expect(document.querySelector("[data-cards='columns views']")).toBeVisible(),
    );
    await userEvent.click(panel.getByRole("button", { name: "Remove style" }));
    await waitFor(() => expect(document.querySelector("[data-look]")).toBeNull());
    await expect(main.style.backgroundColor).toBe("");
  },
});

/** Any color of the person's own, which counts once it is picked. */
export const AColorOfTheirOwn = meta.story({
  ...styled({ colour: { main: "#2f7f79", tint: "strong" } }),
  play: async ({ canvas, userEvent }) => {
    const panel = await openStyle(canvas, userEvent);
    const field = document.querySelector<HTMLInputElement>("[data-own-color]")!;
    field.value = "#b0307a";
    await fireEvent(field, new Event("change", { bubbles: true }));
    const own = panel.getByRole("button", { name: "Another color" });
    await waitFor(() => expect(own).toHaveAttribute("aria-pressed", "true"));
    await expect(panel.getByRole("button", { name: "Strong" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
});

/** On a phone it is a sheet, with the Page over it. */
export const SettingAStyleOnAPhone = meta.story({
  ...styled({ colour: sea.colour, cards }),
  globals: { ...phone.globals, language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      (await canvas.findAllByRole("button", { name: /^Mehr für Beds/ })).at(-1)!,
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "Stil" }));
    await screen.findByRole("dialog", { name: "Stil" });
  },
});
