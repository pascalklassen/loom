import { settling } from "@loom/ui/lib/motion";
import { expect, waitFor, within } from "storybook/test";
import { inTheMorning } from "../../.storybook/clock.ts";
import {
  body,
  gardenJobs,
  known,
  phone,
  valueOf,
  pointer,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { jobs, picked, property, rowAt, type SampleView } from "./database-samples.ts";

// A View as a calendar that shows a week: whole days on top, and under them the hours, where
// the rows that have a time stand and go from one time to another.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { due, who } = jobs;
const byDue: SampleView = {
  name: "Week",
  layout: "calendar",
  on: due.id,
  shown: [who.id],
  calendar: { step: "week" },
};
const at = (index: number, title: string, when: string, name = "Kim") =>
  rowAt(index, title, { [due.id]: when, [who.id]: name });

const tools = at(50, "Clean the tools", "2026-12-14T09:00/2026-12-14T10:30");
const visit = at(51, "Meet the beekeeper", "2026-12-15T14:00/2026-12-15T15:00", "Robin");
const wood = at(52, "Order wood", "2026-12-15T14:30/2026-12-15T16:00");
const call = at(53, "Call the seed shop", "2026-12-15T10:15");
const beds = at(54, "Plan the beds", "2026-12-17T11:00/2026-12-17T13:00");
const birds = at(55, "Feed the birds", "2026-12-16");
const pond = at(56, "Dig the new pond", "2026-12-14/2026-12-16", "Robin");
const fair = rowAt(57, "Winter fair", { [due.id]: "2026-12-19T10:00/2026-12-20T17:00" });
const rows = [tools, visit, wood, call, beds, birds, pond, fair];

const inAWeek = (more: Parameters<typeof gardenJobs>[0] = {}) =>
  gardenJobs({
    rows,
    properties: [picked.state, who, due],
    views: [byDue, { name: "Table" }],
    ...more,
  });

const thisWeek = "14 Dec to 20 Dec 2026";
const week = (canvas: Canvas, name = thisWeek) => canvas.findByRole("table", { name });
/** The titles of a list's rows, from the top. */
const titlesIn = (canvas: Canvas, name: string) => {
  const list = canvas.queryByRole("list", { name });
  if (!list) return [];
  return within(list)
    .queryAllByRole("link")
    .map((each: HTMLElement) => each.querySelector("span")!.textContent);
};
const wholeOn = (canvas: Canvas, day: string) => titlesIn(canvas, day);
const atHoursOn = (canvas: Canvas, day: string) => titlesIn(canvas, `${day}, by the hour`);
const linkOf = (canvas: Canvas, name: string) =>
  canvas.getByRole("link", { name: new RegExp(`^${name}`) });
const rowOf = (canvas: Canvas, name: string) => linkOf(canvas, name).closest("li")!;
const hoursOf = (canvas: Canvas, day: string) =>
  canvas.getByRole("tabpanel").querySelector(`[data-hours-of="${day}"]`)!;
const cellOf = async (canvas: Canvas, day: string) =>
  (await week(canvas)).querySelector(`time[datetime="${day}"]`)!.closest("td")!;
const box = (element: Element) => element.getBoundingClientRect();
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });

/** Where a time stands in the hours, which begin at 8:00 and end at 20:00. */
const heightOf = (hours: Element, clock: number) =>
  box(hours).top + (box(hours).height * (clock - 8)) / 12;

const say = (type: Parameters<typeof pointer>[0], on: Element, clientY: number) =>
  pointer(type, on, { clientX: box(on).left + 4, clientY });

/** Takes something at one height, and lets it go at another. */
const dragTo = async (
  what: Element,
  { from, onto, to, drop = true }: { from: number; onto: Element; to: number; drop?: boolean },
) => {
  say("pointerdown", what, from);
  say("pointermove", what, from + 8);
  say("pointermove", onto, to);
  if (!drop) return;
  await new Promise(requestAnimationFrame);
  say("pointerup", onto, to);
};

