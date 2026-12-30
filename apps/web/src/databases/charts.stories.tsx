import { type Page, type Property, type RowValues, type View } from "@loom/contract";
import { viewsOf } from "@loom/databases";
import { expect, waitFor, within } from "storybook/test";
import { body, gardenJobs, known, phone } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  buying,
  fiveToBuy,
  jobs,
  options,
  property,
  rowAt,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View as a chart: its totals drawn for each of its groups. The rows are what a garden
// gave, by the day it was picked.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const picked = property(1, "Picked", "date");
const bed = property(
  2,
  "Bed",
  "choice",
  options(2, ["Beans", "Kale", "Berries", "Potatoes", "Squash", "Herbs"]),
);
const kilos = property(3, "Kilos", "number");
const given = property(4, "Given away", "number");
const eaten = property(5, "Eaten", "number");
const jars = property(6, "Preserved", "number");
const earned = property(7, "Earned", "number", { look: "euro" });
const seeds = property(8, "Kept for seed", "number");
const properties = [picked, bed, kilos, given, eaten, jars, earned];

type Crop = [title: string, bed: number, day: string | null, kilos: number, earned: number];
const crops: Crop[] = [
  ["Spring kale", 1, "2026-03-12", 2.5, 6],
  ["Late kale", 1, "2026-04-02", 3, 9],
  ["Chives and mint", 5, "2026-04-20", 0.4, 12],
  ["Strawberries", 2, "2026-06-10", 7.5, 22],
  ["Broad beans", 0, "2026-06-18", 6, 10],
  ["Raspberries", 2, "2026-07-04", 9, 31],
  ["Runner beans", 0, "2026-07-21", 11, 18],
  ["First early potatoes", 3, "2026-07-28", 14, 16],
  ["Maincrop potatoes", 3, "2026-09-15", 23, 30],
  ["Butternut squash", 4, "2026-10-03", 12, 24],
];
const cropRow = ([title, of, day, weight, money]: Crop, index: number): SampleRow =>
  rowAt(index + 1, title, {
    ...(day ? { [picked.id]: day } : {}),
    [bed.id]: bed.options![of]!.id,
    [kilos.id]: weight,
    [given.id]: Math.round(weight * 0.3 * 10) / 10,
    [eaten.id]: Math.round(weight * 0.5 * 10) / 10,
    [jars.id]: Math.round(weight * 0.2 * 10) / 10,
    [earned.id]: money,
  });
const rows = crops.map(cropRow);

const sum = (of: Property) => ({ property: of.id, total: "sum" as const });
const byMonth = { property: picked.id, step: "month" as const };
const byBed = { property: bed.id };
const as = (kind: View["chart"]["kind"], running = false) => ({ chart: { kind, running } });

const chartOf = (
  asked: Partial<SampleView> = {},
  more: Omit<NonNullable<Parameters<typeof gardenJobs>[0]>, "views"> = {},
) =>
  gardenJobs({
    rows,
    properties,
    views: [{ name: "Harvest", layout: "chart", groups: byMonth, totals: [sum(kilos)], ...asked }],
    ...more,
  });

const viewNow = (loaded: Loaded): View => viewsOf(known(loaded).setup)[0]!;
const drawing = async (canvas: Canvas) =>
  within(await canvas.findByRole("group", { name: "Harvest" }));
const point = async (canvas: Canvas, name: string | RegExp) =>
  (await drawing(canvas)).findByRole("button", { name });
const points = async (canvas: Canvas) => {
  const all = await (await drawing(canvas)).findAllByRole("button");
  return all
    .filter((each) => each.matches("[data-point]"))
    .map((each) => each.getAttribute("aria-label") ?? each.textContent);
};
const lines = async (canvas: Canvas) =>
  [...(await (await drawing(canvas)).findByRole("table")).querySelectorAll("tr")].map((line) =>
    [...line.children].map(({ textContent }) => textContent).join(" | "),
  );
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
const openMenu = async (
  canvas: Canvas,
  { click }: { click: (element: Element) => Promise<void> },
) => click(await canvas.findByRole("button", { name: "More for the View Harvest" }));

