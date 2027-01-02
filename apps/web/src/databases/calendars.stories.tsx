import type { Property, View } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  dragging,
  gardenJobs,
  known,
  phone,
  valueOf,
  pointer,
  newPage,
  closeOpen,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { settled } from "../../.storybook/settled.ts";
import { orpc } from "../rpc/client.ts";
import {
  jobs,
  picked,
  property,
  rowAt,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View as a calendar: a month with the rows on their days, which go from one to another.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { state } = picked;
const { due, who } = jobs;
const properties = [state, who, due];
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
const fence = rows[1]!;
const beans = rows[9]!;
const byDue: SampleView = { name: "Calendar", layout: "calendar", on: due.id, shown: [who.id] };

/** The jobs in the garden on a calendar. */
const onCalendar = (view: SampleView = byDue, more: Parameters<typeof gardenJobs>[0] = {}) =>
  gardenJobs({ rows, properties, views: [view, { name: "Table" }], ...more });

const viewNow = (loaded: Loaded): View => known(loaded).setup.views[0]!;
const month = (canvas: Canvas, name = "December 2026") => canvas.findByRole("table", { name });
/** The titles of a day's rows, from the top. */
const rowsOn = (canvas: Canvas, day: string) => {
  const list = canvas.queryByRole("list", { name: day });
  if (!list) return [];
  return within(list)
    .queryAllByRole("link")
    .map((each: HTMLElement) => each.querySelector("span")!.textContent);
};
const linkOf = (canvas: Canvas, name: string) =>
  canvas.getByRole("link", { name: new RegExp(`^${name}`) });
const rowOf = (canvas: Canvas, name: string) => linkOf(canvas, name).closest("li")!;
const cellOf = async (canvas: Canvas, day: string) =>
  (await month(canvas)).querySelector(`time[datetime="${day}"]`)!.closest("td")!;
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
const without = (canvas: Canvas, rowsThere: string) =>
  canvas.findByRole("button", { name: `${rowsThere} without a day` });

/** Its rows on their days, with what else the View shows, and today marked. */
export const Month = meta.story({
  ...onCalendar(),
  play: async ({ canvas }) => {
    await month(canvas);
    await expect(rowsOn(canvas, "Tuesday, 15 December 2026")).toEqual(["Mend the fence"]);
    await expect(rowOf(canvas, "Mend the fence")).toHaveTextContent("Mend the fenceKim");
    await expect((await cellOf(canvas, "2026-12-15")).querySelector("time")).toHaveAttribute(
      "aria-current",
      "date",
    );
    await expect(await without(canvas, "2 rows")).toHaveAttribute("aria-expanded", "false");
  },
});

/** Back, forward and today. Days of the next month that show in the last week have their rows too. */
export const OtherMonths = meta.story({
  ...onCalendar(),
  play: async ({ canvas, userEvent }) => {
    await month(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "The month after" }));
    await month(canvas, "January 2027");
    await expect(rowsOn(canvas, "Tuesday, 5 January 2027")).toEqual(["Plan the beds"]);
    await userEvent.click(canvas.getByRole("button", { name: "The month before" }));
    await userEvent.click(canvas.getByRole("button", { name: "The month before" }));
    await month(canvas, "November 2026");
    await userEvent.click(canvas.getByRole("button", { name: "Today" }));
    await month(canvas);
  },
});

/** Whoever comes back to it finds the month they were at. */
export const MonthIsKept = meta.story({
  ...onCalendar(),
  play: async ({ canvas, userEvent }) => {
    await month(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "The month after" }));
    await userEvent.click(canvas.getByRole("tab", { name: "Table" }));
    await canvas.findByRole("tabpanel", { name: "Table" });
    await userEvent.click(canvas.getByRole("tab", { name: "Calendar" }));
    await month(canvas, "January 2027");
  },
});

const busy: SampleRow[] = [
  "Rake the leaves",
  "Clean the tools",
  "Feed the birds",
  "Oil the gate",
].map((title, index) => rowAt(20 + index, title, { [due.id]: "2026-12-22", [who.id]: "Kim" }));
const aBusyDay = [...rows, ...busy];

