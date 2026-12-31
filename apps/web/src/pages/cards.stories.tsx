import { cardColours, type Page, type PageStyle } from "@loom/contract";
import { newView } from "@loom/databases";
import { cardColourOf } from "@loom/pages";
import { contrastRatio, linearSrgbOf } from "@loom/ui/lib/colour";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import {
  caretIn,
  openMenu,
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
import {
  bullets,
  callout,
  card,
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
  type Block,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Cards in a Page's text: a box around any blocks, without a style for the whole Page. How
// they are kept is packages/pages/src/card-block.test.ts.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const phone = { globals: { viewport: { value: "phone" } } };

function written(blocks: Block[], style?: PageStyle) {
  const shown: Page = { ...page, ...(style ? { style } : {}) };
  const story = writingOn(shown, docOf(...blocks));
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      const undo = story.beforeEach(context);
      const queryClient = context.loaded.queryClient as QueryClient;
      queryClient.setQueryData(pagesQuery.queryKey, [
        shown,
        databasePage,
        ...tenRows.map((row) => row.page),
      ]);
      const setup = setupOf([picked.state, jobs.who, jobs.due, jobs.hours], [{ name: "All" }]);
      seedDatabase(queryClient, databasePage.id, setup, tenRows.slice(0, 4));
      return undo;
    },
  };
}

const cardsIn = async (canvas: Canvas) =>
  within(await textOf(canvas)).findAllByRole("group", { name: "Card" });
const drawnAs = (element: Element) => getComputedStyle(element);
const kindsIn = (loaded: Loaded) =>
  serverOf(loaded, page.id).doc.children.map(({ type }) => type.name);

const {
  id: _id,
  name: _name,
  position: _at,
  ...settings
} = newView({ name: "", shown: [jobs.due.id] }, 0, "");
const rowsByWhen: Block = { type: "view", attrs: { database: databasePage.id, ...settings } };
const costs = [
  heading(2, "What it costs"),
  bullets(["Posts, 40 €"], ["Wire, 12 €"]),
  linked("As in ", "the offer", "https://example.com/offer"),
];
const overview = [
  line("What the garden needs before the frost."),
  heading(1, "Beds"),
  columns(
    [card(null, heading(2, "Along the fence"), line("Beans on the south side."))],
    [card("green", ...costs)],
  ),
  card(
    null,
    heading(2, "This week"),
    checklist(["Mend the gate", true], ["Order seeds", false]),
    callout("💧", "Water in the evening."),
    rowsByWhen,
  ),
  line("The rest is as last year."),
];

/** Only what is in a card stands in one; the Page itself has no style. */
export const OnAPlainPage = meta.story({
  ...written(overview),
  play: async ({ canvas }) => {
    const [left, right, below] = await cardsIn(canvas);
    // Side by side they are equally high.
    await waitFor(() => expect(left!.offsetHeight).toBe(right!.offsetHeight));
    await expect(drawnAs(left!).borderTopWidth).toBe("1px");
    await expect(drawnAs(below!).borderTopWidth).toBe("1px");
    await expect(drawnAs(right!).backgroundColor).not.toBe(drawnAs(left!).backgroundColor);
    const inside = within(right!);
    const ground = linearSrgbOf(drawnAs(right!).backgroundColor);
    for (const words of [inside.getByRole("link"), inside.getByRole("heading")]) {
      await expect(
        contrastRatio(linearSrgbOf(drawnAs(words).color), ground),
      ).toBeGreaterThanOrEqual(4.5);
    }
  },
});

export const OnAPhone = meta.story({ ...written(overview), ...phone });

/** Every color, with what is most often in one. */
export const Colors = meta.story({
  ...written(
    [null, ...cardColours].map((colour) =>
      card(colour, linked(`${colour ?? "None"}: as in `, "the offer", "https://example.com/offer")),
    ),
  ),
  play: async ({ canvas }) => {
    const grounds = (await cardsIn(canvas)).map((each) => drawnAs(each).backgroundColor);
    await expect(new Set(grounds).size).toBe(cardColours.length + 1);
  },
});

const cards = {
  on: ["columns", "folds", "views"],
  fill: "plain",
  edge: "strong",
  corners: 20,
  spacing: "roomy",
} satisfies PageStyle["cards"];

/** Where the Page's style has cards, it is one of those, and what stands in it is in no second one. */
export const OnAPageWithCards = meta.story({
  ...written([...overview, card(null, fold("What is left", line("Posts")))], {
    colour: { main: "#3d7ea6", tint: "soft" },
    cards,
  }),
  play: async ({ canvas }) => {
    const [left] = await cardsIn(canvas);
    await expect(drawnAs(left!).borderTopLeftRadius).toBe("20px");
    await expect(drawnAs(left!).borderTopWidth).toBe("2px");
    await expect(drawnAs(left!.closest("[data-column]")!).borderTopWidth).toBe("0px");
    const inside = (await textOf(canvas)).querySelectorAll(
      ".card-block :is(.fold, .database-block)",
    );
    await expect(inside).toHaveLength(2);
    for (const each of inside) await expect(drawnAs(each).borderTopWidth).toBe("0px");
  },
});

