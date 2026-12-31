import type { StoredValue, View } from "@loom/contract";
import { expect, fireEvent, waitFor, within } from "storybook/test";
import { body, gardenJobs, known, phone, valueOf } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  jobs,
  picked,
  property,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View as a timeline: a bar for each row from the day it begins to the day it ends.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { state } = picked;
const { who } = jobs;
const begins = property(41, "Begins", "date");
const ends = property(42, "Ends", "date");
/** The last one has no day, and the sixth and the seventh are in other months. */
const days: [from?: string, to?: string][] = [
  ["2026-12-01", "2026-12-12"],
  ["2026-12-14", "2026-12-16"],
  ["2026-12-15"],
  ["2026-11-25", "2026-12-04"],
  ["2026-12-21", "2027-01-08"],
  ["2026-11-02", "2026-11-09"],
  ["2027-02-10", "2027-02-12"],
  ["2026-12-28", "2026-12-29"],
  ["2026-12-07", "2026-12-18"],
  [],
];
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => {
  const [from, to] = days[index]!;
  const held: Record<string, StoredValue> = { ...values, ...tenTasks[index]!.values };
  if (from) held[begins.id] = from;
  if (to) held[ends.id] = to;
  return { page: index === 1 ? { ...page, icon: "🪵" } : page, values: held };
});
const fence = rows[1]!;

/** The same with both days in one Date. */
const ownEnds = rows.map(({ page, values: { [begins.id]: from, [ends.id]: to, ...values } }) => ({
  page,
  values: {
    ...values,
    ...(from ? { [begins.id]: to ? `${String(from)}/${String(to)}` : from } : {}),
  },
}));

const onTimeline = (asked: Partial<SampleView> = {}, held: SampleRow[] = rows) =>
  gardenJobs({
    rows: held,
    properties: [state, who, begins, ends],
    views: [
      {
        name: "Jobs",
        layout: "timeline",
        on: begins.id,
        timeline: { until: ends.id, step: "month" },
        shown: [who.id],
        ...asked,
      },
    ],
  });
const shows = (step: View["timeline"]["step"]) =>
  onTimeline({ timeline: { until: ends.id, step } });

const viewNow = (loaded: Loaded): View => known(loaded).setup.views[0]!;
const line = (canvas: Canvas, name: RegExp) => canvas.findByRole("link", { name });
const barOf = async (canvas: Canvas, name: RegExp) =>
  (await line(canvas, name)).querySelector("[data-bar]") as HTMLElement;
const fenceNow = (loaded: Loaded) => [begins, ends].map((each) => valueOf(loaded, fence, each));
/** Drags along the days with the pointer. */
const pull = (part: Element, by: number) => {
  const { left, top } = part.getBoundingClientRect();
  const at = { pointerId: 1, button: 0, clientY: top + 4 };
  fireEvent.pointerDown(part, { ...at, clientX: left + 2 });
  fireEvent.pointerMove(part, { ...at, clientX: left + 2 + by });
  fireEvent.pointerUp(part, { ...at, clientX: left + 2 + by });
  fireEvent.click(part);
};
const aDay = (part: Element) => part.closest("[data-stretch]")!.getBoundingClientRect().width / 31;

/** Those of other months are counted under it, and so is the one without a day. */
export const ATimeline = meta.story({
  ...onTimeline(),
  play: async ({ canvas, userEvent }) => {
    const list = within(await canvas.findByRole("list", { name: "December 2026" }));
    await expect(list.getAllByRole("listitem")).toHaveLength(7);
    await expect(
      list.getByRole("link", { name: /Mend the fence.*Yesterday to Tomorrow/ }),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "1 row without a day" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "1 row after" }));
    await expect(await canvas.findByRole("list", { name: "February 2027" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Today" }));
    await expect(await canvas.findByRole("list", { name: "December 2026" })).toBeVisible();
  },
});

export const AWeek = meta.story(shows("week"));
export const AQuarter = meta.story(shows("quarter"));
export const AYear = meta.story({
  ...shows("year"),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("list", { name: "2026" })).toBeVisible();
  },
});