/** Three rows of a day show, and how many more there are. */
export const FullDay = meta.story({
  ...onCalendar(byDue, { rows: aBusyDay }),
  play: async ({ canvas }) => {
    await month(canvas);
    await expect(rowsOn(canvas, "Tuesday, 22 December 2026")).toHaveLength(3);
    await expect(canvas.getByRole("button", { name: /^2 more/ })).toBeVisible();
  },
});

const box = (element: Element) => element.getBoundingClientRect();
/** The rows of a day stand apart, and "…" stands within its row, clear of its edges. */
export const RoomBetweenRows = meta.story({
  ...onCalendar(byDue, { rows: aBusyDay }),
  play: async ({ canvas }) => {
    await month(canvas);
    const [first, second] = [
      ...canvas.getByRole("list", { name: "Tuesday, 22 December 2026" }).children,
    ];
    await expect(box(second!).top - box(first!).bottom).toBeGreaterThanOrEqual(6);
    const more = within(second as HTMLElement).getByRole("button", { name: /^More for/ });
    more.focus();
    await expect(more).toBeVisible();
    await expect(box(more).top - box(second!).top).toBeGreaterThanOrEqual(4);
    await expect(box(second!).right - box(more).right).toBeGreaterThanOrEqual(4);
    await expect(box(second!).bottom - box(more).bottom).toBeGreaterThanOrEqual(4);
  },
});

/** Opened it has all of them. */
export const FullDayOpened = meta.story({
  ...onCalendar(byDue, { rows: aBusyDay }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^2 more/ }));
    await expect(rowsOn(canvas, "Tuesday, 22 December 2026")).toHaveLength(5);
    await expect(canvas.getByRole("button", { name: /^Show fewer/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  },
});

const atRest = onCalendar();
/** The day that would take it is filled. */
export const DragUnderWay = meta.story({
  ...atRest,
  parameters: {
    ...atRest.parameters,
    // What is dragged is faded for as long as it is held.
    a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
  },
  play: async ({ canvas }) => {
    const friday = await cellOf(canvas, "2026-12-18");
    const drag = dragging(rowOf(canvas, "Mend the fence"), friday, {});
    await drag.over();
    await waitFor(() => expect(friday).toHaveAttribute("data-over"));
    await expect(await cellOf(canvas, "2026-12-15")).not.toHaveAttribute("data-over");
  },
});

/** Dropped, it has that day. */
export const RowDropped = meta.story({
  ...onCalendar(),
  play: async ({ canvas, loaded }) => {
    const friday = await cellOf(canvas, "2026-12-18");
    const drag = dragging(rowOf(canvas, "Mend the fence"), friday, {});
    await drag.over();
    drag.drop();
    await waitFor(() =>
      expect(rowsOn(canvas, "Friday, 18 December 2026")).toEqual(["Mend the fence"]),
    );
    await waitFor(() => expect(valueOf(loaded, fence, due)).toBe("2026-12-18"));
  },
});

const timed = rows.map((row) =>
  row === fence
    ? { ...row, values: { ...row.values, [due.id]: "2026-12-15T14:30/2026-12-15T16:00" } }
    : row,
);

/** What is for the whole day stands first, and the others go from morning to evening with their times. */
export const TimesOfADay = meta.story({
  ...onCalendar(byDue, {
    rows: ["2026-12-15T14:30/2026-12-15T16:00", "2026-12-15T08:00", "2026-12-15/2026-12-17"].map(
      (held, index) => ({ ...rows[index]!, values: { ...rows[index]!.values, [due.id]: held } }),
    ),
  }),
  play: async ({ canvas }) => {
    await month(canvas);
    await expect(rowsOn(canvas, "Tuesday, 15 December 2026")).toEqual([
      "Order seed potatoes",
      "Mend the fence",
      "Prune the apple trees",
    ]);
    await expect(rowOf(canvas, "Order seed potatoes")).toHaveTextContent("to Thursday");
    await expect(rowOf(canvas, "Prune the apple trees")).toHaveTextContent("14:30–16:00");
  },
});

