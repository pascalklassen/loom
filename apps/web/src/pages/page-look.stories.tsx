import { titleColumn, type Page, type PageStyle, type View, type ViewTotal } from "@loom/contract";
import { newView } from "@loom/databases";
import { lookOf } from "@loom/pages";
import { contrastRatio, linearSrgbOf } from "@loom/ui/lib/colour";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import {
  caretIn,
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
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
  divider,
  heading,
  inLook,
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
function styled(style?: PageStyle, says = text) {
  const page: Page = { ...plain, ...(style ? { style } : {}) };
  const story = writingOn(page, says);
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

const contrastOf = (words: Element, ground: Element) =>
  contrastRatio(linearSrgbOf(colourOf(words)), linearSrgbOf(groundOf(ground)));

/** The menu of the block with these words, by its grip. */
async function openMenu(canvas: Canvas, words: string) {
  const written = await textOf(canvas);
  const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };
  const middleOf = (element: Element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { ...mouse, clientX: left + width / 2, clientY: top + height / 2 };
  };
  await fireEvent.pointerMove(written, middleOf(await within(written).findByText(words)));
  const grip = await canvas.findByRole("button", { name: "Move or change this block" });
  await fireEvent.pointerDown(grip, middleOf(grip));
  await fireEvent.pointerUp(grip, middleOf(grip));
}

const looks: NonNullable<PageStyle["looks"]> = [
  { name: "Warning", colour: "#b3541e", fill: "soft", edge: "side", words: "theme" },
  { name: "Income", colour: "#3f8f5b", fill: "strong", edge: "none", words: "coloured" },
  { name: "Aside", colour: "quiet", fill: "none", edge: "thin", words: "theme" },
];
const bills = docOf(
  viewOf({
    layout: "figures",
    totals: [
      { property: titleColumn, total: "count", label: "Left to do" },
      { property: jobs.hours.id, total: "sum", label: "Free until the frost" },
    ],
  }),
  inLook(
    "Warning",
    heading(1, "Before the frost"),
    linked("Drain the pipes as in ", "the guide", "https://example.com/pipes"),
    checklist(["Turn off the tap", true], ["Empty the barrel", false]),
  ),
  divider,
  columns(
    [inLook("Income", heading(2, "Sold"), line("Apples, 40 kg"))],
    [inLook("Aside", heading(2, "Given away"), line("Pears"), line("Quinces, to the neighbors"))],
  ),
  callout("💧", "Water in the evening."),
  table(["Bed", "What"], ["North", "Peas"]),
  inLook("Gone", line("Its look isn't there any more.")),
);
const single: PageStyle = {
  colour: { main: "#3d7ea6", tint: "soft" },
  headings: { colour: "main", size: "normal", weight: "normal", mark: "none" },
  callouts: { colour: "main", fill: "none", edge: "thin", words: "theme" },
  dividers: { colour: "main", line: "dotted" },
  tables: { colour: "main", fill: "strong", line: "strong" },
  figures: { colour: "main", standsOut: "Free until the frost" },
  looks,
};

/** Looks for single blocks, which Claude made for this Page, and the figure that stands out. */
export const LooksForSingleBlocks = meta.story({
  ...styled(single, bills),
  play: async ({ canvas }) => {
    const written = within(await textOf(canvas));
    const warning = await written.findByRole("group", { name: "Warning" });
    await expect(getComputedStyle(warning).borderInlineStartWidth).toBe("4px");
    const inIt = within(warning);
    const title = inIt.getByRole("heading", { name: "Before the frost" });
    for (const words of [title, inIt.getByRole("link", { name: "the guide" })]) {
      // The Page's main color is another one in there.
      await expect(contrastOf(words, warning)).toBeGreaterThanOrEqual(4.5);
    }
    const page = document.querySelector("[data-look]")!;
    await expect(groundOf(warning)).not.toBe(groundOf(page));
    // One the Page has no look for is as if it weren't there.
    const gone = written.getByRole("group", { name: "Gone" });
    await expect(groundOf(gone)).toBe("rgba(0, 0, 0, 0)");
    await expect(getComputedStyle(gone).paddingTop).toBe("0px");
    await expect(colourOf(gone)).toBe(colourOf(page));
    // Beside each other they are of a height.
    const [income, aside] = ["Income", "Aside"].map((name) => written.getByRole("group", { name }));
    await expect(income!.offsetHeight).toBe(aside!.offsetHeight);
    const out = await written.findByRole("button", { name: /Free until the frost/ });
    const other = written.getByRole("button", { name: /Left to do/ });
    await expect(groundOf(out)).not.toBe(groundOf(other));
  },
});

const figuresOf = (...named: [label: string, property: string, total: ViewTotal["total"]][]) =>
  viewOf({
    layout: "figures",
    totals: named.map(([label, property, total]) => ({ property, total, label })),
  });
const garden = docOf(
  figuresOf(
    ["Free until the frost", jobs.hours.id, "sum"],
    ["Left to do", titleColumn, "count"],
    ["Next one due", jobs.due.id, "earliest"],
    ["Who helps", jobs.who.id, "values"],
  ),
  heading(1, "Beds"),
  columns(
    [heading(2, "Along the fence"), line("Beans go along the south fence, corn behind them.")],
    [figuresOf(["Hours", jobs.hours.id, "sum"], ["Jobs", titleColumn, "count"])],
  ),
);
const ownCards: PageStyle = {
  colour: { main: "#3b5bdb", tint: "soft" },
  cards: { ...cards, on: ["columns", "views"] },
  figures: {
    colour: "theme",
    standsOut: null,
    cards: true,
    each: [
      {
        name: "Free until the frost",
        colour: "main",
        fill: "full",
        edge: "none",
        words: "coloured",
      },
      { name: "Next one due", colour: "#b3541e", fill: "none", edge: "side", words: "coloured" },
      { name: "Who helps", colour: "#3f8f5b", fill: "soft", edge: "none", words: "coloured" },
    ],
  },
};

/** Each figure is a card of its own on the Page's ground, and looks as Claude designed it. */
export const FiguresInCards = meta.story({
  ...styled(ownCards, garden),
  play: async ({ canvas }) => {
    const written = within(await textOf(canvas));
    const free = await written.findByRole("button", { name: /Free until the frost/ });
    await expect(groundOf(free)).toBe("rgb(59, 91, 219)");
    for (const words of within(free).getAllByText(/\S/)) {
      await expect(colourOf(words)).toBe("rgb(255, 255, 255)");
    }
    const other = written.getByRole("button", { name: /Left to do/ });
    await expect(getComputedStyle(other).borderTopWidth).toBe("1px");
    await expect(groundOf(other)).not.toBe(groundOf(document.querySelector("[data-look]")!));
    await expect(free.offsetHeight).toBe(other.offsetHeight);
    const due = written.getByRole("button", { name: /Next one due/ });
    await expect(groundOf(due)).toBe(groundOf(other));
    await expect(getComputedStyle(due).borderInlineStartWidth).toBe("4px");
    // There is no card around the cards, not even where a column would be one.
    const around = [...document.querySelectorAll<HTMLElement>(".database-block")];
    await expect(around.map((view) => getComputedStyle(view).borderTopWidth)).toEqual([
      "0px",
      "0px",
    ]);
    const column = around[1]!.closest("[data-column]")!;
    await expect(getComputedStyle(column).borderTopWidth).toBe("0px");
  },
});

/** On a phone they stand one under the other or two by two, and take no more than its width. */
export const FiguresInCardsOnAPhone = meta.story({
  ...styled(ownCards, garden),
  ...phone,
  play: async ({ canvas }) => {
    await within(await textOf(canvas)).findByRole("button", { name: /Free until the frost/ });
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** Without anything else of a style, and with a bright color: its words are black then. */
export const FiguresInCardsOnAPlainPage = meta.story(
  styled(
    {
      figures: {
        ...ownCards.figures!,
        each: [{ ...ownCards.figures!.each![0]!, colour: "#ffe600", edge: "thin" }],
      },
    },
    garden,
  ),
);

/** The same without a color or a tint for the Page. */
export const LooksOnAPlainPage = meta.story({ ...styled({ looks }, bills) });

export const LooksOnAPhone = meta.story({ ...styled(single, bills), ...phone });

/** A look is given to blocks in their menu, changed there, and taken away. */
export const GivingALook = meta.story({
  ...styled({ looks }, docOf(line("Water"), line("Prune"), line("Rake"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const pick = async (look: string) => {
      await openMenu(canvas, "Prune");
      (await screen.findByRole("menuitem", { name: "Look" })).focus();
      await userEvent.keyboard("{ArrowRight}");
      const choice = await screen.findByRole("menuitem", { name: new RegExp(`^${look}`) });
      choice.focus();
      await userEvent.keyboard("{Enter}");
    };
    const written = within(await textOf(canvas));
    const kept = () => serverOf(loaded, plain.id).doc.children.map(lookOf);
    await pick("Income");
    await expect(await written.findByRole("group", { name: "Income" })).toHaveTextContent("Prune");
    await pick("Warning");
    await waitFor(() => expect(kept()).toEqual([null, "Warning", null]));
    await pick("None");
    await waitFor(() => expect(written.queryByRole("group")).toBeNull());
    await waitFor(() => expect(kept()).toEqual([null, null, null]));
  },
});

/** In a box it is written as in the text itself, and an empty line at its end leads out of it. */
export const WritingInALook = meta.story({
  ...styled({ looks }, docOf(inLook("Warning", line("Prune")), line("Rake"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const prune = await within(await textOf(canvas)).findByText("Prune");
    caretIn(prune, 5);
    await userEvent.keyboard("{Enter}Mulch{Enter}{Enter}Water");
    await waitFor(() =>
      expect(serverOf(loaded, plain.id).doc.children.map((block) => block.childCount)).toEqual([
        2, 1, 1,
      ]),
    );
    await expect(canvas.getByRole("group", { name: "Warning" })).toHaveTextContent("PruneMulch");
  },
});
