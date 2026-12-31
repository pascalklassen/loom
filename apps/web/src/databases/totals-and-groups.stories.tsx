import { titleColumn, type View, type ViewCondition } from "@loom/contract";
import { viewsOf } from "@loom/databases";
import { settling } from "@loom/ui/lib/motion";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  dragging,
  gardenJobs,
  known,
  nameIn,
  phone,
  value,
  valueOf,
  newPage,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  buying,
  fiveToBuy,
  jobs,
  nine,
  optionIn,
  picked,
  property,
  sixtyRows,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// What a table adds up: a line of totals under its columns, and its rows in groups, each
// with its own. A filter that asks for a number is here too.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const properties = [picked.state, picked.size, jobs.due, jobs.hours, jobs.done];
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
const [mend, order] = [rows[1]!, rows[2]!];
const totals: View["totals"] = [
  { property: titleColumn, total: "count" },
  { property: jobs.hours.id, total: "sum" },
  { property: jobs.due.id, total: "earliest" },
  { property: jobs.done.id, total: "ticked" },
];
const bySize = { property: picked.size.id };
const byMonth = { property: jobs.due.id, step: "month" as const };

/** The jobs in the garden in one table that asks for this. */
const jobsIn = (
  asked: Partial<SampleView> = {},
  more: Omit<Parameters<typeof gardenJobs>[0], "views"> = {},
) => gardenJobs({ rows, properties, views: [{ name: "Jobs", ...asked }], ...more });

const viewNow = (loaded: Loaded): View => viewsOf(known(loaded).setup)[0]!;
const foot = (canvas: Canvas) => canvas.findByRole("group", { name: "Totals" });
const totalOf = async (canvas: Canvas, name: string) =>
  within(await foot(canvas)).findByRole("button", { name: new RegExp(`^Total of ${name}:`) });
const more = (canvas: Canvas) => canvas.findByRole("button", { name: "More for the View Jobs" });
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
/** Goes on into a menu's own menu, by the keyboard: a pointer would have to wait for it. */
const into = async (userEvent: UserEvent, name: string | RegExp) => {
  (await item(name)).focus();
  await userEvent.keyboard("{ArrowRight}");
};
type UserEvent = { keyboard: (keys: string) => Promise<unknown> };
/** The titles alone: a group's name is over its rows as theirs is before their values. */
const titles = (canvas: Canvas) =>
  canvas
    .getAllByRole("link")
    .flatMap((each: HTMLElement) =>
      each.matches("th [data-row-title]") ? (each.textContent ?? []) : [],
    );
/** The line over a group. */
const group = (canvas: Canvas, name: string) =>
  canvas.findByRole("button", { name: new RegExp(`^${name} \\d+ rows?$`) });
const groupNames = (canvas: Canvas) =>
  canvas
    .getAllByRole("button", { name: / \d+ rows?$/ })
    .map((each: HTMLElement) => each.getAttribute("title"));

/** A line of totals under the table, each under its column. */
export const Totals = meta.story({
  ...jobsIn({ totals }),
  play: async ({ canvas }) => {
    await expect(await totalOf(canvas, "Title")).toHaveTextContent("Count10");
    const sum = await totalOf(canvas, "Hours");
    await expect(sum).toHaveTextContent("Sum30,5");
    // The column is as wide as its total needs.
    const label = within(sum).getByText("Sum");
    await waitFor(() => expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth));
    await expect(await totalOf(canvas, "Due")).toHaveTextContent("Earliest5 Dec");
    await expect(await totalOf(canvas, "Done")).toHaveTextContent("Checked2");
    // A Choice can be counted, and nothing is asked of it yet.
    await expect(await totalOf(canvas, "Size")).toHaveTextContent("Total");
  },
});