const pond = rowAt(40, "Dig the new pond", {
  [due.id]: "2026-12-10/2026-12-16",
  [who.id]: "Kim",
});
const shed = rowAt(44, "Paint the shed", { [due.id]: "2026-12-21", [who.id]: "Robin" });
const overDays = onCalendar(byDue, {
  rows: [
    pond,
    rowAt(41, "Robin is away", { [due.id]: "2026-12-14T14:30/2026-12-18T09:00" }),
    rowAt(42, "Dry the seeds", { [due.id]: "2026-12-15/2026-12-17" }),
    rowAt(43, "Mend the fence", { [due.id]: "2026-12-15", [who.id]: "Kim" }),
    shed,
    rowAt(45, "Close for the holidays", { [due.id]: "2026-12-24/2027-01-05" }),
  ],
});
/** Its bars, week by week. */
const barsOf = (canvas: Canvas, name: string) =>
  canvas
    .getAllByRole("link", { name: new RegExp(`^${name}`) })
    .map((each: HTMLElement) => each.closest("li")!);
/** Takes something at one place, and lets it go at another. */
const dragOver = async (
  what: Element,
  { at, onto, drop = true }: { at: number; onto: Element; drop?: boolean },
) => {
  const say = (type: Parameters<typeof pointer>[0], on: Element, clientX: number) =>
    pointer(type, on, { clientX, clientY: box(on).top + 4 });
  const start = box(what).left + box(what).width * at;
  say("pointerdown", what, start);
  say("pointermove", what, start + 8);
  say("pointermove", onto, box(onto).left + 4);
  if (!drop) return;
  await new Promise(requestAnimationFrame);
  say("pointerup", onto, box(onto).left + 4);
};

/** A row over several days is a bar across them, week by week, with the others under it. */
export const OverSeveralDays = meta.story({
  ...overDays,
  play: async ({ canvas }) => {
    await month(canvas);
    const [first, second] = barsOf(canvas, "Dig the new pond");
    const cell = box(await cellOf(canvas, "2026-12-10"));
    await expect(box(first!).width).toBeGreaterThan(cell.width * 3.9);
    await expect(box(second!).width).toBeGreaterThan(cell.width * 2.9);
    // Those that share days stand under each other.
    const [away] = barsOf(canvas, "Robin is away");
    await expect(box(away!).top).toBeGreaterThan(box(second!).bottom);
    await expect(barsOf(canvas, "Close for the holidays")).toHaveLength(2);
    // The day where three go over has no more room.
    await expect(
      canvas.getByRole("button", { name: "1 more on Tuesday, 15 December 2026" }),
    ).toBeVisible();
  },
});

/** Taken at its third day, it goes as far as the pointer does, and stays as long as it is. */
export const BarDropped = meta.story({
  ...overDays,
  play: async ({ canvas, loaded }) => {
    await month(canvas);
    const [bar] = barsOf(canvas, "Dig the new pond");
    await dragOver(bar!, { at: 0.6, onto: await cellOf(canvas, "2026-12-08") });
    await waitFor(() => expect(valueOf(loaded, pond, due)).toBe("2026-12-06/2026-12-12"));
  },
});

/** The days it would be on are filled. */
export const BarUnderWay = meta.story({
  ...overDays,
  parameters: {
    ...overDays.parameters,
    a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
  },
  play: async ({ canvas }) => {
    await month(canvas);
    const onto = await cellOf(canvas, "2026-12-21");
    await dragOver(barsOf(canvas, "Dry the seeds")[0]!, { at: 0, onto, drop: false });
    for (const day of ["2026-12-21", "2026-12-23"]) {
      const cell = await cellOf(canvas, day);
      await waitFor(() => expect(cell).toHaveAttribute("data-over"));
    }
    await expect(await cellOf(canvas, "2026-12-24")).not.toHaveAttribute("data-over");
  },
});

