import type { View, ViewColour } from "@loom/contract";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  dragging,
  gardenJobs,
  known,
  phone,
  value,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  jobs,
  nine,
  picked,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// Rows that have a colour by the rules of their View, wherever a View draws them, and the
// panel in which the rules are set.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { state, size } = picked;
const { due, hours, done, who } = jobs;
const properties = [state, size, who, due, hours, done];
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
/** What is done steps back, what is late is red, what takes long is amber, what is quick is green. */
const every: ViewColour[] = [
  { property: state.id, test: "is", value: "done", colour: "faint" },
  { property: due.id, test: "before-today", colour: "red" },
  { property: hours.id, test: "more-than", value: 3.5, colour: "amber" },
  { property: hours.id, test: "less-than", value: 1, colour: "green" },
];

const jobsIn = (
  asked: Partial<SampleView> = {},
  more: Omit<NonNullable<Parameters<typeof gardenJobs>[0]>, "views"> = {},
) => gardenJobs({ rows, properties, views: [{ name: "Jobs", colours: every, ...asked }], ...more });

const coloursNow = (loaded: Loaded): View["colours"] => known(loaded).setup.views[0]!.colours;
const rowOf = async (canvas: Canvas, name: string) =>
  // Under an open panel too, where the page is no one's to use.
  (await canvas.findByRole("link", { name: new RegExp(`^${name}`), hidden: true })).closest(
    "[data-row]",
  )!;
/** The fill the row has now, by its token. */
const fillOf = (row: Element) => getComputedStyle(row).getPropertyValue("--background");
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name);
const isIn = async (canvas: Canvas, name: string, colour: "red" | "amber" | "green" | null) => {
  const row = await rowOf(canvas, name);
  await waitFor(() => expect(fillOf(row)).toBe(token(colour ? `--row-${colour}` : "--background")));
};
const openColours = async (
  canvas: Canvas,
  userEvent: { click: (at: Element) => Promise<unknown> },
) => {
  await userEvent.click(await canvas.findByRole("button", { name: "More for the View Jobs" }));
  await userEvent.click(await item("Colors"));
  return within(await body().findByRole("dialog", { name: "Colors" }));
};
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });

/** Every colour in a table. A value that changes changes the colour with it. */
export const InATable = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent }) => {
    await isIn(canvas, "Fix the water butt", "red");
    await isIn(canvas, "Mend the fence", "amber");
    await isIn(canvas, "Order seed potatoes", "green");
    await isIn(canvas, "Prune the apple trees", null);
    await userEvent.click(await value(canvas, "Hours of Plan the beds"));
    const field = await canvas.findByRole("textbox", { name: "Hours of Plan the beds" });
    await userEvent.clear(field);
    await userEvent.type(field, "8{Enter}");
    await isIn(canvas, "Plan the beds", "amber");
  },
});

/** Its fixed ends have the colour too while the table goes on under them. */
export const InAWideTable = meta.story({
  ...jobsIn({}, { properties: [state, ...nine] }),
  play: async ({ canvas }) => {
    const sideways = await canvas.findByRole("region", { name: "Jobs" });
    sideways.scrollLeft = 200;
    const row = await rowOf(canvas, "Mend the fence");
    const fill = getComputedStyle(row).backgroundColor;
    await expect(getComputedStyle(row.querySelector("th")!).backgroundColor).toBe(fill);
    await expect(getComputedStyle(row.lastElementChild!).backgroundColor).toBe(fill);
  },
});

/** Cards on a board. */
export const OnABoard = meta.story({
  ...jobsIn({ layout: "board", by: size.id, shown: [state.id, due.id, hours.id] }),
  play: async ({ canvas }) => {
    await isIn(canvas, "Fix the water butt", "red");
    await isIn(canvas, "Lay the new path", "amber");
  },
});

/** Rows on the days of a calendar. */
export const OnACalendar = meta.story({
  ...jobsIn({ layout: "calendar", on: due.id, shown: [who.id] }),
  play: async ({ canvas }) => {
    await isIn(canvas, "Fix the water butt", "red");
    await isIn(canvas, "Mend the fence", "amber");
  },
});

/** Where there is room for a list only. */
export const OnAPhone = meta.story({
  ...jobsIn(),
  globals: phone,
  play: async ({ canvas }) => {
    await isIn(canvas, "Fix the water butt", "red");
    await isIn(canvas, "Mend the fence", "amber");
  },
});