/** Whole days stand over the hours, and what has a time is as long as it takes. */
export const Week = meta.story({
  ...inAWeek(),
  play: async ({ canvas }) => {
    await week(canvas);
    await expect(wholeOn(canvas, "Monday, 14 December 2026")).toEqual(["Dig the new pond"]);
    await expect(wholeOn(canvas, "Wednesday, 16 December 2026")).toEqual(["Feed the birds"]);
    await expect(atHoursOn(canvas, "Monday, 14 December 2026")).toEqual(["Clean the tools"]);
    // What goes on over the next day stands with the whole days.
    await expect(wholeOn(canvas, "Saturday, 19 December 2026")).toEqual(["Winter fair"]);
    const monday = hoursOf(canvas, "2026-12-14");
    const tidied = box(rowOf(canvas, "Clean the tools"));
    await expect(tidied.top).toBeCloseTo(heightOf(monday, 9), 0);
    await expect(tidied.bottom).toBeCloseTo(heightOf(monday, 10.5), 0);
    // Two at the same time share the width.
    const [first, second] = [
      box(rowOf(canvas, "Meet the beekeeper")),
      box(rowOf(canvas, "Order wood")),
    ];
    await expect(second.left).toBeGreaterThanOrEqual(first.right - 1);
    await expect(rowOf(canvas, "Order wood")).toHaveTextContent("14:30–16:00");
    // The days of the hours stand under those over them.
    await expect(box(monday).left).toBeCloseTo(box(await cellOf(canvas, "2026-12-14")).left, -1);
  },
});

/** Back, forward and today. */
export const OtherWeeks = meta.story({
  ...inAWeek(),
  play: async ({ canvas, userEvent }) => {
    await week(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "The week after" }));
    await week(canvas, "21 Dec to 27 Dec 2026");
    await userEvent.click(canvas.getByRole("button", { name: "The week before" }));
    await userEvent.click(canvas.getByRole("button", { name: "The week before" }));
    await week(canvas, "7 Dec to 13 Dec 2026");
    await userEvent.click(canvas.getByRole("button", { name: "Today" }));
    await week(canvas);
  },
});

/** Taken at its middle it goes as far as the pointer does, a quarter of an hour at a time. */
export const RowDropped = meta.story({
  ...inAWeek(),
  play: async ({ canvas, loaded }) => {
    await week(canvas);
    const [monday, friday] = ["2026-12-14", "2026-12-18"].map((day) => hoursOf(canvas, day));
    const [from, to] = [heightOf(monday!, 9.75), heightOf(friday!, 15.05)];
    await dragTo(rowOf(canvas, "Clean the tools"), { from, onto: friday!, to });
    await waitFor(() =>
      expect(valueOf(loaded, tools, due)).toBe("2026-12-18T14:15/2026-12-18T15:45"),
    );
  },
});

const atRest = inAWeek();
/** A line around where it would stand. */
export const DragUnderWay = meta.story({
  ...atRest,
  parameters: {
    ...atRest.parameters,
    // What is dragged is faded for as long as it is held.
    a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
  },
  play: async ({ canvas }) => {
    await week(canvas);
    const [monday, friday] = ["2026-12-14", "2026-12-18"].map((day) => hoursOf(canvas, day));
    const [from, to] = [heightOf(monday!, 9), heightOf(friday!, 13)];
    await dragTo(rowOf(canvas, "Clean the tools"), { from, onto: friday!, to, drop: false });
    await waitFor(() => expect(friday!.querySelector("[data-aimed]")).toBeInTheDocument());
    await expect(box(friday!.querySelector("[data-aimed]")!).top).toBeCloseTo(to, 0);
    await expect(monday!.querySelector("[data-aimed]")).not.toBeInTheDocument();
  },
});

/** By its lower edge it ends at another time, and with `Alt`, `Shift` and an arrow too. */
export const DrawnOut = meta.story({
  ...inAWeek(),
  play: async ({ canvas, userEvent, loaded }) => {
    await week(canvas);
    const monday = hoursOf(canvas, "2026-12-14");
    const edge = rowOf(canvas, "Clean the tools").querySelector("[data-row-end]")!;
    await dragTo(edge, { from: heightOf(monday, 10.5), onto: monday, to: heightOf(monday, 12) });
    await waitFor(() =>
      expect(valueOf(loaded, tools, due)).toBe("2026-12-14T09:00/2026-12-14T12:00"),
    );
    linkOf(canvas, "Clean the tools").focus();
    await userEvent.keyboard("{Alt>}{Shift>}{ArrowUp}{/Shift}{/Alt}");
    await waitFor(() =>
      expect(valueOf(loaded, tools, due)).toBe("2026-12-14T09:00/2026-12-14T11:45"),
    );
  },
});

