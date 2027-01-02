import type { Page } from "@loom/contract";
import { newView } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within, type UserEventObject } from "storybook/test";
import {
  gardenJobs,
  openFromTable,
  phone,
  rowTitles,
  table,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { textOf, writingOn, type Canvas, type Loaded } from "../../.storybook/page-story.ts";
import { pressEsc } from "../../.storybook/press-esc.ts";
import preview from "../../.storybook/preview.tsx";
import { settled } from "../../.storybook/settled.ts";
import { docOf, heading, line, pageIds, samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { useSideWidth } from "../shell/side-width-store.ts";
import {
  databasePage,
  eachPicked,
  idOf,
  jobs,
  picked,
  seedDatabase,
  seedToday,
  setupOf,
  sixtyRows,
  tenRows,
  tenTasks,
  type SampleView,
} from "./database-samples.ts";

// A row beside its list: opened there, gone on from to the next one, and closed again.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: () => {
    useSideWidth.setState({ width: null, row: null });
  },
});

const titles = tenRows.map(({ page }) => page.title);
const [pruned, mended, ordered] = titles as [string, string, string];
const last = titles.at(-1)!;

const card = (canvas: Canvas) => canvas.findByRole("complementary", { name: "Row" });
const isClosed = (canvas: Canvas) =>
  waitFor(() => expect(canvas.queryByRole("complementary", { name: "Row" })).toBeNull());
const shows = async (beside: HTMLElement, title: string, place?: string) => {
  await waitFor(() =>
    expect(within(beside).getByRole("textbox", { name: "Page title" })).toHaveValue(title),
  );
  if (place) await within(beside).findByRole("heading", { name: place, level: 2 });
};
const step = (beside: HTMLElement, name: "Next row" | "Previous row") =>
  within(beside).getByRole("button", { name });
const rowOf = (canvas: Canvas, title: string) => canvas.findByRole("link", { name: title });

const whole = (element: Element) => getComputedStyle(element).getPropertyValue("--view-whole");

/** "Open" at a title opens the row, the list stays as it was, and Esc goes back to it. */
export const BesideATable = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, step: part }) => {
    const width = (await table(canvas)).offsetWidth;
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    await shows(beside, mended, "2 of 10");
    await expect(rowTitles(canvas)).toEqual(titles);
    await expect((await table(canvas)).offsetWidth).toBe(width);
    await expect(await rowOf(canvas, mended)).toHaveAttribute("aria-current", "true");
    await expect(beside).toContainElement(document.activeElement as HTMLElement);
    await part(
      "The table alone has its width, so a drag of an edge styles no row anew",
      async () => {
        const rows = (await rowOf(canvas, mended)).closest("table")!;
        await expect(whole(rows)).toMatch(/px$/);
        await expect([...rows.querySelectorAll("*")].filter(whole)).toEqual([]);
      },
    );
    await part("The next one, and back", async () => {
      await userEvent.click(step(beside, "Next row"));
      await shows(beside, ordered, "3 of 10");
      await expect(step(beside, "Next row")).toHaveFocus();
      await expect(await rowOf(canvas, mended)).not.toHaveAttribute("aria-current");
      await userEvent.click(step(beside, "Previous row"));
      await userEvent.click(step(beside, "Previous row"));
      await shows(beside, pruned, "1 of 10");
      await expect(step(beside, "Previous row")).toBeDisabled();
    });
    await part("Another title takes its place", async () => {
      await openFromTable(canvas, userEvent, last);
      await shows(beside, last, "10 of 10");
      await expect(step(beside, "Next row")).toBeDisabled();
    });
    await part("By key", async () => {
      await userEvent.keyboard("{Alt>}k{/Alt}");
      await shows(beside, titles.at(-2)!, "9 of 10");
      await userEvent.keyboard("{Alt>}j{/Alt}");
      await shows(beside, last, "10 of 10");
    });
  },
});