/** "Colours" in the View's "…" has the rules as lines, and the menu of one to put it in order. */
export const TheirPanel = meta.story({
  ...jobsIn({ colours: every.slice(1) }),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await openColours(canvas, userEvent);
    await userEvent.click(panel.getByRole("button", { name: "Add a rule" }));
    await userEvent.click(await item("State"));
    await waitFor(() => expect(coloursNow(loaded)).toHaveLength(4));
    await expect(
      panel.getByRole("button", { name: "Color where this is true of State: Faint" }),
    ).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: /^Which State/ }));
    await userEvent.click(await item("any under Done"));
    await waitFor(() => expect(coloursNow(loaded)[3]).toEqual(every[0]));
    // Alt and an arrow has it go up, and the focus goes along.
    const mine = () => panel.getByRole("button", { name: "More for the rule on State" });
    mine().focus();
    for (let steps = 0; steps < 3; steps++) await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await waitFor(() => expect(coloursNow(loaded)).toEqual(every));
    await waitFor(() => expect(mine()).toHaveFocus());
    await isIn(canvas, "Prune the apple trees", null);
  },
});

/** A rule is dragged by its handle, and takes another colour in its menu. */
export const RulesInOrder = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await openColours(canvas, userEvent);
    const lines = () => within(panel.getByRole("list", { name: "Rules" })).getAllByRole("listitem");
    const drag = dragging(lines()[2]!.querySelector("[data-drag-source]")!, lines()[1]!, { y: 2 });
    await drag.over();
    // A line shows where it goes.
    await waitFor(() =>
      expect(lines()[1]!.querySelector("[data-slot=landing]")).toBeInTheDocument(),
    );
    drag.drop();
    await waitFor(() =>
      expect(coloursNow(loaded)).toEqual([every[0], every[2], every[1], every[3]]),
    );
    await userEvent.click(
      panel.getByRole("button", { name: "Color where this is true of Due: Red" }),
    );
    await waitFor(async () => expect(await item("Faint")).toBeVisible());
  },
});

/** With no rules yet it says what one does. */
export const PanelWithoutRules = meta.story({
  ...jobsIn({ colours: [] }),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await openColours(canvas, userEvent);
    await expect(panel.getByText("A rule colors the rows for which it is true.")).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Add a rule" }));
    await userEvent.click(await item("Due"));
    await waitFor(() => expect(coloursNow(loaded)).toHaveLength(1));
    await expect(coloursNow(loaded)[0]).toMatchObject({ property: due.id, colour: "red" });
  },
});

/** Without any Property a rule can still ask about the titles. */
export const ByTheTitle = meta.story({
  ...jobsIn({ colours: [], shown: [] }, { properties: [] }),
  play: async ({ canvas, userEvent }) => {
    const panel = await openColours(canvas, userEvent);
    await userEvent.click(panel.getByRole("button", { name: "Add a rule" }));
    await userEvent.click(await item("Title"));
    const words = await panel.findByRole("textbox", { name: "Words to look for in Title" });
    await waitFor(() => expect(words).toHaveFocus());
    await userEvent.keyboard("butt{Enter}");
    await isIn(canvas, "Fix the water butt", "red");
    await isIn(canvas, "Mend the fence", null);
  },
});

/** The focus on a row and on a card that have a colour. */
export const WithTheFocus = meta.story({
  ...jobsIn({ layout: "board", by: size.id, shown: [state.id, due.id, hours.id] }),
  play: async ({ canvas }) => {
    const row = await rowOf(canvas, "Fix the water butt");
    const link = within(row as HTMLElement).getByRole("link");
    link.focus();
    await expect(link).toHaveFocus();
  },
});

/** A rule on something deleted says so and is skipped, but keeps its colour and its place. */
export const RuleThatIsSkipped = meta.story({
  ...jobsIn(
    {},
    { properties: properties.map((each) => (each === due ? { ...due, deleted: true } : each)) },
  ),
  play: async ({ canvas, userEvent, loaded }) => {
    await isIn(canvas, "Fix the water butt", null);
    const panel = await openColours(canvas, userEvent);
    await expect(panel.getByText("was deleted, so this is skipped")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Restore Due" })).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Color where this is true of Due: Red" }),
    ).toBeVisible();
    panel.getByRole("button", { name: "More for the rule on Due" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(coloursNow(loaded)[2]).toEqual(every[1]));
  },
});

/** Its panel where there is little room. */
export const PanelOnAPhone = meta.story({
  ...jobsIn(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const panel = await openColours(canvas, userEvent);
    await expect(panel.getAllByRole("listitem")).toHaveLength(4);
  },
});