/** Every month from the first to the last, May and August with nothing, and a number over each. */
export const BarsOverMonths = meta.story({
  ...chartOf(),
  play: async ({ canvas, userEvent }) => {
    await expect(await lines(canvas)).toEqual([
      "Month | Kilos",
      "March 2026 | 2,5",
      "April 2026 | 3,4",
      "May 2026 | 0",
      "June 2026 | 13,5",
      "July 2026 | 34",
      "August 2026 | 0",
      "September 2026 | 23",
      "October 2026 | 12",
    ]);
    await userEvent.click(await point(canvas, "June 2026, Kilos: 13,5"));
    const panel = within(await body().findByRole("dialog", { name: "June 2026, Kilos: 13,5" }));
    await expect(panel.getAllByRole("link").map(({ textContent }) => textContent)).toEqual([
      "Strawberries7,5",
      "Broad beans6",
    ]);
  },
});

/** One stop for Tab, and the arrow keys go from bar to bar; what has the focus says its number. */
export const WithTheKeyboard = meta.story({
  ...chartOf(),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const all = await (await drawing(canvas)).findAllByRole("button", { name: /2026/ });
    await expect(all.filter(({ tabIndex }) => tabIndex === 0)).toHaveLength(1);
    all[0]!.focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
    await expect(await point(canvas, "July 2026, Kilos: 34")).toHaveFocus();
    await expect(canvasElement.querySelector("[data-chart-tip]")).toHaveTextContent(
      "July 202634Kilos",
    );
    await userEvent.keyboard("{Enter}");
    await body().findByRole("dialog", { name: "July 2026, Kilos: 34" });
    await userEvent.keyboard("{Escape}");
    await waitFor(async () => expect(await point(canvas, "July 2026, Kilos: 34")).toHaveFocus());
  },
});

/** The values of a Choice stand one under the other, where a name has room. */
export const BarsOverAChoice = meta.story({
  ...chartOf({ groups: byBed }),
  play: async ({ canvas }) => {
    await expect(await points(canvas)).toEqual([
      "Beans, Kilos: 17",
      "Kale, Kilos: 5,5",
      "Berries, Kilos: 16,5",
      "Potatoes, Kilos: 37",
      "Squash, Kilos: 12",
      "Herbs, Kilos: 0,4",
    ]);
  },
});

/** A line stops where a month has no rows, and one between two such months is a point. */
export const ALine = meta.story({
  ...chartOf(as("line")),
  play: async ({ canvas, canvasElement, userEvent }) => {
    await expect(await points(canvas)).toHaveLength(6);
    await userEvent.hover(await point(canvas, "July 2026, Kilos: 34"));
    await expect(canvasElement.querySelector("[data-chart-tip]")).toHaveTextContent(
      "July 202634Kilos",
    );
  },
});

/** Each month has the rows of all before it too, so an empty one goes on as it was. */
export const ALineAddedUp = meta.story({
  ...chartOf(as("line", true)),
  play: async ({ canvas, userEvent }) => {
    const all = await points(canvas);
    await expect(all.slice(-3)).toEqual([
      "August 2026, Kilos: 53,4",
      "September 2026, Kilos: 76,4",
      "October 2026, Kilos: 88,4",
    ]);
    await userEvent.click(await point(canvas, "April 2026, Kilos: 5,9"));
    const panel = within(await body().findByRole("dialog", { name: "April 2026, Kilos: 5,9" }));
    await expect(panel.getAllByRole("link")).toHaveLength(3);
  },
});

const three = [sum(given), sum(eaten), sum(jars)];
/** Several totals each have a colour, always in this order, and a legend. */
export const SeveralTotals = meta.story({
  ...chartOf({ totals: three }),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const legend = within(await canvas.findByRole("list", { name: "What is drawn" }));
    await expect(legend.getAllByRole("listitem").map((each) => each.textContent)).toEqual([
      "Given away",
      "Eaten",
      "Preserved",
    ]);
    await userEvent.hover(await point(canvas, "July 2026, Eaten: 17"));
    await expect(canvasElement.querySelector("[data-chart-tip]")).toHaveTextContent(
      "July 202610,2Given away17Eaten6,8Preserved",
    );
  },
});