/** Esc closes it, at its place in the list. */
export const ClosedAgain = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    await userEvent.click(step(await card(canvas), "Next row"));
    await shows(await card(canvas), ordered);
    await pressEsc();
    await isClosed(canvas);
    await waitFor(async () => expect(await rowOf(canvas, ordered)).toHaveFocus());
  },
});

/** The list goes on at the next one. */
export const DeletedThere = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    await userEvent.click(within(beside).getByRole("button", { name: `More for ${mended}` }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await isClosed(canvas);
    await waitFor(async () => expect(await rowOf(canvas, ordered)).toHaveFocus());
  },
});

const onlyOpen = gardenJobs({
  views: [{ name: "Open", filters: [{ property: jobs.done.id, test: "unticked" }] }],
});

/** One that fits the View no more stays until the person goes on, and the next one is the next. */
export const GoneThroughAFilter = meta.story({
  ...onlyOpen,
  play: async ({ canvas, userEvent }) => {
    const open = titles.filter((title) => title !== pruned && title !== "Turn the compost");
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    await shows(beside, mended, "1 of 8");
    await userEvent.click(within(beside).getByRole("checkbox", { name: `Done of ${mended}` }));
    await waitFor(() =>
      expect(within(beside).getByRole("checkbox", { name: `Done of ${mended}` })).toBeChecked(),
    );
    await expect(rowTitles(canvas)).toEqual(open);
    await shows(beside, mended, "1 of 8");
    await userEvent.click(step(beside, "Next row"));
    await shows(beside, ordered);
    await userEvent.click(within(beside).getByRole("textbox", { name: "Page title" }));
    await waitFor(() => expect(rowTitles(canvas)).toEqual(open.slice(1)));
    await shows(beside, ordered, "1 of 7");
  },
});

/** The person has gone on elsewhere, and the row stays open though its View has it no more. */
export const FitsNoMore = meta.story({
  ...onlyOpen,
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    await userEvent.click(within(beside).getByRole("checkbox", { name: `Done of ${mended}` }));
    await userEvent.click(canvas.getAllByRole("textbox", { name: "Page title" })[0]!);
    await waitFor(() => shows(beside, mended, "Not in this View"));
    await expect(step(beside, "Next row")).toBeEnabled();
  },
});

/** Its columns one after the other, and the card's fill in its column. */
export const BesideABoard = meta.story({
  ...gardenJobs({
    rows: tenTasks,
    properties: eachPicked,
    views: [{ name: "Board", layout: "board", by: picked.state.id, shown: [picked.size.id] }],
  }),
  play: async ({ canvas, userEvent }) => {
    const board = await canvas.findByRole("tabpanel", { name: "Board" });
    const inBoard = within(board).getAllByRole("link");
    await userEvent.click(inBoard[0]!);
    const beside = await card(canvas);
    await within(beside).findByRole("heading", { name: "1 of 10" });
    await userEvent.click(step(beside, "Next row"));
    await waitFor(() => expect(inBoard[1]).toHaveAttribute("aria-current", "true"));
  },
});

const inLayout = (view: Omit<SampleView, "name">) =>
  gardenJobs({ rows: tenTasks, properties: eachPicked, views: [{ name: "Jobs", ...view }] });

/** Opens the first two rows there one after the other, and answers with how far the Page went sideways by each. */
async function goThrough(
  canvas: Canvas,
  userEvent: Pick<UserEventObject, "click">,
): Promise<number[]> {
  const title = await canvas.findByRole("textbox", { name: "Page title" });
  const { left } = title.getBoundingClientRect();
  const wentBy = async () => {
    // It would go there with the next frame.
    await new Promise((drawn) => requestAnimationFrame(drawn));
    return left - title.getBoundingClientRect().left;
  };
  const [first, second] = await waitFor(() => {
    const all = titlesIn(canvas);
    expect(all.length).toBeGreaterThan(1);
    return all;
  });
  await userEvent.click(first!);
  const beside = await card(canvas);
  await waitFor(() => expect(first).toHaveAttribute("aria-current", "true"));
  const byFirst = await wentBy();
  await userEvent.click(step(beside, "Next row"));
  await waitFor(() => expect(second).toHaveAttribute("aria-current", "true"));
  return [byFirst, await wentBy()];
}
const titlesIn = (canvas: Canvas) =>
  [...canvas.getByRole("tabpanel").querySelectorAll("a[data-row-title]")] as HTMLElement[];