/** By its edge a row of one day is drawn out over more, and with `Alt`, `Shift` and an arrow too. */
export const DrawnOut = meta.story({
  ...overDays,
  play: async ({ canvas, userEvent, loaded }) => {
    await month(canvas);
    const edge = rowOf(canvas, "Paint the shed").querySelector("[data-row-end]")!;
    await dragOver(edge, { at: 0.5, onto: await cellOf(canvas, "2026-12-23") });
    await waitFor(() => expect(valueOf(loaded, shed, due)).toBe("2026-12-21/2026-12-23"));
    linkOf(canvas, "Paint the shed").focus();
    await userEvent.keyboard("{Alt>}{Shift>}{ArrowLeft}{/Shift}{/Alt}");
    await waitFor(() => expect(valueOf(loaded, shed, due)).toBe("2026-12-21/2026-12-22"));
  },
});

/** On a phone each of its days has it. */
export const OverSeveralDaysOnAPhone = meta.story({
  ...overDays,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await month(canvas);
    await userEvent.click(
      canvas.getByRole("button", { name: "Wednesday, 16 December 2026, 3 rows" }),
    );
    await expect(rowsOn(canvas, "Wednesday, 16 December 2026")).toEqual([
      "Dig the new pond",
      "Robin is away",
      "Dry the seeds",
    ]);
  },
});

/** A row that has a time keeps it, and its length, on another day. */
export const TimeStays = meta.story({
  ...onCalendar(byDue, { rows: timed }),
  play: async ({ canvas, userEvent, loaded }) => {
    const friday = await cellOf(canvas, "2026-12-18");
    const drag = dragging(rowOf(canvas, "Mend the fence"), friday, {});
    await drag.over();
    drag.drop();
    await waitFor(() =>
      expect(valueOf(loaded, fence, due)).toBe("2026-12-18T14:30/2026-12-18T16:00"),
    );
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await userEvent.click(await item("Change Due…"));
    const panel = within(await body().findByRole("dialog", { name: "Due of Mend the fence" }));
    await expect(panel.getByRole("textbox", { name: "Due of Mend the fence" })).toHaveValue(
      "18 Dec 2026, 14:30–16:00",
    );
    await userEvent.click(panel.getByRole("button", { name: "Thursday, 24 December 2026" }));
    await waitFor(() =>
      expect(rowsOn(canvas, "Thursday, 24 December 2026")).toEqual(["Mend the fence"]),
    );
    await expect(valueOf(loaded, fence, due)).toBe("2026-12-24T14:30/2026-12-24T16:00");
  },
});

/** A drop that is refused goes back. */
export const DropRefused = meta.story({
  ...onCalendar(),
  play: async ({ canvas, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.setValues.mutationKey(), {
      mutationFn: async () => Promise.reject(new Error("There's no such row anymore.")),
    });
    const friday = await cellOf(canvas, "2026-12-18");
    const drag = dragging(rowOf(canvas, "Mend the fence"), friday, {});
    await drag.over();
    drag.drop();
    await waitFor(async () =>
      expect(await body().findByText("Couldn't change Due of “Mend the fence”")).toBeVisible(),
    );
    await waitFor(() =>
      expect(rowsOn(canvas, "Tuesday, 15 December 2026")).toEqual(["Mend the fence"]),
    );
  },
});

/** `Alt` with an arrow moves a row a day or a week, and the month goes along where it must. */
export const RowByTheKeyboard = meta.story({
  ...onCalendar(),
  play: async ({ canvas, userEvent, loaded }) => {
    await month(canvas);
    const focused = () => waitFor(() => expect(linkOf(canvas, "Mend the fence")).toHaveFocus());
    linkOf(canvas, "Mend the fence").focus();
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() =>
      expect(rowsOn(canvas, "Wednesday, 16 December 2026")).toContain("Mend the fence"),
    );
    await focused();
    for (const _ of [1, 2, 3]) {
      await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
      await focused();
    }
    await month(canvas, "January 2027");
    await expect(rowsOn(canvas, "Wednesday, 6 January 2027")).toEqual(["Mend the fence"]);
    await waitFor(() => expect(valueOf(loaded, fence, due)).toBe("2027-01-06"));
  },
});