/** Four lines, the most there are; up and down go from one to the next. */
export const FourLines = meta.story({
  ...chartOf({ totals: [...three, sum(kilos)], ...as("line", true) }),
  play: async ({ canvas, userEvent }) => {
    (await point(canvas, "March 2026, Given away: 0,8")).focus();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await expect(await point(canvas, "April 2026, Eaten: 3")).toHaveFocus();
  },
});

/** Points at the same place each keep room for a thumb. */
export const FourLinesOnAPhone = meta.story({
  ...chartOf({ totals: [...three, sum(kilos)], ...as("line", true) }),
  globals: phone,
  play: async ({ canvas }) => {
    const all = await (await drawing(canvas)).findAllByRole("button", { name: /^March 2026/ });
    const edges = all.map((each) => each.getBoundingClientRect());
    await expect(edges).toHaveLength(4);
    for (const { height } of edges) await expect(height).toBeGreaterThanOrEqual(44);
    const tops = edges.map(({ top }) => Math.round(top));
    await expect(new Set(tops).size).toBe(4);
  },
});

export const SeveralTotalsOverAChoice = meta.story({
  ...chartOf({ totals: three, groups: byBed }),
});

/** What is of another kind of number, or a day, would need a scale of its own. */
export const OfAnotherKind = meta.story({
  ...chartOf({
    totals: [sum(kilos), sum(earned), { property: picked.id, total: "latest" }],
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("Earned isn't drawn, as its numbers are of another kind than Kilos."),
    ).toBeVisible();
    await expect(canvas.getByText("Latest Picked isn't drawn, as it is a day.")).toBeVisible();
  },
});

/** The largest first, each with its share; four have a colour. */
export const PartsOfAWhole = meta.story({
  ...chartOf({ groups: byBed, ...as("parts") }),
  play: async ({ canvas, userEvent }) => {
    await expect(await points(canvas)).toEqual([
      "Potatoes: 37, 42\u00a0%",
      "Beans: 17, 19\u00a0%",
      "Berries: 16,5, 19\u00a0%",
      "Squash: 12, 14\u00a0%",
      "Kale: 5,5, 6\u00a0%",
      "Herbs: 0,4, <1\u00a0%",
    ]);
    await expect(canvas.getByText("Kilos, 88,4 in all")).toBeVisible();
    await userEvent.hover(await point(canvas, /^Beans/));
  },
});

const balance = property(3, "Balance", "number", { look: "euro" });
const belowZero = [40, -25, 12.5, -60, 5, 0].map((value, index) =>
  rowAt(index + 1, crops[index]![0], {
    [picked.id]: `2026-0${index + 3}-10`,
    [bed.id]: bed.options![index]!.id,
    [balance.id]: value,
  }),
);
const balanceOf = (asked: Partial<SampleView>) =>
  chartOf(
    { totals: [sum(balance)], ...asked },
    { rows: belowZero, properties: [picked, bed, balance] },
  );

/** Bars go down from zero, which has a line of its own. */
export const BelowZero = meta.story({ ...balanceOf({}) });
export const BelowZeroOverAChoice = meta.story({ ...balanceOf({ groups: byBed }) });
export const ALineBelowZero = meta.story({ ...balanceOf(as("line")) });

/** A whole has no part below zero: it says which one is, and offers bars. */
export const PartsBelowZero = meta.story({
  ...balanceOf({ groups: byBed, ...as("parts") }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("Kale comes to -25,00 €, and a whole has no part below zero."),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Draw it as bars" })).toBeVisible();
  },
});

export const PartsBelowZeroAsBars = PartsBelowZero.extend({
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Draw it as bars" }));
    await waitFor(() => expect(viewNow(loaded).chart.kind).toBe("bars"));
    await expect(await point(canvas, "Kale, Balance: -25,00\u00a0€")).toBeVisible();
  },
});

export const PartsOfAnAverage = meta.story({
  ...chartOf({
    groups: byBed,
    totals: [{ property: kilos.id, total: "average" }],
    ...as("parts"),
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^Average Kilos doesn't add up to a whole/)).toBeVisible();
  },
});

export const PartsOfNothing = meta.story({
  ...chartOf(
    { groups: byBed, ...as("parts") },
    { rows: rows.map((row) => ({ ...row, values: { ...row.values, [kilos.id]: 0 } })) },
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^Kilos comes to 0 everywhere/)).toBeVisible();
  },
});