/** A dragged bar takes both of its days along, and an end that is dragged goes alone. */
export const Dragged = meta.story({
  ...onTimeline(),
  play: async ({ canvas, loaded }) => {
    const bar = await barOf(canvas, /Mend the fence/);
    pull(bar, 3 * aDay(bar));
    await waitFor(() => expect(fenceNow(loaded)).toEqual(["2026-12-17", "2026-12-19"]));
    pull((await barOf(canvas, /Mend the fence/)).querySelector("[data-bar-end]")!, 2 * aDay(bar));
    await waitFor(() => expect(fenceNow(loaded)).toEqual(["2026-12-17", "2026-12-21"]));
    // It never ends before it begins.
    pull(
      (await barOf(canvas, /Mend the fence/)).querySelector("[data-bar-start]")!,
      20 * aDay(bar),
    );
    await waitFor(() => expect(fenceNow(loaded)).toEqual(["2026-12-21", "2026-12-21"]));
    // The press that ended a drag went nowhere.
    await expect(await line(canvas, /Mend the fence/)).toBeVisible();
  },
});

/** The keys do the same: `Alt` and an arrow for all of it, with `Shift` for the end. */
export const ByTheKeys = meta.story({
  ...onTimeline(),
  play: async ({ canvas, userEvent, loaded }) => {
    (await line(canvas, /Mend the fence/)).focus();
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() => expect(fenceNow(loaded)).toEqual(["2026-12-15", "2026-12-17"]));
    await userEvent.keyboard("{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}");
    await waitFor(() => expect(fenceNow(loaded)).toEqual(["2026-12-15", "2026-12-24"]));
    await expect(await line(canvas, /Mend the fence/)).toHaveFocus();
  },
});

/** Without "Ends on" a bar ends where its Date does, and there it is dragged and moved too. */
export const EndsOfTheirOwn = meta.story({
  ...onTimeline({ timeline: { until: null, step: "month" } }, ownEnds),
  play: async ({ canvas, userEvent, loaded }) => {
    const held = () => valueOf(loaded, fence, begins);
    const bar = await barOf(canvas, /Mend the fence.*Yesterday to Tomorrow/);
    pull(bar.querySelector("[data-bar-end]")!, 2 * aDay(bar));
    await waitFor(() => expect(held()).toBe("2026-12-14/2026-12-18"));
    pull((await barOf(canvas, /Mend the fence/)).querySelector("[data-bar-start]")!, aDay(bar));
    await waitFor(() => expect(held()).toBe("2026-12-15/2026-12-18"));
    (await line(canvas, /Mend the fence/)).focus();
    await userEvent.keyboard("{Alt>}{ArrowRight}{Shift>}{ArrowLeft}{/Shift}{/Alt}");
    await waitFor(() => expect(held()).toBe("2026-12-16/2026-12-18"));
  },
});

/** Where its bars end and how much time shows stand in its "…". */
export const SetUpInItsMenu = meta.story({
  ...onTimeline({ timeline: { until: null, step: "month" } }),
  play: async ({ canvas, userEvent, loaded }) => {
    const pick = async (menu: RegExp, choice: string) => {
      await userEvent.click(await canvas.findByRole("button", { name: "More for the View Jobs" }));
      (await body().findByRole("menuitem", { name: menu })).focus();
      await userEvent.keyboard("{ArrowRight}");
      await userEvent.click(await body().findByRole("menuitem", { name: choice }));
    };
    await pick(/^Ends on/, "Ends");
    await pick(/^Time shown/, "Quarter");
    await waitFor(() =>
      expect(viewNow(loaded).timeline).toEqual({ until: ends.id, step: "quarter" }),
    );
    await expect(await canvas.findByText("Q4 2026")).toBeVisible();
  },
});

/** Its colours are those of the View's rules. */
export const Coloured = meta.story(
  onTimeline({ colours: [{ property: who.id, test: "filled", colour: "amber" }] }),
);

export const NothingToBeginOn = meta.story({
  ...gardenJobs({ rows, properties: [who], views: [{ name: "Jobs", layout: "timeline" }] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/A timeline needs a Date/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add a Date" })).toBeVisible();
  },
});

export const OnAPhone = meta.story({ ...onTimeline(), globals: phone });

export const InGerman = meta.story({ ...onTimeline(), globals: { language: "de-DE" } });