/** A row's "…" has the same, and any day to pick. */
export const MenuOfARow = meta.story({
  ...onCalendar(),
  play: async ({ canvas, userEvent }) => {
    await month(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await waitFor(async () => expect(await item(/^Move a week later/)).toBeVisible());
    await expect(await item("Change Due…")).toBeVisible();
  },
});

/** Picked in the date picker, the row goes there and has the focus. */
export const DayPicked = meta.story({
  ...onCalendar(),
  play: async ({ canvas, userEvent, loaded }) => {
    await month(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await userEvent.click(await item("Change Due…"));
    const panel = within(await body().findByRole("dialog", { name: "Due of Mend the fence" }));
    await userEvent.click(panel.getByRole("button", { name: "Thursday, 24 December 2026" }));
    await waitFor(() =>
      expect(rowsOn(canvas, "Thursday, 24 December 2026")).toEqual(["Mend the fence"]),
    );
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "More for Mend the fence" })).toHaveFocus(),
    );
    await expect(valueOf(loaded, fence, due)).toBe("2026-12-24");
  },
});

/** "+" on a day opens a new row of that day. The arrows lead from one day's to the next. */
export const NewOnADay = meta.story({
  ...onCalendar(),
  play: async ({ canvas, userEvent, loaded }) => {
    await month(canvas);
    canvas.getByRole("button", { name: "New on Tuesday, 15 December 2026" }).focus();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    const add = canvas.getByRole("button", { name: "New on Wednesday, 23 December 2026" });
    await waitFor(() => expect(add).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    await newPage(canvas);
    await userEvent.keyboard("Bring in the wood");
    await waitFor(() =>
      expect(rowsOn(canvas, "Wednesday, 23 December 2026")).toEqual(["Bring in the wood"]),
    );
    await expect(known(loaded).rows.at(-1)!.values[due.id]).toBe("2026-12-23");
    // Closed, it leads back to its day.
    await closeOpen(canvas);
    await waitFor(() => expect(linkOf(canvas, "Bring in the wood")).toHaveFocus());
  },
});

/** The bar's New starts one today, or on the first of another month that shows. */
export const NewFromTheBar = meta.story({
  ...onCalendar(),
  play: async ({ canvas, userEvent }) => {
    await month(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    const untitled = { name: /^Untitled/ };
    const day = within(await canvas.findByRole("list", { name: "Tuesday, 15 December 2026" }));
    await expect(day.getByRole("link", untitled)).toBeVisible();
    await closeOpen(canvas);
    await waitFor(() => expect(canvas.queryByRole("link", untitled)).toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: "The month after" }));
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    const first = within(await canvas.findByRole("list", { name: "Friday, 1 January 2027" }));
    await expect(first.getByRole("link", untitled)).toBeVisible();
  },
});

/** Those without a day are counted under the month, and listed on a press. */
export const WithoutADay = meta.story({
  ...onCalendar(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await without(canvas, "2 rows"));
    await expect(rowsOn(canvas, "Without a day")).toEqual([
      "Clean out the greenhouse, and wash the panes inside and out",
      "Sow broad beans",
    ]);
  },
});

/** One of them gets its day by a drag, and has none any more once it is dropped back. */
export const GivenADay = meta.story({
  ...onCalendar(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await without(canvas, "2 rows"));
    // The list comes into view as it opens, which scrolls the Page.
    await settled();
    const there = dragging(
      rowOf(canvas, "Sow broad beans"),
      await cellOf(canvas, "2026-12-30"),
      {},
    );
    await there.over();
    there.drop();
    await waitFor(() => expect(valueOf(loaded, beans, due)).toBe("2026-12-30"));
    const back = dragging(rowOf(canvas, "Sow broad beans"), await without(canvas, "1 row"), {});
    await back.over();
    back.drop();
    await without(canvas, "2 rows");
    await waitFor(() => expect(valueOf(loaded, beans, due)).toBeUndefined());
    // Near its edges the Page scrolled, by as much as there was time for.
    const main = canvas.getByRole("main");
    main.scrollTop = main.scrollHeight;
  },
});