/** Dropped on the hours a whole day gets a time, and on the days over them a time goes. */
export const TimeGivenAndTaken = meta.story({
  ...inAWeek(),
  play: async ({ canvas, loaded }) => {
    await week(canvas);
    const thursday = hoursOf(canvas, "2026-12-17");
    await dragTo(rowOf(canvas, "Feed the birds"), {
      from: 0,
      onto: thursday,
      to: heightOf(thursday, 16),
    });
    await waitFor(() =>
      expect(valueOf(loaded, birds, due)).toBe("2026-12-17T16:00/2026-12-17T17:00"),
    );
    const cell = await cellOf(canvas, "2026-12-18");
    const from = heightOf(thursday, 11.5);
    await dragTo(rowOf(canvas, "Plan the beds"), { from, onto: cell, to: box(cell).top + 4 });
    await waitFor(() => expect(valueOf(loaded, beds, due)).toBe("2026-12-18"));
    await waitFor(() =>
      expect(wholeOn(canvas, "Friday, 18 December 2026")).toEqual(["Plan the beds"]),
    );
  },
});

/** `Alt` with up and down moves it a quarter of an hour, and with left and right a day. */
export const RowByTheKeyboard = meta.story({
  ...inAWeek(),
  play: async ({ canvas, userEvent, loaded }) => {
    await week(canvas);
    const focused = () => waitFor(() => expect(linkOf(canvas, "Order wood")).toHaveFocus());
    linkOf(canvas, "Order wood").focus();
    for (const _ of [1, 2, 3]) {
      await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
      await focused();
    }
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() =>
      expect(valueOf(loaded, wood, due)).toBe("2026-12-16T13:45/2026-12-16T15:15"),
    );
    await focused();
  },
});

/** A row's "…" has the same. */
export const MenuOfARow = meta.story({
  ...inAWeek(),
  play: async ({ canvas, userEvent }) => {
    await week(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "More for Order wood" }));
    await waitFor(async () => expect(await item(/^Move a week later/)).toBeVisible());
  },
});

export const MovedByItsMenu = meta.story({
  ...inAWeek(),
  play: async ({ canvas, userEvent, loaded }) => {
    await week(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "More for Order wood" }));
    await userEvent.click(await item(/^Move 15 minutes later/));
    await waitFor(() =>
      expect(valueOf(loaded, wood, due)).toBe("2026-12-15T14:45/2026-12-15T16:15"),
    );
  },
});

/** A press on a free hour starts a row there that takes an hour. */
export const NewAtAnHour = meta.story({
  ...inAWeek(),
  play: async ({ canvas, userEvent, loaded }) => {
    await week(canvas);
    const friday = hoursOf(canvas, "2026-12-18");
    const free = canvas.getByRole("button", { name: "New at an hour of Friday, 18 December 2026" });
    // It comes into sight now, and not under the pointer.
    free.focus();
    const { left } = box(friday);
    await userEvent.pointer({
      keys: "[MouseLeft]",
      target: free,
      coords: { clientX: left + 20, clientY: heightOf(friday, 14.6) },
    });
    const title = await canvas.findByRole("textbox", { name: "Title" });
    await waitFor(() => expect(title).toHaveFocus());
    await expect(friday).toContainElement(title);
    await userEvent.keyboard("Bring in the wood{Enter}");
    await waitFor(() =>
      expect(atHoursOn(canvas, "Friday, 18 December 2026")).toEqual(["Bring in the wood"]),
    );
    await expect(known(loaded).rows.at(-1)!.values[due.id]).toBe(
      "2026-12-18T14:30/2026-12-18T15:30",
    );
  },
});

/** New in the bar and "+" start one for a whole day. */
export const NewForADay = meta.story({
  ...inAWeek(),
  play: async ({ canvas, userEvent }) => {
    await week(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "The week after" }));
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    const monday = within(await canvas.findByRole("list", { name: "Monday, 21 December 2026" }));
    await waitFor(() => expect(monday.getByRole("textbox", { name: "Title" })).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await userEvent.click(canvas.getByRole("button", { name: "New on Friday, 25 December 2026" }));
    const friday = within(await canvas.findByRole("list", { name: "Friday, 25 December 2026" }));
    await expect(friday.getByRole("textbox", { name: "Title" })).toBeVisible();
  },
});

/** Where a row is before or after the hours of a working day, those show too. */
export const EarlyAndLate = meta.story({
  ...inAWeek({
    rows: [
      ...rows,
      at(58, "Water the greenhouse", "2026-12-17T06:30/2026-12-17T07:00"),
      at(59, "Watch the stars", "2026-12-18T22:30/2026-12-19T01:00"),
    ],
  }),
  play: async ({ canvas }) => {
    await week(canvas);
    await expect(atHoursOn(canvas, "Friday, 18 December 2026")).toEqual(["Watch the stars"]);
    // It ends after midnight, so it stands on both days, from the first hour to the last.
    await expect(atHoursOn(canvas, "Saturday, 19 December 2026")).toEqual(["Watch the stars"]);
    await expect(canvas.queryByRole("button", { name: "Later hours" })).not.toBeInTheDocument();
    rowOf(canvas, "Water the greenhouse").scrollIntoView({ block: "nearest" });
  },
});

