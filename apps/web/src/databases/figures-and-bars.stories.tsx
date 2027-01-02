import { titleColumn, type Property, type View } from "@loom/contract";
import { viewsOf } from "@loom/databases";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  phone,
  table,
  value,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  buying,
  eachPicked,
  fiveToBuy,
  jobs,
  picked,
  property,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View as figures, its totals alone and large, and the bar beside a number that has one.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { due, done, hours, cost } = jobs;
const euros: Property = { ...cost, look: "euro" };
const properties = [picked.state, due, hours, done, euros];
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values, [cost.id]: (index + 1) * 12.5 },
}));
const five: View["totals"] = [
  { property: hours.id, total: "sum" },
  { property: titleColumn, total: "count" },
  { property: due.id, total: "earliest" },
  { property: cost.id, total: "average" },
  { property: done.id, total: "ticked" },
];

const figuresOf = (
  asked: Partial<SampleView> = {},
  more: Omit<NonNullable<Parameters<typeof gardenJobs>[0]>, "views"> = {},
) =>
  gardenJobs({
    rows,
    properties,
    views: [{ name: "Jobs", layout: "figures", ...asked }],
    ...more,
  });

const viewNow = (loaded: Loaded): View => viewsOf(known(loaded).setup)[0]!;
const figures = (canvas: Canvas) => canvas.findByRole("list", { name: "Jobs" });
const figure = async (canvas: Canvas, name: RegExp) =>
  within(await figures(canvas)).findByRole("button", { name });
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });

/** One, and the rows it is made of behind a press on it. */
export const OneFigure = meta.story({
  ...figuresOf({ totals: five.slice(0, 1) }),
  play: async ({ canvas, userEvent }) => {
    const sum = await figure(canvas, /^30,5 ?Hours$/);
    await userEvent.click(sum);
    const panel = within(await body().findByRole("dialog", { name: "Hours: 30,5" }));
    const those = within(panel.getByRole("list")).getAllByRole("link");
    await expect(those).toHaveLength(8);
    await expect(those[1]).toHaveTextContent("Mend the fence6");
  },
});

/** Five of all kinds, side by side as long as there is room. */
export const FiveFigures = meta.story({
  ...figuresOf({ totals: five }),
  play: async ({ canvas }) => {
    const all = within(await figures(canvas)).getAllByRole("button");
    await expect(all.map(({ textContent }) => textContent)).toEqual([
      "30,5Hours",
      "10Rows",
      "5 DecEarliest Due",
      "68,75\u00a0€Average Cost",
      "2Done",
    ]);
    // What has no order can't be sorted, and a row made here wouldn't show.
    await expect(canvas.queryByRole("button", { name: "Sort" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "New row" })).toBeNull();
  },
});