const rightOf = (each: Element) => each.getBoundingClientRect().right;
/** The line stays in sight while a long table goes on under it, and goes along sideways. */
export const TotalsOfAWideTable = meta.story({
  ...gardenJobs({
    rows: sixtyRows,
    properties: nine,
    views: [{ name: "Jobs", totals: [{ property: jobs.hours.id, total: "sum" }] }],
  }),
  play: async ({ canvas }) => {
    const total = await totalOf(canvas, "Hours");
    await expect(total.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
    const sideways = canvas.getByRole("region", { name: "Jobs" });
    const over = sideways.querySelector(`thead [data-column="${jobs.hours.id}"]`)!;
    for (const to of [120, 300, 0]) {
      sideways.scrollLeft = to;
      await waitFor(() =>
        expect(Math.abs(rightOf(total.parentElement!) - rightOf(over))).toBeLessThan(2),
      );
    }
  },
});

/** A press on one gives the others that its column can have. */
export const TotalPicked = meta.story({
  ...jobsIn({ totals }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await totalOf(canvas, "Hours"));
    await waitFor(async () => expect(await item("Average")).toBeVisible());
    await expect(await item(/^Sum/)).toContainElement(body().getByLabelText("Now"));
    await userEvent.click(await item("Average"));
    await waitFor(async () =>
      expect(await totalOf(canvas, "Hours")).toHaveTextContent("Average3,81"),
    );
    await expect(viewNow(loaded).totals).toContainEqual({
      property: jobs.hours.id,
      total: "average",
    });
  },
});

/** The menu of a total, open. */
export const TotalsToPick = meta.story({
  ...jobsIn({ totals }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await totalOf(canvas, "Hours"));
    await waitFor(async () => expect(await item("Average")).toBeVisible());
  },
});

/** The first one comes from its column's menu, and brings the line with it. */
export const FirstTotal = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent }) => {
    const name = await nameIn(canvas, "Hours");
    await expect(canvas.queryByRole("group", { name: "Totals" })).toBeNull();
    await userEvent.click(name);
    await into(userEvent, "Total");
    await userEvent.click(await item("Sum"));
    await waitFor(async () => expect(await totalOf(canvas, "Hours")).toHaveTextContent("Sum30,5"));
  },
});

/** "Totals" in the View's "…" has all of them, as lines to change, add and remove. */
export const TotalsInTheirPanel = meta.story({
  ...jobsIn({ totals: totals.slice(0, 2) }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await more(canvas));
    await userEvent.click(await item("Totals"));
    const panel = within(await body().findByRole("dialog", { name: "Totals" }));
    await expect(await panel.findByRole("button", { name: "Total of Rows: Count" })).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Add a total" }));
    await userEvent.click(await item("Due"));
    await waitFor(() =>
      expect(panel.getByRole("button", { name: "Total of Due: Earliest" })).toBeVisible(),
    );
    await userEvent.click(panel.getByRole("button", { name: "Remove the total of Hours" }));
    await waitFor(() => expect(viewNow(loaded).totals).toEqual([totals[0], totals[2]]));
  },
});

const once = property(26, "Paid", "number", { look: "euro" });
/** One that can't be worked out for a row names that row in its menu. */
export const TotalThatFails = meta.story({
  ...gardenJobs({
    rows: fiveToBuy,
    properties: [buying.price, buying.amount, buying.each, once],
    views: [
      {
        name: "Jobs",
        totals: [
          { property: buying.price.id, total: "sum" },
          { property: buying.each.id, total: "sum" },
          { property: once.id, total: "average" },
        ],
      },
    ],
  }),
  play: async ({ canvas, userEvent }) => {
    await expect(await totalOf(canvas, "Price")).toHaveTextContent("Sum145,60 €");
    // Nothing is in it, so there is no average, which is no failure.
    await expect(await totalOf(canvas, "Paid")).toHaveTextContent(/Average$/);
    const failed = await totalOf(canvas, "For one");
    await expect(failed).toHaveTextContent("#DIV/0!");
    await userEvent.click(failed);
    await expect(await body().findByText(/^“Garden twine”: It divides by 0/)).toBeVisible();
  },
});

/** The rows of each size, with the totals of each beside its name. */
export const GroupsByAChoice = meta.story({
  ...jobsIn({ groups: bySize, totals }),
  play: async ({ canvas }) => {
    await group(canvas, "Small");
    await expect(groupNames(canvas)).toEqual(["Small", "Half a day", "A weekend", "No Size"]);
    await expect(titles(canvas).slice(0, 2)).toEqual(["Order seed potatoes", "Turn the compost"]);
    const line = (await group(canvas, "A weekend")).closest("tr")!;
    await expect(line).toHaveTextContent("Sum 18");
    await expect(await totalOf(canvas, "Hours")).toHaveTextContent("Sum30,5");
  },
});