const fill = (element: Element) => getComputedStyle(element).backgroundColor;

export const BesideAList = meta.story({
  ...inLayout({ layout: "list", shown: [picked.state.id] }),
  play: async ({ canvas, userEvent }) => {
    await expect(await goThrough(canvas, userEvent)).toEqual([0, 0]);
  },
});

/** Its bar stands out on the filled line. */
export const BesideATimeline = meta.story({
  ...gardenJobs({
    views: [{ name: "Jobs", layout: "timeline", on: jobs.due.id }],
  }),
  play: async ({ canvas, userEvent }) => {
    await expect(await goThrough(canvas, userEvent)).toEqual([0, 0]);
    const chosen = titlesIn(canvas)[1]!;
    await expect(fill(chosen.querySelector("[data-bar]")!)).not.toBe(fill(chosen));
  },
});

export const BesideACalendar = meta.story({
  ...gardenJobs({ views: [{ name: "Jobs", layout: "calendar", on: jobs.due.id, opens: "side" }] }),
  play: async ({ canvas, userEvent }) => {
    await goThrough(canvas, userEvent);
  },
});

/** Only for a card that starts under the row does the Page go sideways. */
export const BesideAGallery = meta.story({
  ...inLayout({ layout: "gallery", shown: [picked.state.id], opens: "side" }),
  play: async ({ canvas, userEvent }) => {
    await expect(await goThrough(canvas, userEvent)).toEqual([0, 0]);
    await userEvent.click(step(await card(canvas), "Next row"));
    const third = titlesIn(canvas)[2]!;
    await waitFor(() => expect(third).toHaveAttribute("aria-current", "true"));
    await waitFor(() => expect(canvas.getAllByRole("main")[0]!.scrollLeft).toBeGreaterThan(0));
  },
});

export const BesideAFeed = meta.story({
  ...inLayout({ layout: "feed", shown: [picked.state.id] }),
  play: async ({ canvas, userEvent }) => {
    await expect(await goThrough(canvas, userEvent)).toEqual([0, 0]);
  },
});

/** As narrow as it goes: the empty Page's words stay on their line. */
export const AtItsNarrowest = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    useSideWidth.setState({ row: 360 });
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    await shows(beside, mended, "2 of 10");
    await expect(beside.getBoundingClientRect().width).toBe(360);
    await within(beside).findByRole("button", { name: "Ask Claude to write it" });
  },
});

/** A row that isn't drawn yet comes into sight as a step leads to it. */
export const PastWhatShows = meta.story({
  ...gardenJobs({ rows: sixtyRows }),
  play: async ({ canvas, userEvent }) => {
    const shown = await waitFor(() => {
      const all = rowTitles(canvas);
      expect(all).toHaveLength(50);
      return all;
    });
    await openFromTable(canvas, userEvent, shown.at(-1)!);
    const beside = await card(canvas);
    await within(beside).findByRole("heading", { name: "50 of 60" });
    await userEvent.click(step(beside, "Next row"));
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(51));
    await waitFor(async () => {
      const { bottom } = (await rowOf(canvas, sixtyRows[50]!.page.title)).getBoundingClientRect();
      await expect(bottom).toBeLessThan(window.innerHeight + 1);
    });
  },
});