export const AWholeOfOnePart = meta.story({
  ...chartOf({ groups: byBed, ...as("parts") }, { rows: rows.slice(0, 1) }),
  play: async ({ canvas }) => {
    await expect(await points(canvas)).toEqual(["Kale: 2,5, 100\u00a0%"]);
  },
});

/** Days alone are no numbers. */
export const OnlyADay = meta.story({
  ...chartOf({ groups: byBed, totals: [{ property: picked.id, total: "latest" }] }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("Latest Picked is a day, and a chart draws numbers."),
    ).toBeVisible();
  },
});

/** Four have a colour each; a fifth is left out. */
export const FiveTotals = meta.story({
  ...chartOf(
    { totals: [...three, sum(kilos), sum(seeds)] },
    { properties: [...properties, seeds] },
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Only the first 4 totals are drawn.")).toBeVisible();
  },
});

/** Two years of days are more than can be told apart. */
export const TooManyDays = meta.story({
  ...chartOf(
    { groups: { property: picked.id, step: "day" } },
    {
      rows: [...rows, cropRow(["Overwintered onions", 5, "2024-11-02", 4, 5], rows.length)],
    },
  ),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("There are too many days to draw each, so it goes by the week."),
    ).toBeVisible();
  },
});

const manyDays: SampleRow[] = Array.from({ length: 30 }, (_, index) =>
  rowAt(index + 1, `Eggs ${index + 1}`, {
    [picked.id]: `2026-1${index < 14 ? "1" : "2"}-${String(index < 14 ? index + 17 : index - 13).padStart(2, "0")}`,
    [kilos.id]: ((index * 7) % 9) + 1,
  }),
);
/** Thirty days: a day under every few, and its month where that starts. */
export const ManyGroups = meta.story({
  ...chartOf({ groups: { property: picked.id, step: "day" } }, { rows: manyDays }),
  play: async ({ canvas }) => {
    await expect(await points(canvas)).toHaveLength(30);
  },
});
export const ManyGroupsOnAPhone = ManyGroups.extend({ globals: phone });

const longNames = property(
  2,
  "Bed",
  "choice",
  options(
    2,
    Array.from({ length: 34 }, (_, index) =>
      index === 1
        ? "The narrow one behind the greenhouse, where nothing but nettles grew until last spring"
        : `Bed ${index + 1}`,
    ),
  ),
);
const manyBeds: SampleRow[] = longNames.options!.map(({ id }, index) =>
  rowAt(index + 1, `Crop ${index + 1}`, {
    [longNames.id]: id,
    [kilos.id]: ((index * 11) % 17) + 0.5,
  }),
);
const beds = { rows: manyBeds, properties: [picked, longNames, kilos] };
/** A long name takes a second line. */
export const LongNames = meta.story({ ...chartOf({ groups: byBed }, beds) });
/** Thirty show at first. */
export const ThirtyFourBeds = LongNames.extend({
  play: async ({ canvas, userEvent }) => {
    await expect(await points(canvas)).toHaveLength(30);
    await userEvent.click(canvas.getByRole("button", { name: "Show 4 more" }));
    await expect(await point(canvas, /^Bed 31,/)).toHaveFocus();
  },
});
export const LongNamesOnAPhone = meta.story({
  ...chartOf({ groups: byBed }, beds),
  globals: phone,
});

/** A single row is one bar, one point, or a whole of one part. */
export const ASingleRow = meta.story({
  ...chartOf({}, { rows: rows.slice(0, 1) }),
  play: async ({ canvas }) => {
    await expect(await points(canvas)).toEqual(["March 2026, Kilos: 2,5"]);
  },
});
export const ALineOfASingleRow = meta.story({
  ...chartOf(as("line"), { rows: rows.slice(0, 1) }),
});

const undated = rows.map((row, index): { page: Page; values: RowValues } =>
  index % 2 === 0 ? row : { ...row, values: { ...row.values, [picked.id]: null! } },
);
/** Rows without a day have no place along days, and it says how many. */
export const RowsWithoutADay = meta.story({
  ...chartOf({}, { rows: undated }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("5 rows have no Picked and aren't drawn.")).toBeVisible();
  },
});

