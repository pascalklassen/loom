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
  tabs,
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

const mouse = { pointerId: 1, pointerType: "mouse", button: 0 };
const gripName = { name: "Move or change this block" };

/** Left of a card the grip is the card's own, and in it that of the block under the pointer. */
export const TheCardsOwnGrip = meta.story({
  ...written([line("Before"), card("blue", heading(1, "Posts"), line("Wire")), line("After")]),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    const [box] = await cardsIn(canvas);
    const gripAt = async (x: number) => {
      const { top, height } = within(box!).getByText("Wire").getBoundingClientRect();
      await fireEvent.pointerMove(text, { ...mouse, clientX: x, clientY: top + height / 2 });
      return canvas.findByRole("button", gripName);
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

/**
 * Rests the pointer here, and goes from there to the grip that shows, as a hand does. The grip
 * may not become another block's on the way.
 */
async function reachGrip(canvas: Canvas, x: number, y: number): Promise<DOMRect> {
  const text = await textOf(canvas);
  const moveTo = (clientX: number, clientY: number) =>
    fireEvent.pointerMove(text, { ...mouse, clientX, clientY });
  await moveTo(x, y);
  const place = (await canvas.findByRole("button", gripName)).getBoundingClientRect();
  const to = { x: place.right - 2, y: place.top + place.height / 2 };
  // Up or down first, as far left as the pointer is.
  for (let step = 1; step <= 10; step += 1) await moveTo(x, y + ((to.y - y) * step) / 10);
  for (let step = 1; step <= 10; step += 1) await moveTo(x + ((to.x - x) * step) / 10, to.y);
  const now = canvas.getByRole("button", gripName).getBoundingClientRect();
  await expect([now.x, now.y]).toEqual([place.x, place.y]);
  return place;
}

/** Cards in cards from the first line on, and all else that is a box, in one of them. */
const nested = [
  heading(1, "Beds"),
  card(
    null,
    card(
      null,
      card(null, card("blue", line("Peas"), line("Beans")), line("Corn")),
      callout("💡", "Water in the evening."),
      tabs(
        ["Jobs", [line("Mend the gate"), card(null, line("Order seeds"))]],
        ["Notes", [line("")]],
      ),
      columns([card(null, line("Posts"))], [card("yellow", line("Wire"))]),
      fold("What is left", line("Paint")),
    ),
  ),
  line("After"),
];

/** Each of them has a grip of its own, at its own edge: left of a box is the box, and never what is in it. */
export const GripsOfCardsInCards = meta.story({
  ...written(nested),
  play: async ({ canvas, loaded, userEvent }) => {
    const all = (await cardsIn(canvas)).map((each) => each.getBoundingClientRect());
    const [first, second, third, fourth] = all as [DOMRect, DOMRect, DOMRect, DOMRect];
    const peas = within(await textOf(canvas))
      .getByText("Peas")
      .getBoundingClientRect();
    const height = peas.top + peas.height / 2;
    // At the one height they all share, the pointer has the room left of each.
    const tops: number[] = [];
    for (const box of [first, second, third, fourth]) {
      const grip = await reachGrip(canvas, box.left - 8, height);
      await expect(grip.right).toBeLessThanOrEqual(box.left);
      await expect(grip.right).toBeGreaterThan(box.left - 8);
      await expect(Math.abs(grip.top - box.top)).toBeLessThan(2);
      tops.push(grip.top);
    }
    await expect(new Set(tops).size).toBe(4);
    const inner = await reachGrip(canvas, peas.left + 4, height);
    await expect(inner.left).toBeGreaterThan(fourth.left);
    await expect(inner.right).toBeLessThanOrEqual(peas.left);
    // Far left of them all it is the outermost.
    const far = await reachGrip(canvas, first.left - 90, height);
    await expect(far.top).toBe(tops[0]);

    // What is held is the block that it stands beside.
    await reachGrip(canvas, third.left - 8, height);
    const grip = canvas.getByRole("button", gripName);
    await fireEvent.pointerDown(grip, mouse);
    await fireEvent.pointerUp(grip, mouse);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    const inSecond = () => serverOf(loaded, page.id).doc.child(1).child(0);
    await waitFor(() => expect(inSecond().childCount).toBe(6));
    await expect(inSecond().child(1).textContent).toBe("PeasBeansCorn");
  },
});

/** And so has a callout, tabs, a section and what stands in columns, in a card as elsewhere. */
export const GripsOfAllElseInACard = meta.story({
  ...written(nested),
  play: async ({ canvas, userEvent }) => {
    const text = within(await textOf(canvas));
    const second = (await cardsIn(canvas))[1]!.getBoundingClientRect();
    const beside = async (element: Element, from: number, row = element) => {
      const { left } = element.getBoundingClientRect();
      const { top, height } = row.getBoundingClientRect();
      const grip = await reachGrip(canvas, from, top + height / 2);
      await expect(grip.right).toBeLessThanOrEqual(left);
      await expect(grip.right).toBeGreaterThan(left - 8);
    };
    const boxOf = (words: string, box: string) => text.getByText(words).closest(box)!;
    const inRoom = second.left + 8;
    await beside(boxOf("Water in the evening.", ".callout"), inRoom);
    const names = text.getByRole("tablist").closest(".tab-pills")!;
    await beside(names.closest(".tabs-block")!, inRoom, names);
    await beside(text.getByText("Mend the gate"), inRoom);
    const wire = boxOf("Wire", ".card-block");
    await beside(wire, wire.getBoundingClientRect().left - 8);
    await beside(text.getByText("Wire"), text.getByText("Wire").getBoundingClientRect().left + 4);
    const seeds = boxOf("Order seeds", ".card-block");
    await beside(seeds, seeds.getBoundingClientRect().left - 8);
    await beside(boxOf("What is left", ".fold"), inRoom);

    // There is no room for "+" beside it, so its menu has that.
    await expect(canvas.queryByRole("button", { name: "Add a block below" })).toBeNull();
    await openMenu(canvas, "Corn");
    await userEvent.click(screen.getByRole("menuitem", { name: "Add a block below" }));
    await screen.findByRole("option", { name: "Card" });
    await userEvent.keyboard("{Escape}Leeks");
    await expect(text.getByText("Leeks").previousElementSibling).toHaveTextContent("Corn");
  },
});

/** Beside a card that is higher than the page the grip stays in sight. */
export const TheGripOfAHighCard = meta.story({
  ...written([
    heading(1, "Beds"),
    card(null, ...Array.from({ length: 60 }, (_, nth) => line(`Row ${nth + 1}`))),
  ]),
  play: async ({ canvas }) => {
    const text = await textOf(canvas);
    const row = within(text).getByText("Row 50");
    row.scrollIntoView({ block: "center" });
    const [box] = await cardsIn(canvas);
    const { left } = box!.getBoundingClientRect();
    const at = { ...mouse, clientX: left - 20, clientY: row.getBoundingClientRect().top };
    await fireEvent.pointerMove(text, at);
    const grip = await canvas.findByRole("button", gripName);
    await waitFor(() => expect(grip.getBoundingClientRect().top).toBeGreaterThan(0));
    const { x, y, width, height } = grip.getBoundingClientRect();
    await expect(grip.contains(document.elementFromPoint(x + width / 2, y + height / 2))).toBe(
      true,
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