/** One place beside a Page: a row takes that of the chat, which is there again once it closes. */
export const InPlaceOfAChat = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent, step: part }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "Ask Claude" }));
    await canvas.findByRole("complementary", { name: "Chat" });
    await openFromTable(canvas, userEvent, pruned);
    const beside = await card(canvas);
    await expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull();
    await userEvent.click(within(beside).getByRole("button", { name: "Close the row" }));
    await canvas.findByRole("complementary", { name: "Chat" });
    await part("A chat about the row stands beside its page", async () => {
      await openFromTable(canvas, userEvent, mended);
      const again = await card(canvas);
      await userEvent.click(
        within(again).getByRole("button", { name: "Ask Claude about this row" }),
      );
      const chat = await canvas.findByRole("complementary", { name: "Chat" });
      await isClosed(canvas);
      await expect(await canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(mended);
      await expect(within(chat).getByRole("list", { name: "Context" })).toHaveTextContent(mended);
      await userEvent.click(within(chat).getByRole("button", { name: "Close the chat" }));
      await shows(await card(canvas), mended, "2 of 10");
    });
  },
});

/** Its "…" is about the row, whose history stands beside its page. */
export const ItsHistory = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    await userEvent.click(within(beside).getByRole("button", { name: `More for ${mended}` }));
    const items = (await screen.findAllByRole("menuitem")).map(({ textContent }) => textContent);
    await expect(items.some((item) => item?.startsWith("Full width"))).toBe(false);
    await userEvent.click(screen.getByRole("menuitem", { name: "History" }));
    await canvas.findByRole("complementary", { name: "History" });
    await userEvent.click(canvas.getByRole("button", { name: "Close the history" }));
    await shows(await card(canvas), mended, "2 of 10");
  },
});

const {
  id: _id,
  position: _at,
  ...inText
} = newView({ name: "", shown: [jobs.who.id, jobs.due.id] }, 0, "");
const plan: Page = samplePage(pageIds.plan, "Beds for next year", 50);
const inAPage = writingOn(
  plan,
  docOf(heading(1, "What is to do"), line("All of it before March."), {
    type: "view",
    attrs: { database: databasePage.id, ...inText, name: null },
  }),
);

/** A View in a Page's text has its rows beside that Page. */
export const BesideAPage = meta.story({
  ...inAPage,
  beforeEach: ({ loaded }: { loaded: Loaded }) => {
    const undo = inAPage.beforeEach({ loaded });
    const queryClient = loaded.queryClient as QueryClient;
    queryClient.setQueryData(pagesQuery.queryKey, [
      plan,
      databasePage,
      ...tenRows.map(({ page }) => page),
    ]);
    seedDatabase(queryClient, databasePage.id, setupOf([jobs.who, jobs.due]), tenRows);
    seedToday(queryClient);
    return undo;
  },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    await shows(beside, mended, "2 of 10");
    await expect(canvas.getAllByRole("textbox", { name: "Page title" })[0]).toHaveValue(plan.title);
  },
});

/** It covers the list there, and has the same steps. */
export const OnAPhone = meta.story({
  ...gardenJobs(),
  globals: { viewport: phone.viewport },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: new RegExp(`^${mended}`) }));
    const beside = await card(canvas);
    await shows(beside, mended, "2 of 10");
    await expect(beside.getBoundingClientRect().width).toBe(window.innerWidth);
    await userEvent.click(step(beside, "Next row"));
    await shows(beside, ordered, "3 of 10");
  },
});

export const InGerman = meta.story({
  ...gardenJobs(),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    const beside = await canvas.findByRole("complementary", { name: "Zeile" });
    await within(beside).findByRole("heading", { name: "2 von 10" });
  },
});

/** The link names the row's own page, for a press with Ctrl and for copying it. */
export const ItsOwnAddress = meta.story({
  ...gardenJobs(),
  play: async ({ canvas }) => {
    await expect(await rowOf(canvas, mended)).toHaveAttribute("href", `/pages/${idOf("ba", 2)}`);
  },
});

/** Where each of these stands in the window. */
const placesIn = (all: Iterable<Element>) =>
  [...all].map((each) => {
    const { left, top, width } = each.getBoundingClientRect();
    return [left, top, width].map(Math.round);
  });