/** The Property it went by is gone: it says so and offers those there are. */
export const NothingToGoBy = meta.story({
  ...chartOf(
    {},
    { properties: properties.map((each) => (each === picked ? { ...each, deleted: true } : each)) },
  ),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("This chart went by Picked, which was deleted."),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Use Bed" })).toBeVisible();
  },
});

export const AnotherToGoBy = NothingToGoBy.extend({
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Use Bed" }));
    await waitFor(() => expect(viewNow(loaded).groups).toEqual(byBed));
    await expect(await point(canvas, "Kale, Kilos: 5,5")).toBeVisible();
  },
});

/** A Database without a Property to go by offers to add one. */
export const NothingToGoByYet = meta.story({
  ...chartOf({ groups: null }, { properties: [kilos] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^A chart needs a Date, a Status/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add a Date" })).toBeVisible();
  },
});

export const NothingFits = meta.story({
  ...chartOf({ filters: [{ property: kilos.id, test: "more-than", value: 999 }] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No row fits this filter.")).toBeVisible();
  },
});

export const NoRowsYet = meta.story({
  ...chartOf({}, { rows: [] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No rows yet.")).toBeVisible();
  },
});

/** One place that can't be worked out is left out, and says why under the chart. */
export const APlaceThatFails = meta.story({
  ...gardenJobs({
    rows: fiveToBuy,
    properties: [buying.price, buying.amount, buying.each, buying.from, jobs.due],
    views: [
      {
        name: "Harvest",
        layout: "chart",
        groups: { property: buying.from.id },
        totals: [sum(buying.each)],
      },
    ],
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(/can't be worked out for .*: It divides by 0/),
    ).toBeVisible();
  },
});

/** A table that becomes a chart goes by the first Property that can, counts its rows and is set up in its menu. */
export const SettingItUp = meta.story({
  ...chartOf({ layout: "table", groups: null, totals: [] }),
  play: async ({ canvas, userEvent, loaded }) => {
    const pick = async (menu: RegExp, choice: string) => {
      await openMenu(canvas, userEvent);
      (await item(menu)).focus();
      await userEvent.keyboard("{ArrowRight}");
      await userEvent.click(await item(choice));
    };
    await pick(/^Layout/, "Chart");
    await waitFor(() => expect(viewNow(loaded)).toMatchObject({ groups: byMonth, totals: [] }));
    await expect(await point(canvas, "June 2026, Rows: 2")).toBeVisible();
    await expect(canvas.getByText(/counts its rows until/)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Sort" })).toBeNull();
    await pick(/^Goes by/, "Bed");
    await waitFor(() => expect(viewNow(loaded).groups).toEqual(byBed));
    await pick(/^Draw as/, "Parts of a whole");
    await waitFor(() => expect(viewNow(loaded).chart.kind).toBe("parts"));
    await expect(await point(canvas, /^Kale ?: 2 ?, 20\u00a0%$/)).toBeVisible();
  },
});

/** The same numbers as a table, for this look alone. */
export const AsATable = meta.story({
  ...chartOf({ totals: three }),
  play: async ({ canvas, canvasElement, userEvent }) => {
    await drawing(canvas);
    await openMenu(canvas, userEvent);
    await userEvent.click(await item("Show as a table"));
    await waitFor(() => expect(canvasElement.querySelector("[data-chart]")).toBeNull());
    const table = await (await drawing(canvas)).findByRole("table", { name: "Harvest" });
    await expect(table.getBoundingClientRect().height).toBeGreaterThan(100);
    await openMenu(canvas, userEvent);
    await expect(await item("Show the drawing")).toBeVisible();
    await userEvent.keyboard("{Escape}");
  },
});

export const BarsOnAPhone = meta.story({ ...chartOf(), globals: phone });
export const SeveralTotalsOnAPhone = meta.story({
  ...chartOf({ totals: three, groups: byBed }),
  globals: phone,
});
export const PartsOnAPhone = meta.story({
  ...chartOf({ groups: byBed, ...as("parts") }),
  globals: phone,
});
/** A tap leads to the rows, with the number over them. */
export const LineOnAPhone = meta.story({
  ...chartOf(as("line", true)),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.pointer({
      keys: "[TouchA]",
      target: await point(canvas, "July 2026, Kilos: 53,4"),
    });
    await expect(await body().findByRole("dialog", { name: /53\.4/ })).toBeVisible();
  },
});