/** Days stand in their months, the first one first, and those without a day last. */
export const GroupsByMonth = meta.story({
  ...jobsIn({ groups: { ...byMonth, step: "quarter" }, totals }),
  play: async ({ canvas, userEvent, loaded }) => {
    await group(canvas, "Q4 2026");
    await expect(groupNames(canvas)).toEqual(["Q4 2026", "Q1 2027", "No Due"]);
    await userEvent.click(await more(canvas));
    await into(userEvent, "One group for each");
    await userEvent.click(await item("Month"));
    await group(canvas, "December 2026");
    await expect(groupNames(canvas)).toEqual([
      "December 2026",
      "January 2027",
      "March 2027",
      "No Due",
    ]);
    await expect(viewNow(loaded).groups).toEqual(byMonth);
  },
});

/** "Group by" in the View's "…" puts the rows together, and takes them apart again. */
export const GroupedFromItsMenu = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await more(canvas));
    await into(userEvent, "Group by");
    await userEvent.click(await item("State"));
    await group(canvas, "Under way");
    await userEvent.click(await more(canvas));
    await into(userEvent, "Group by");
    await userEvent.click(await item("None"));
    await waitFor(() => expect(canvas.queryByRole("button", { name: /^Under way/ })).toBeNull());
  },
});

const someFolded = [optionIn(picked.size, "Small").id, "none"];
/** A folded group is its line alone, with its count and totals. */
export const FoldedGroups = meta.story({
  ...jobsIn({ groups: bySize, totals, folded: someFolded }),
  play: async ({ canvas, userEvent }) => {
    await expect(await group(canvas, "Small")).toHaveAttribute("aria-expanded", "false");
    await expect(titles(canvas)).not.toContain("Turn the compost");
    await userEvent.click(await group(canvas, "A weekend"));
    await waitFor(() => expect(titles(canvas)).not.toContain("Mend the fence"));
    (await group(canvas, "Small")).focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(titles(canvas)).toContain("Turn the compost"));
    await expect(await group(canvas, "Small")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(await group(canvas, "Half a day"));
    await waitFor(() => expect(titles(canvas)).toEqual([]));
  },
});

const topOf = (element: Element) => element.getBoundingClientRect().top;
const copies = () => document.querySelectorAll("[data-slot=leaving]");
const oneOpen = jobsIn({ groups: bySize, totals });
/** Its rows are gone at once; the groups under it close up over a copy of them. */
export const AGroupMovesAsItFolds = meta.story({
  ...oneOpen,
  parameters: { ...oneOpen.parameters, moves: true },
  play: async ({ canvas, userEvent }) => {
    const small = await group(canvas, "Small");
    const next = topOf(await group(canvas, "Half a day"));
    await userEvent.click(small);
    await waitFor(() => expect(titles(canvas)).not.toContain("Turn the compost"));
    await expect(copies()).toHaveLength(1);
    await expect(copies()[0]).toHaveTextContent("Turn the compost");
    await settling(document.body);
    await waitFor(() => expect(copies()).toHaveLength(0));
    await expect(topOf(await group(canvas, "Half a day"))).toBeLessThan(next - 40);
    await userEvent.click(small);
    await settling(document.body);
    await expect(topOf(await group(canvas, "Half a day"))).toBeCloseTo(next, 0);
  },
});

/** Each group has a line of its own for rows that are typed. */
export const TypedInAGroup = meta.story({
  ...jobsIn({ groups: bySize }),
  play: async ({ canvas, userEvent }) => {
    const there = await group(canvas, "Half a day");
    await userEvent.click(canvas.getByRole("button", { name: "Add a row in Half a day" }));
    await userEvent.keyboard("Paint the shed{Enter}Oil the gate{Enter}{Enter}");
    const last = await canvas.findByRole("link", { name: "Oil the gate" });
    await waitFor(() => expect(last).toHaveFocus());
    const its = within(last.closest("tbody")!);
    await expect(last.closest("tbody")).toContainElement(there);
    await expect(
      its
        .getAllByRole("rowheader")
        .slice(-2)
        .map(({ textContent }) => textContent),
    ).toEqual([expect.stringContaining("Paint the shed"), expect.stringContaining("Oil the gate")]);
  },
});