/**
 * As in Notion: no row, no column and no title moves as the row opens. The table goes on under
 * the panel and scrolls sideways by itself, and only what is pressed over it comes into sight:
 * on one line, with the Views it has no room for in a menu.
 */
export const OnlyTheControlsMove = meta.story({
  ...gardenJobs({
    views: ["Everything", "This week", "Kim's jobs", "Not done yet", "By the bed"].map((name) => ({
      name,
    })),
  }),
  play: async ({ canvas, userEvent, step: part }) => {
    await table(canvas);
    const stays = () => [
      canvas.getAllByRole("textbox", { name: "Page title" })[0]!,
      // The last one of a line is the "+" for a property, which stays in sight.
      ...canvas.getByRole("table").querySelectorAll("tr > :not(:last-child)"),
    ];
    const before = placesIn(stays());
    const pills = () =>
      within(canvas.getByRole("tablist", { name: "Views" })).getAllByRole("tab").length;
    await expect(pills()).toBe(5);
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    const edge = beside.getBoundingClientRect().left;
    await waitFor(() => expect(pills()).toBeLessThan(5));
    await expect(placesIn(stays())).toEqual(before);
    await part("What is pressed over the rows is in sight, on one line", async () => {
      const add = within(canvas.getAllByRole("main")[0]!).getAllByRole("button", {
        name: "New row",
      })[0]!;
      const first = canvas.getByRole("tab", { name: "Everything" });
      await expect(add.getBoundingClientRect().right).toBeLessThan(edge);
      await expect(canvas.getByRole("button", { name: "Filter" })).toBeVisible();
      const [one, other] = [add, first].map((each) => each.getBoundingClientRect());
      await expect(Math.abs(one!.top + one!.bottom - other!.top - other!.bottom)).toBeLessThan(4);
    });
    await part("The table is scrolled by itself, up to its last column", async () => {
      const region = canvas.getByRole("region", { name: "Everything" });
      await expect(Math.round(region.getBoundingClientRect().right)).toBe(Math.round(edge));
      await expect(region.scrollWidth).toBeGreaterThan(region.clientWidth);
    });
    await part("A View from the menu takes its place among the pills", async () => {
      await userEvent.click(canvas.getByRole("button", { name: /^\d more$/ }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "By the bed" }));
      await expect(
        await canvas.findByRole("tab", { name: "By the bed", selected: true }),
      ).toBeVisible();
    });
    await part("Closed, all of it is as it was", async () => {
      await userEvent.click(canvas.getByRole("button", { name: "Close the row" }));
      await isClosed(canvas);
      await waitFor(() => expect(pills()).toBe(5));
      await userEvent.click(canvas.getByRole("tab", { name: "Everything" }));
      await expect(placesIn(stays())).toEqual(before);
    });
    await openFromTable(canvas, userEvent, mended);
    await card(canvas);
  },
});

/**
 * While its edge is dragged only the panel moves, over the Page. That is laid out once, as the edge is
 * let go of: with many tables each time takes longer than a frame, and the panel lags.
 */