/** The hours after a working day show on a press. */
export const LaterHours = meta.story({
  ...inAWeek(),
  play: async ({ canvas, userEvent }) => {
    await week(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "The week after" }));
    const later = await canvas.findByRole("button", { name: "Later hours" });
    const height = box(hoursOf(canvas, "2026-12-21")).height;
    await userEvent.click(later);
    await expect(box(hoursOf(canvas, "2026-12-21")).height).toBeGreaterThan(height);
    await expect(canvas.getByRole("button", { name: "Fewer hours" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  },
});

const hoursInAWeek = inAWeek();
/** The hours that show already stay beside the ones that come. */
export const TheHoursMoveAsTheyOpen = meta.story({
  ...hoursInAWeek,
  parameters: { ...hoursInAWeek.parameters, moves: true },
  play: async ({ canvas, userEvent }) => {
    await week(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "The week after" }));
    const later = await canvas.findByRole("button", { name: "Later hours" });
    const { top } = box(later);
    await userEvent.click(later);
    const fewer = canvas.getByRole("button", { name: "Fewer hours" });
    const all = box(hoursOf(canvas, "2026-12-21")).height;
    await expect(settling(document.body)).not.toBeNull();
    await expect(box(fewer).top).toBeLessThan(top + all);
    await settling(document.body);
    await expect(box(hoursOf(canvas, "2026-12-21")).bottom).toBeLessThan(box(fewer).top + 4);
  },
});

/** A line goes over today at what time it is. */
export const TimeNow = meta.story({
  ...atRest,
  beforeEach: [inTheMorning, atRest.beforeEach],
  play: async ({ canvas }) => {
    await week(canvas);
    const today = hoursOf(canvas, "2026-12-15");
    await expect(box(today.querySelector("[data-now]")!).top).toBeCloseTo(
      heightOf(today, 9 + new Date(Date.now()).getMinutes() / 60),
      -1,
    );
    await expect(hoursOf(canvas, "2026-12-16").querySelector("[data-now]")).toBeNull();
  },
});

const alsoIn = property(30, "Check again", "formula", { formula: `{property:${due.id}}` });
/** What a Formula gives can't be changed: nothing is dragged, and no hour starts a row. */
export const DaysFromAFormula = meta.story({
  ...inAWeek({
    views: [{ ...byDue, on: alsoIn.id }],
    properties: [picked.state, who, due, alsoIn],
  }),
  play: async ({ canvas }) => {
    await week(canvas);
    await expect(rowOf(canvas, "Clean the tools")).not.toHaveAttribute("data-drag-source");
    await expect(canvas.queryByRole("button", { name: /^New (on|at)/ })).not.toBeInTheDocument();
  },
});

/** A calendar's "…" says how much of it shows. */
export const MonthMadeAWeek = meta.story({
  ...inAWeek({ views: [{ ...byDue, calendar: { step: "month" } }] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await canvas.findByRole("table", { name: "December 2026" });
    await userEvent.click(canvas.getByRole("button", { name: "More for the View Week" }));
    (await item("Time shown")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Week"));
    await week(canvas);
    await waitFor(() => expect(known(loaded).setup.views[0]!.calendar).toEqual({ step: "week" }));
  },
});

/** The week is a line of days with marks, and under it stand the day that is picked and its hours. */
export const OnAPhone = meta.story({
  ...inAWeek(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole("table", { name: "December 2026" });
    await expect(wholeOn(canvas, "Tuesday, 15 December 2026")).toEqual(["Dig the new pond"]);
    await expect(atHoursOn(canvas, "Tuesday, 15 December 2026")).toEqual([
      "Call the seed shop",
      "Meet the beekeeper",
      "Order wood",
    ]);
    await userEvent.click(
      canvas.getByRole("button", { name: "Thursday, 17 December 2026, 1 row" }),
    );
    await expect(atHoursOn(canvas, "Thursday, 17 December 2026")).toEqual(["Plan the beds"]);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});

export const InGerman = meta.story({
  ...inAWeek(),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Frühere Stunden" })).toBeVisible();
  },
});