/** A row that is made in a group is in it from the start. */
export const NewInAGroup = meta.story({
  ...jobsIn({ groups: bySize }),
  play: async ({ canvas, userEvent, loaded }) => {
    await group(canvas, "Half a day");
    await userEvent.click(canvas.getByRole("button", { name: "New in Half a day" }));
    await newPage(canvas);
    await userEvent.keyboard("Paint the shed");
    const made = await canvas.findByRole("link", { name: "Paint the shed" });
    await expect(made.closest("tbody")).toContainElement(await group(canvas, "Half a day"));
    await expect(
      known(loaded).rows.some(
        ({ values }) => values[picked.size.id] === optionIn(picked.size, "Half a day").id,
      ),
    ).toBe(true);
  },
});

/** Dropped among the rows of another group, a row takes the value of that one and its place. */
export const RowDraggedIntoAGroup = meta.story({
  ...jobsIn({ groups: bySize }),
  play: async ({ canvas, loaded }) => {
    await group(canvas, "Small");
    const lineOf = (title: string) => canvas.getByRole("link", { name: title }).closest("tr")!;
    const drag = dragging(lineOf("Mend the fence"), lineOf("Turn the compost"), { y: 3 });
    await drag.over();
    drag.drop();
    await waitFor(() =>
      expect(valueOf(loaded, mend, picked.size)).toBe(optionIn(picked.size, "Small").id),
    );
    await waitFor(() =>
      expect(titles(canvas).slice(0, 3)).toEqual([
        "Order seed potatoes",
        "Mend the fence",
        "Turn the compost",
      ]),
    );
  },
});

/** Alt and an arrow has it go to the next group, and its menu to any. */
export const RowMovedByTheKeyboard = meta.story({
  ...jobsIn({ groups: bySize }),
  play: async ({ canvas, userEvent, loaded }) => {
    const row = await canvas.findByRole("link", { name: "Order seed potatoes" });
    row.focus();
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() =>
      expect(valueOf(loaded, order, picked.size)).toBe(optionIn(picked.size, "Half a day").id),
    );
    await waitFor(() =>
      expect(canvas.getByRole("link", { name: "Order seed potatoes" })).toHaveFocus(),
    );
    await userEvent.click(canvas.getByRole("button", { name: "More for Order seed potatoes" }));
    await into(userEvent, /^Change Size/);
    await userEvent.click(await item("No Size"));
    await waitFor(() => expect(valueOf(loaded, order, picked.size)).toBeUndefined());
  },
});

/** What puts a row elsewhere leaves it where it is until the person is at something else. */
export const RowStaysInItsGroup = meta.story({
  ...jobsIn({ groups: { property: jobs.done.id } }),
  play: async ({ canvas, userEvent }) => {
    await group(canvas, "Not Done");
    const groupIn = (title: string) =>
      canvas.getByRole("link", { name: title }).closest("tbody")!.querySelector("button")!.title;
    await userEvent.click(await canvas.findByRole("checkbox", { name: "Done of Mend the fence" }));
    await waitFor(async () => expect(await group(canvas, "Done")).toHaveTextContent("3"));
    await expect(groupIn("Mend the fence")).toBe("Not Done");
    await userEvent.click(await value(canvas, "Hours of Plan the beds"));
    await waitFor(() => expect(groupIn("Mend the fence")).toBe("Done"));
  },
});