/** Cards in a card, code and a section too: each is drawn. */
export const InOneAnother = meta.story({
  ...written([
    heading(1, "Beds"),
    card(
      "blue",
      heading(2, "Seeds"),
      card(null, line("Peas, the early ones")),
      card("yellow", line("Beans, for the fence")),
      code("ts", "const rows = 4;"),
      fold("What is left", line("Posts")),
    ),
  ]),
});

/** "/card" puts one in with the caret in it, and an empty last line leads out of it. */
export const WritingACard = meta.story({
  ...written([line("Before"), line("")]),
  play: async ({ canvas, loaded, userEvent }) => {
    caretIn(await within(await textOf(canvas)).findByText("Before"), 6);
    await userEvent.keyboard("{Enter}/card");
    await screen.findByRole("option", { name: "Card" });
    await userEvent.keyboard("{Enter}Posts{Enter}Wire{Enter}{Enter}After");
    await waitFor(async () => expect((await cardsIn(canvas))[0]).toHaveTextContent("PostsWire"));
    // On in the empty line that was there.
    await waitFor(() => expect(kindsIn(loaded)).toEqual(["paragraph", "card", "paragraph"]));
    await waitFor(() => expect(serverOf(loaded, page.id).doc.textContent).toContain("WireAfter"));
    await expect((await cardsIn(canvas))[0]).not.toHaveTextContent("After");
  },
});

/** Backspace at its start keeps what is in it, and takes an empty one away. */
export const BackspaceAtItsStart = meta.story({
  ...written([line("Before"), card(null, line("Posts")), line("After"), card("red", line(""))]),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    caretIn(await within(text).findByText("Posts"), 0);
    await userEvent.keyboard("{Backspace}");
    await expect(await cardsIn(canvas)).toHaveLength(2);
    caretIn((await cardsIn(canvas))[1]!.querySelector("p")!, 0);
    await userEvent.keyboard("{Backspace}");
    await waitFor(async () => expect(await cardsIn(canvas)).toHaveLength(1));
    await waitFor(() =>
      expect(kindsIn(loaded)).toEqual(["paragraph", "card", "paragraph", "paragraph"]),
    );
  },
});

/** Any block goes in one from its menu, a list as a whole; there it gets a color, and only the card goes. */
export const FromTheMenu = meta.story({
  ...written([line("Before"), bullets(["Posts"], ["Wire"]), line("After")]),
  play: async ({ canvas, loaded, userEvent }) => {
    const colour = () => serverOf(loaded, page.id).doc.children.map(cardColourOf)[1];
    await openMenu(canvas, "Posts");
    await userEvent.click(screen.getByRole("menuitem", { name: "Put in a card" }));
    await waitFor(() => expect(kindsIn(loaded)).toEqual(["paragraph", "card", "paragraph"]));
    await openMenu(canvas, "Posts");
    screen.getByRole("menuitem", { name: "Card color" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    (await screen.findByRole("menuitem", { name: "Teal" })).focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(colour()).toBe("teal"));
    await openMenu(canvas, "Posts");
    await expect(screen.queryByRole("menuitem", { name: "Put in a card" })).toBeNull();
    await userEvent.click(screen.getByRole("menuitem", { name: "Remove only the card" }));
    await waitFor(() => expect(kindsIn(loaded)).toEqual(["paragraph", "bulletList", "paragraph"]));
    await expect(within(await textOf(canvas)).queryByRole("group", { name: "Card" })).toBeNull();
  },
});

/** Left of a card the grip is the card's own, and in it that of the block under the pointer. */
export const TheCardsOwnGrip = meta.story({
  ...written([line("Before"), card("blue", heading(1, "Posts"), line("Wire")), line("After")]),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    const [box] = await cardsIn(canvas);
    const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };
    const gripAt = async (x: number) => {
      const { top, height } = within(box!).getByText("Wire").getBoundingClientRect();
      await fireEvent.pointerMove(text, { ...mouse, clientX: x, clientY: top + height / 2 });
      return canvas.findByRole("button", { name: "Move or change this block" });
    };
    const { left } = box!.getBoundingClientRect();
    await expect((await gripAt(left + 24)).getBoundingClientRect().right).toBeGreaterThan(left);
    const own = await gripAt(left - 20);
    await waitFor(() => expect(own.getBoundingClientRect().right).toBeLessThanOrEqual(left));
    // Beside its first line, a heading here.
    const first = within(box!).getByText("Posts").getBoundingClientRect();
    await expect(own.getBoundingClientRect().bottom).toBeLessThan(first.bottom + 4);
    await fireEvent.pointerDown(own, mouse);
    await fireEvent.pointerUp(own, mouse);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() =>
      expect(kindsIn(loaded)).toEqual(["paragraph", "card", "card", "paragraph"]),
    );
  },
});

/** Its colors, each beside its name. */
export const PickingAColor = meta.story({
  ...written([card("blue", line("Posts")), line("After")]),
  play: async ({ canvas, userEvent }) => {
    await openMenu(canvas, "Posts");
    screen.getByRole("menuitem", { name: "Card color" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    const blue = await screen.findByRole("menuitem", { name: /^Blue/ });
    await expect(within(blue).getByLabelText("Now")).toBeVisible();
  },
});