/** A table without totals that becomes figures counts its rows, and says how to add more. */
export const WithoutTotals = meta.story({
  ...figuresOf({ layout: "table" }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Jobs" }));
    (await item(/^Layout/)).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Figures"));
    await expect(await figure(canvas, /^10 ?Rows$/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add a total" })).toBeVisible();
    await expect(viewNow(loaded)).toMatchObject({ layout: "figures", totals: [] });
  },
});

/** Its first total takes the place of the count. */
export const TheFirstTotal = meta.story({
  ...figuresOf(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a total" }));
    await userEvent.click(await item("Hours"));
    await waitFor(() => expect(viewNow(loaded).totals).toEqual(five.slice(0, 1)));
    await expect(await figure(canvas, /^30,5 ?Hours$/)).toBeVisible();
    await expect(canvas.queryByText(/counts its rows/)).toBeNull();
  },
});

/** A filter that leaves nothing says so, and nothing adds up to 0. */
export const NothingFits = meta.story({
  ...figuresOf({
    totals: five.slice(0, 3),
    filters: [{ property: hours.id, test: "more-than", value: 999 }],
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No row fits this filter.")).toBeVisible();
    await expect(await figure(canvas, /^0 ?Hours$/)).toBeVisible();
    await expect(await figure(canvas, /^– ?Earliest Due$/)).toBeVisible();
  },
});

/** A long number shrinks to its place before any of it is cut. */
export const LongFigures = meta.story({
  ...figuresOf(
    { totals: [{ property: cost.id, total: "sum" }, ...five.slice(0, 3)] },
    {
      rows: rows.map((row, index) =>
        index === 0 ? { ...row, values: { ...row.values, [cost.id]: 123_456_789_012.34 } } : row,
      ),
    },
  ),
  play: async ({ canvas }) => {
    const long = within(await figure(canvas, /Cost$/)).getByText(/^123\.456\.789/);
    await expect(long.scrollWidth).toBeLessThanOrEqual(long.clientWidth);
  },
});

export const LongFiguresOnAPhone = LongFigures.extend({ globals: phone });

/** One that can't be worked out says so, and for which row; one with nothing in it isn't 0. */
export const FigureThatFails = meta.story({
  ...gardenJobs({
    rows: fiveToBuy,
    properties: [buying.price, buying.amount, buying.each, due],
    views: [
      {
        name: "Jobs",
        layout: "figures",
        totals: [
          { property: buying.price.id, total: "sum" },
          { property: buying.each.id, total: "sum" },
          { property: due.id, total: "earliest" },
        ],
      },
    ],
  }),
  play: async ({ canvas, userEvent }) => {
    const failed = await figure(canvas, /^#DIV\/0!/);
    await expect(failed).toHaveTextContent(/“Garden twine”: It divides by 0/);
    await expect(await figure(canvas, /Earliest Due$/)).toHaveTextContent(/^–/);
    await userEvent.click(failed);
    const panel = within(await body().findByRole("dialog"));
    await expect(panel.getByRole("link", { name: /^Garden twine/ })).toHaveTextContent("#DIV/0!");
  },
});

const light = property(74, "Light", "formula", {
  formula: `IF({property:${hours.id}}>3,"🟡 Almost all of the day is taken","🟢 On track")`,
});
const words: View["totals"] = [
  { property: hours.id, total: "sum" },
  { property: light.id, total: "values" },
  { property: picked.size.id, total: "values" },
  { property: picked.needs.id, total: "values" },
  { property: picked.state.id, total: "values", label: "Where it stands" },
];
const figuresOfWords = (asked: Partial<SampleView> = {}) =>
  figuresOf({ totals: words, ...asked }, { properties: [...properties, light, ...eachPicked] });

/** What the one row that fits says stands among its numbers, and a rule colours it as it does those. */
export const FiguresOfWords = meta.story({
  ...figuresOfWords({
    filters: [{ property: hours.id, test: "exactly", value: 1 }],
    colours: [{ property: light.id, test: "contains", value: "On track", colour: "green" }],
  }),
  play: async ({ canvas, userEvent }) => {
    const all = within(await figures(canvas)).getAllByRole("button");
    await expect(all.map(({ textContent }) => textContent)).toEqual([
      "1Hours",
      "🟢 On trackLight",
      "SmallSize",
      "GlovesNeeds",
      "DoneWhere it stands",
    ]);
    await expect(all[1]!.className).toContain("row-green");
    await userEvent.click(all[1]!);
    const panel = within(await body().findByRole("dialog", { name: "Light: 🟢 On track" }));
    await expect(panel.getAllByRole("link")).toHaveLength(1);
  },
});

/** Of many rows each value stands once. What is long goes on in a second line, and is whole on pointing. */
export const FiguresOfManyWords = meta.story({
  ...figuresOfWords(),
  play: async ({ canvas }) => {
    const both = await figure(canvas, /Light$/);
    await expect(both).toHaveAttribute("title", "🟡 Almost all of the day is taken, 🟢 On track");
    await expect(await figure(canvas, /^Small, Half a day, A weekend ?Size$/)).toBeVisible();
  },
});

export const FiguresOfManyWordsOnAPhone = FiguresOfManyWords.extend({ globals: phone });

/** A text that is added here is what it says, where under a table it would be counted. */
export const AddingWords = meta.story({
  ...figuresOfWords({ totals: [] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add a total" }));
    await userEvent.click(await item("Light"));
    await waitFor(() => expect(viewNow(loaded).totals).toEqual([words[1]]));
    await expect(await figure(canvas, /Light$/)).toBeVisible();
  },
});

/** A rule about a Property colours the figure that adds it up. */
export const ColouredByARule = meta.story({
  ...figuresOf({
    totals: five.slice(0, 4),
    colours: [
      { property: hours.id, test: "more-than", value: 30, colour: "red" },
      { property: due.id, test: "before-today", colour: "amber" },
      { property: cost.id, test: "less-than", value: 100, colour: "green" },
    ],
  }),
  play: async ({ canvas }) => {
    await waitFor(async () =>
      expect((await figure(canvas, /Hours$/)).className).toContain("row-red"),
    );
    await expect((await figure(canvas, /Rows$/)).className).not.toContain("row-");
  },
});

const leftOver = {
  property: cost.id,
  total: "sum",
  label: "Left until the end of the month",
} as const;
const redBelowZero = {
  property: cost.id,
  test: "less-than",
  value: 0,
  colour: "red",
} as const;

/** One the person gave a label, and which a rule makes red below zero. */
export const LabelledAndRed = meta.story({
  ...figuresOf(
    { totals: [leftOver, ...five.slice(0, 2)], colours: [redBelowZero] },
    {
      rows: rows.map((row, index) =>
        index === 0 ? { ...row, values: { ...row.values, [cost.id]: -1200 } } : row,
      ),
    },
  ),
  play: async ({ canvas }) => {
    const left = await figure(canvas, /Left until the end of the month$/);
    await expect(left).toHaveTextContent(/^-525,00/);
    await waitFor(() => expect(left.className).toContain("row-red"));
  },
});

/** A total gets its label in the panel of the totals, and Loom's own name back once that is empty. */
export const GivingALabel = meta.story({
  ...figuresOf({ totals: five.slice(0, 2) }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Jobs" }));
    await userEvent.click(await item("Totals"));
    const panel = within(await body().findByRole("dialog", { name: "Totals" }));
    const label = panel.getByRole("textbox", { name: "Label of the total of Hours" });
    await userEvent.type(label, "Still to do{Enter}");
    await waitFor(() =>
      expect(viewNow(loaded).totals[0]).toEqual({ ...five[0], label: "Still to do" }),
    );
    await userEvent.clear(label);
    await userEvent.tab();
    await waitFor(() => expect(viewNow(loaded).totals[0]).toEqual(five[0]));
    await userEvent.type(label, "Still to do{Enter}");
    await waitFor(() => expect(viewNow(loaded).totals[0]).toHaveProperty("label"));
  },
});

export const GivingALabelOnAPhone = GivingALabel.extend({ globals: phone });

/** Where there is little room there are two beside each other. */
export const FiguresOnAPhone = meta.story({
  ...figuresOf({ totals: five }),
  globals: phone,
  play: async ({ canvas }) => {
    const [first, second] = within(await figures(canvas)).getAllByRole("button");
    await expect(first!.getBoundingClientRect().top).toBe(second!.getBoundingClientRect().top);
  },
});

// ---------------------------------------------------------------- bars

const ready = property(71, "Ready", "number", { look: "percent", bar: 1 });
const saved = property(72, "Saved", "number", { look: "euro", bar: 200 });
const share = property(73, "Of all", "formula", {
  formula: `{property:${saved.id}}/200`,
  look: "percent",
  decimals: 0,
  bar: 1,
});
const [none, half, full, over, empty] = tenRows;
const withBars: SampleRow[] = [
  { page: none!.page, values: { [ready.id]: 0, [saved.id]: 0 } },
  { page: half!.page, values: { [ready.id]: 0.5, [saved.id]: 87.5 } },
  { page: full!.page, values: { [ready.id]: 1, [saved.id]: 200 } },
  { page: over!.page, values: { [ready.id]: 1.35, [saved.id]: 1_250 } },
  { page: empty!.page, values: {} },
].map((row, index) => ({
  ...row,
  values: { ...row.values, [picked.size.id]: tenTasks[index]!.values[picked.size.id]! },
}));
const barProperties = [ready, saved, share, picked.size];
const barsIn = (
  asked: Partial<SampleView> = {},
  more: Omit<NonNullable<Parameters<typeof gardenJobs>[0]>, "views"> = {},
) =>
  gardenJobs({
    rows: withBars,
    properties: barProperties,
    views: [{ name: "Jobs", ...asked }],
    ...more,
  });
const fullOf = (at: Element) =>
  [...at.querySelectorAll("[data-bar]")].map((bar) => Number(bar.getAttribute("data-bar")));

/** Nothing of it, half, all of it, more than all, and no number. */
export const BarsInATable = meta.story({
  ...barsIn(),
  play: async ({ canvas }) => {
    await table(canvas);
    const at = async (name: string) => fullOf(await value(canvas, `Ready of ${name}`));
    await expect(await at("Prune the apple trees")).toEqual([0]);
    await expect(await at("Mend the fence")).toEqual([0.5]);
    await expect(await at("Order seed potatoes")).toEqual([1]);
    await expect(await at("Clean out the greenhouse, and wash the panes inside and out")).toEqual([
      1,
    ]);
    await expect(await at("Turn the compost")).toEqual([]);
  },
});

/** On a card each has a line with the name of its Property. */
export const BarsOnCards = meta.story({
  ...barsIn({ layout: "board", by: picked.size.id }),
  play: async ({ canvas }) => {
    const card = (await canvas.findByRole("link", { name: /^Mend the fence/ })) as HTMLElement;
    await expect(card).toHaveTextContent("Ready50 %Saved87,50 €");
    await expect(fullOf(card)).toEqual([0.5, 0.4375, 0.4375]);
  },
});

/** On the row's own page. */
export const BarsOnARowsPage = meta.story({
  ...barsIn({}, { at: half!.page }),
  play: async ({ canvas }) => {
    await expect(fullOf(await value(canvas, "Ready of Mend the fence"))).toEqual([0.5]);
  },
});

/** In a list, where there is no room for a table. */
export const BarsOnAPhone = meta.story({
  ...barsIn(),
  globals: phone,
  play: async ({ canvas }) => {
    const row = await canvas.findByRole("link", { name: /^Mend the fence/ });
    await expect(fullOf(row)).toEqual([0.5, 0.4375, 0.4375]);
    // Three values at most, bars among them.
    await expect(row).not.toHaveTextContent("A weekend");
  },
});

/** Its Property's panel has the bar, and the number at which it is full. */
export const SettingUpABar = meta.story({
  ...barsIn({}, { properties: [{ ...saved, bar: undefined }, picked.size] }),
  play: async ({ canvas, userEvent, loaded }) => {
    const barNow = () => known(loaded).setup.properties.find(({ id }) => id === saved.id)?.bar;
    const panel = await editColumn(canvas, userEvent, "Saved");
    await userEvent.click(panel.getByRole("button", { name: "Bar: None" }));
    await userEvent.click(await item("Full at"));
    await waitFor(() => expect(barNow()).toBe(100));
    const at = panel.getByRole("textbox", { name: "Full at" });
    await userEvent.clear(at);
    await userEvent.type(at, "0{Enter}");
    await expect(panel.getByText("It needs a number over 0.")).toBeVisible();
    await userEvent.clear(at);
    await userEvent.type(at, "400{Enter}");
    await waitFor(() => expect(barNow()).toBe(400));
    await waitFor(async () =>
      expect(
        fullOf(await canvas.findByRole("button", { name: /^Saved of Order/, hidden: true })),
      ).toEqual([0.5]),
    );
  },
});