/** Under twenty rows of a group stands how to see more of it. Its count and totals are of all. */
export const LongGroups = meta.story({
  ...gardenJobs({
    rows: sixtyRows.map((row, index) => ({
      ...row,
      values: { ...row.values, ...(index % 3 === 0 ? { [jobs.done.id]: true } : {}) },
    })),
    properties: [jobs.done, jobs.who, jobs.hours],
    views: [
      {
        name: "Jobs",
        groups: { property: jobs.done.id },
        totals: [{ property: jobs.hours.id, total: "sum" }],
      },
    ],
  }),
  play: async ({ canvas, userEvent }) => {
    await expect(await group(canvas, "Not Done")).toHaveTextContent("40");
    await expect(titles(canvas)).toHaveLength(40);
    await userEvent.click(canvas.getByRole("button", { name: "Show 20 more in Not Done" }));
    await waitFor(() => expect(titles(canvas)).toHaveLength(60));
    // The page scrolls, and the window around it doesn't.
    const window = document.scrollingElement!;
    await expect(window.scrollHeight).toBe(window.clientHeight);
    // What the focus goes to isn't under the line of totals.
    const line = (await foot(canvas)).getBoundingClientRect();
    const links = canvas
      .getAllByRole("link")
      .filter((each: HTMLElement) => each.matches("th [data-row-title]"));
    const under = links.find(
      (each: HTMLElement) => each.getBoundingClientRect().bottom > line.top,
    )!;
    links[links.indexOf(under) - 1]!.focus();
    for (let tabs = 0; tabs < 9 && document.activeElement !== under; tabs++) {
      await userEvent.tab();
    }
    await expect(under).toHaveFocus();
    const bottom = () => under.getBoundingClientRect().bottom;
    await waitFor(() => expect(bottom()).toBeLessThanOrEqual(line.top));
  },
});

/** Without rows there is no line, and nothing to put together. */
export const NoRowsToTotal = meta.story({
  ...jobsIn({ totals, groups: bySize }, { rows: [] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No rows yet.")).toBeVisible();
    await expect(canvas.queryByRole("group", { name: "Totals" })).toBeNull();
  },
});

/** Where there is room for a list only, the totals are lines under it. */
export const TotalsOnAPhone = meta.story({
  ...jobsIn({ totals }, { rows: rows.slice(0, 5) }),
  globals: phone,
  play: async ({ canvas }) => {
    const list = await canvas.findByRole("list", { name: "Totals" });
    await expect(
      within(list)
        .getAllByRole("listitem")
        .map((each) => each.textContent),
    ).toEqual(["Count: 5", "Hours: 15", "Earliest Due: 5 Dec", "Done: 2"]);
  },
});

/** Groups are lists under their names there, which fold as well. */
export const GroupsOnAPhone = meta.story({
  ...jobsIn({ totals, groups: bySize }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const small = await canvas.findByRole("region", { name: "Small" });
    await expect(small).toHaveTextContent("Hours 1,5");
    await userEvent.click(await group(canvas, "Small"));
    await waitFor(() => expect(within(small).queryByRole("list")).toBeNull());
  },
});

const long: ViewCondition = { property: jobs.hours.id, test: "more-than", value: 2 };
/** What isn't a number stays as it was typed, with why under it. */
export const NoNumberToFilterBy = meta.story({
  ...jobsIn({ filters: [long] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Filter/ }));
    const panel = within(await body().findByRole("dialog", { name: "Filter" }));
    const field = await panel.findByRole("textbox", { name: "Which Hours" });
    await userEvent.clear(field);
    await userEvent.type(field, "a few{Enter}");
    await expect(field).toHaveAccessibleDescription("This isn't a number.");
  },
});

/** A Number is asked for in the words it is typed in. */
export const FilterByANumber = meta.story({
  ...jobsIn({ filters: [long], totals }),
  play: async ({ canvas, userEvent, loaded }) => {
    await expect(await totalOf(canvas, "Title")).toHaveTextContent("Count4");
    await userEvent.click(await canvas.findByRole("button", { name: /^Filter/ }));
    const panel = within(await body().findByRole("dialog", { name: "Filter" }));
    const field = await panel.findByRole("textbox", { name: "Which Hours" });
    await expect(field).toHaveValue("2");
    await userEvent.clear(field);
    await userEvent.type(field, "4,5{Enter}");
    await waitFor(() => expect(viewNow(loaded).filters).toEqual([{ ...long, value: 4.5 }]));
    await userEvent.click(panel.getByRole("button", { name: /^What Hours must be/ }));
    await userEvent.click(await item("is less than"));
    await waitFor(() =>
      expect(viewNow(loaded).filters).toEqual([{ ...long, test: "less-than", value: 4.5 }]),
    );
  },
});