const inAWeek: Property = property(30, "Check again", "formula", {
  formula: `{property:${due.id}}+7`,
});
/** What a Formula gives can't be changed: its rows stand on their days and stay there. */
export const DaysFromAFormula = meta.story({
  ...onCalendar({ ...byDue, on: inAWeek.id }, { properties: [...properties, inAWeek] }),
  play: async ({ canvas, userEvent }) => {
    await month(canvas);
    await expect(rowsOn(canvas, "Tuesday, 22 December 2026")).toEqual(["Mend the fence"]);
    await expect(rowOf(canvas, "Mend the fence")).not.toHaveAttribute("data-drag-source");
    await expect(canvas.queryByRole("button", { name: /^New on/ })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await expect(await item(/^Change Check again/)).toHaveTextContent("A Formula gives it.");
  },
});

/** Without a Date there are no days: it offers to add one. */
export const WithoutADate = meta.story({
  ...onCalendar({ name: "Calendar", layout: "calendar" }, { properties: [who] }),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("A calendar needs a Date for its days.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "New row" })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Add a Date" }));
    await month(canvas);
    await without(canvas, "10 rows");
  },
});

/** The Date its days came from was deleted: it says so, has it back, or takes another one. */
export const DateDeleted = meta.story({
  ...onCalendar(byDue, { properties: [state, who, { ...due, deleted: true }, jobs.started] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await expect(
      await canvas.findByText("This calendar took its days from Due, which was deleted."),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Restore Due" })).toBeVisible();
    await expect(viewNow(loaded).on).toBe(due.id);
    await userEvent.click(canvas.getByRole("button", { name: "Use Started" }));
    await month(canvas);
    await waitFor(() => expect(viewNow(loaded).on).toBe(jobs.started.id));
  },
});

/** A View's "…" makes a table a calendar, and says which Date it goes by. */
export const TableMadeACalendar = meta.story({
  ...gardenJobs({ rows, properties: [...properties, jobs.started] }),
  play: async ({ canvas, userEvent, loaded }) => {
    const more = () => canvas.findByRole("button", { name: "More for the View Table" });
    await userEvent.click(await more());
    (await item("Layout")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Calendar"));
    await month(canvas);
    await waitFor(() => expect(viewNow(loaded)).toMatchObject({ layout: "calendar", on: due.id }));
    await userEvent.click(await more());
    (await item("Days from")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await item("Started"));
    await waitFor(() =>
      expect(rowsOn(canvas, "Tuesday, 1 December 2026")).toEqual(["Prune the apple trees"]),
    );
  },
});

/** The month has marks, and the rows of the day that is picked stand under it. */
export const OnAPhone = meta.story({
  ...onCalendar(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await month(canvas);
    await expect(rowsOn(canvas, "Tuesday, 15 December 2026")).toEqual(["Mend the fence"]);
    await userEvent.click(canvas.getByRole("button", { name: "Tuesday, 22 December 2026, 1 row" }));
    await expect(rowsOn(canvas, "Tuesday, 22 December 2026")).toEqual(["Sharpen the shears"]);
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});

/** New goes on the day that is picked, which may have none yet. */
export const NewOnAPhone = meta.story({
  ...onCalendar(),
  globals: phone,
  play: async ({ canvas, userEvent, loaded }) => {
    await month(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "Friday, 25 December 2026" }));
    await expect(canvas.getByText("Nothing on this day.")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await userEvent.keyboard("Feed the birds");
    await closeOpen(canvas);
    await waitFor(() =>
      expect(rowsOn(canvas, "Friday, 25 December 2026")).toEqual(["Feed the birds"]),
    );
    await expect(known(loaded).rows.at(-1)!.values[due.id]).toBe("2026-12-25");
  },
});

/** Moved from its menu, a row goes to that day and the day shows. */
export const MovedOnAPhone = meta.story({
  ...onCalendar(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await month(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await userEvent.click(await item(/^Move a day later/));
    await waitFor(() =>
      expect(rowsOn(canvas, "Wednesday, 16 December 2026")).toEqual([
        "Mend the fence",
        "Order seed potatoes",
      ]),
    );
  },
});