export const DraggedBesideATable = meta.story({
  ...gardenJobs({
    views: ["Everything", "This week", "Kim's jobs", "Not done yet"].map((name) => ({ name })),
  }),
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    const more = await canvas.findByRole("button", { name: /^\d more$/ });
    const filter = canvas.getAllByRole("button", { name: "Filter" })[0]!;
    const rows = canvas.getByRole("table");
    const title = within(rows).getAllByRole("columnheader")[0]!;
    const places = () =>
      [filter, more, rows, title].map((element) => {
        const { left, width } = element.getBoundingClientRect();
        return [Math.round(left), Math.round(width)];
      });
    const before = places();
    const pills = canvas.getByRole("tablist", { name: "Views" });
    let measured = 0;
    const seen = new MutationObserver((records) => (measured += records.length));
    seen.observe(pills, { attributeFilter: ["hidden"], subtree: true });
    const edge = within(beside).getByRole("separator", { name: "Width of the row" });
    const { left, right, width } = beside.getBoundingClientRect();
    const to = (clientX: number) => ({ target: edge, coords: { clientX } });
    await userEvent.pointer([{ keys: "[MouseLeft>]", ...to(left) }]);
    for (const by of [40, -40, 80]) {
      await userEvent.pointer([to(left + by)]);
      // What measures the line does so after the layout of this frame.
      await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
      const now = beside.getBoundingClientRect();
      await expect(Math.round(now.width)).toBe(Math.round(width - by));
      await expect(Math.round(now.right)).toBe(Math.round(right));
      await expect(places()).toEqual(before);
    }
    await expect(measured).toBe(0);
    seen.disconnect();
    await userEvent.pointer([{ keys: "[/MouseLeft]", ...to(left + 80) }]);
    // Now the line goes along with it, and what is read is where it was.
    await waitFor(() =>
      expect(Math.round(filter.getBoundingClientRect().left)).toBe(before[0]![0]! + 80),
    );
    await expect(Math.round(beside.getBoundingClientRect().width)).toBe(Math.round(width - 80));
    await expect(places().slice(2)).toEqual(before.slice(2));
    await expect(Math.round(rows.parentElement!.parentElement!.getBoundingClientRect().right)).toBe(
      Math.round(beside.getBoundingClientRect().left),
    );
  },
});

/** Closed by a key in the middle of a drag, the Page has all the room again. */
export const ClosedWhileDragged = meta.story({
  ...gardenJobs(),
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    const edge = within(beside).getByRole("separator", { name: "Width of the row" });
    const { left } = beside.getBoundingClientRect();
    const rows = (await rowOf(canvas, mended)).closest("table")!;
    await waitFor(() => expect(whole(rows)).toMatch(/px$/));
    const to = (clientX: number) => ({ target: edge, coords: { clientX } });
    await userEvent.pointer([{ keys: "[MouseLeft>]", ...to(left) }, to(left + 40)]);
    const both = beside.closest("[data-page-and-beside]")!;
    await expect(both).toHaveAttribute("data-held");
    // Whoever drags it does so for longer than the Page takes to be laid out.
    await settled();
    await pressEsc();
    await isClosed(canvas);
    await expect(both).not.toHaveAttribute("data-held");
    await waitFor(() => expect(whole(rows)).toBe(""));
  },
});

/** The columns of a board are as wide as before too, and it scrolls by itself. */
export const NoColumnOfABoardMoves = meta.story({
  ...gardenJobs({
    rows: tenTasks,
    properties: eachPicked,
    views: [{ name: "Board", layout: "board", by: picked.state.id }],
  }),
  play: async ({ canvas, userEvent }) => {
    const board = await canvas.findByRole("region", { name: "Board" });
    const columns = () => placesIn(within(board).getAllByRole("list"));
    const before = columns();
    await userEvent.click(within(board).getAllByRole("link")[0]!);
    const beside = await card(canvas);
    await expect(columns()).toEqual(before);
    await expect(Math.round(board.getBoundingClientRect().right)).toBe(
      Math.round(beside.getBoundingClientRect().left),
    );
    await expect(board.scrollWidth).toBeGreaterThan(board.clientWidth);
  },
});

/** In a small window with the sidebar the list keeps what it takes to go through it. */
export const InASmallWindow = meta.story({
  ...gardenJobs(),
  globals: { viewport: { value: "small-window" } },
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    const beside = await card(canvas);
    await shows(beside, mended, "2 of 10");
    const filter = canvas.getByRole("button", { name: "Filter" });
    await expect(filter.getBoundingClientRect().right).toBeLessThan(
      beside.getBoundingClientRect().left,
    );
    const more = within(canvas.getAllByRole("banner")[0]!).getByRole("button", {
      name: "More for Jobs in the garden",
    });
    await expect(more.getBoundingClientRect().right).toBeLessThan(
      beside.getBoundingClientRect().left,
    );
  },
});
