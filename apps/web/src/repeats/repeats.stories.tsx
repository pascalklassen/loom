import type { Repeat } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within, type UserEventObject } from "storybook/test";
import {
  body,
  gardenJobs,
  known,
  phone,
  rowTitles,
  table,
} from "../../.storybook/database-story.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { dailyNotesQuery } from "../daily-notes/daily-notes-query.ts";
import {
  databasePage,
  idOf,
  jobs,
  picked,
  property,
  seedDatabase,
  seedListed,
  setupOf,
  templates,
  tenRows,
  tenTasks,
  type SampleRow,
} from "../databases/database-samples.ts";
import { samplePage } from "../pages/page-samples.ts";
import { orpc } from "../rpc/client.ts";

// A Template that makes rows by itself: the line on it, its setup for each step, a row that
// repeats, and one that came by itself. In the stories it is Tuesday, 15 December 2026.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const { pruning } = templates;
const properties = [picked.state, picked.size, jobs.who, jobs.due, jobs.started];
const rows: SampleRow[] = tenRows.slice(0, 4).map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
const [hedge, fence] = rows;

const monthly: Repeat = {
  every: 1,
  unit: "month",
  monthday: 1,
  from: "2026-12-01",
  date: jobs.due.id,
  ahead: 365,
};
type Garden = Parameters<typeof gardenJobs>[0];
/** The Template of a job, open, which repeats like this. */
const repeating = (repeat: Repeat | null, more: Garden = {}) =>
  gardenJobs({
    rows,
    properties,
    templates: [pruning],
    at: pruning.page,
    ...(repeat ? { repeats: [{ ...repeat, template: pruning.page.id }] } : {}),
    ...more,
  });

type User = Pick<UserEventObject, "click" | "clear" | "type" | "keyboard">;
const panel = async () => {
  const shown = await body().findByRole("dialog", { name: "Repeat" });
  await waitFor(() => expect(shown).toBeVisible());
  return within(shown);
};
const open = async (canvas: Canvas, userEvent: User, name = "Change…") => {
  await userEvent.click(await canvas.findByRole("button", { name }));
  return panel();
};
const pick = async (its: Canvas, userEvent: User, label: RegExp, name: string) => {
  await userEvent.click(its.getByRole("button", { name: label }));
  await userEvent.click(await body().findByRole("menuitem", { name }));
};
const type = async (its: Canvas, userEvent: User, label: string, words: string) => {
  const field = its.getByRole("textbox", { name: label });
  await userEvent.clear(field);
  await userEvent.type(field, words);
};
const repeatNow = (loaded: Loaded, template = pruning.page.id) =>
  known(loaded).setup.repeats?.find((each) => each.template === template);
const nextIs = (its: Canvas, words: string) =>
  waitFor(() => expect(its.getByText(/^Next:/)).toHaveTextContent(words));

/** A Template says when it makes a row, and that rows to come follow it. */
export const OnATemplate = meta.story({
  ...repeating(monthly),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("Repeats every month on the 1st, a year ahead."),
    ).toBeVisible();
    await expect(
      canvas.getByText(/stay as they are, and rows still to come follow it\.$/),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Change…" })).toBeVisible();
  },
});

/** One that doesn't offers it. Its setup starts with each month from today on. */
export const ToSetUp = meta.story({
  ...repeating(null),
  play: async ({ canvas, userEvent }) => {
    const its = await open(canvas, userEvent, "Repeat…");
    await expect(its.getByRole("button", { name: "Repeat" })).toBeVisible();
    await expect(its.queryByRole("button", { name: "Stop repeating" })).toBeNull();
  },
});

/** Confirmed, the line says it. */
export const NotYet = meta.story({
  ...repeating(null),
  play: async ({ canvas, userEvent, loaded }) => {
    const its = await open(canvas, userEvent, "Repeat…");
    // Each month from today on, into the first Date there is, on its day.
    await expect(its.getByRole("textbox", { name: "Every how many" })).toHaveValue("1");
    await nextIs(its, "Next: Today · 15 Jan 2027 · 15 Feb 2027.");
    await userEvent.click(its.getByRole("button", { name: "Repeat" }));
    await expect(await canvas.findByText("Repeats every month on the 15th.")).toBeVisible();
    await expect(repeatNow(loaded)).toMatchObject({ unit: "month", date: jobs.due.id, ahead: 0 });
    await waitFor(() =>
      expect(body().getByText("“Prune a tree” repeats every month on the 15th")).toBeVisible(),
    );
  },
});

/** By months: on which day, with the next three. */
export const ByMonths = meta.story({
  ...repeating(monthly),
  play: async ({ canvas, userEvent }) => {
    const its = await open(canvas, userEvent);
    await type(its, userEvent, "On which day of the month", "31");
    await nextIs(its, "Next: 31 Dec · 31 Jan 2027 · 28 Feb 2027. 12 rows are there at once.");
    await expect(its.getByText("or the last of a shorter month")).toBeVisible();
  },
});

/** By weeks: every other Thursday. */
export const ByWeeks = meta.story({
  ...repeating({ ...monthly, ahead: 30 }),
  play: async ({ canvas, userEvent, loaded }) => {
    const its = await open(canvas, userEvent);
    await pick(its, userEvent, /^Repeats by/, "week");
    const days = within(its.getByRole("group", { name: "On which weekdays" }));
    // The one of its first day, until others are picked.
    await expect(days.getByRole("button", { name: "Tuesday" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(days.getByRole("button", { name: "Thursday" }));
    await userEvent.click(days.getByRole("button", { name: "Tuesday" }));
    await type(its, userEvent, "Every how many", "2");
    await nextIs(its, "Next: Thursday · 31 Dec · 14 Jan 2027. 3 rows are there at once.");
    await userEvent.click(its.getByRole("button", { name: "Save" }));
    await expect(
      await canvas.findByText("Repeats every 2 weeks on Thursday, a month ahead."),
    ).toBeVisible();
    await expect(repeatNow(loaded)).toEqual({
      template: pruning.page.id,
      every: 2,
      unit: "week",
      weekdays: [4],
      from: "2026-12-01",
      date: jobs.due.id,
      ahead: 30,
    });
    await open(canvas, userEvent);
  },
});

/** By days, which has no further question. */
export const ByDays = meta.story({
  ...repeating({ ...monthly, ahead: 7 }),
  play: async ({ canvas, userEvent }) => {
    const its = await open(canvas, userEvent);
    await pick(its, userEvent, /^Repeats by/, "day");
    await type(its, userEvent, "Every how many", "10");
    await nextIs(its, "Next: Monday · 31 Dec · 10 Jan 2027.");
  },
});

/** By years, on the day it is from. */
export const ByYears = meta.story({
  ...repeating({ ...monthly, from: "2026-12-24", ahead: 91 }),
  play: async ({ canvas, userEvent }) => {
    const its = await open(canvas, userEvent);
    await pick(its, userEvent, /^Repeats by/, "year");
    await nextIs(its, "Next: 24 Dec · 24 Dec 2027 · 24 Dec 2028.");
  },
});

/** With an end, which is a day; without one it is for good again. */
export const WithAnEnd = meta.story({
  ...repeating({ ...monthly, until: "2027-01-31", ahead: 0 }),
  play: async ({ canvas, userEvent }) => {
    await expect(
      await canvas.findByText("Repeats every month on the 1st, until 31 Jan 2027."),
    ).toBeVisible();
    const its = await open(canvas, userEvent);
    await nextIs(its, "Next: 1 Jan 2027.");
    await expect(its.getByRole("button", { name: "Until which day: 31 Jan 2027" })).toBeVisible();
    // It is about whole days, whatever a Date can hold.
    await userEvent.click(its.getByRole("button", { name: "Until which day: 31 Jan 2027" }));
    const field = await body().findByRole("textbox", { name: "Until which day" });
    await userEvent.clear(field);
    await userEvent.type(field, "5 Jan 14:30{Enter}");
    await expect(await body().findByRole("alert")).toHaveTextContent("This isn't a day.");
  },
});

/** Over: its last day is behind. */
export const Over = meta.story({
  ...repeating({ ...monthly, from: "2026-10-01", until: "2026-12-01", ahead: 0 }),
  play: async ({ canvas, userEvent }) => {
    const its = await open(canvas, userEvent);
    await expect(its.getByText("It is over: no day is to come.")).toBeVisible();
  },
});

/** What can't work says why, and can't be saved. */
export const ThatCantWork = meta.story({
  ...repeating({ ...monthly, until: "2026-12-31" }),
  play: async ({ canvas, userEvent }) => {
    const its = await open(canvas, userEvent);
    await type(its, userEvent, "On which day of the month", "32");
    await expect(its.getByRole("alert")).toHaveTextContent("A month has the days from 1 to 31.");
    await expect(its.getByRole("button", { name: "Save" })).toBeDisabled();
  },
});

/** Stopped, its rows to come go, and Undo brings them back. */
export const Stopped = meta.story({
  ...repeating(monthly),
  play: async ({ canvas, userEvent, loaded }) => {
    const its = await open(canvas, userEvent);
    await userEvent.click(its.getByRole("button", { name: "Stop repeating" }));
    await expect(await canvas.findByRole("button", { name: "Repeat…" })).toBeVisible();
    await expect(repeatNow(loaded)).toBeUndefined();
    await waitFor(() =>
      expect(
        body().getByText("Rows still to come that nobody changed are in the Trash."),
      ).toBeVisible(),
    );
  },
});

const fenceDue = { ...fence!, values: { ...fence!.values, [jobs.due.id]: "2026-12-17" } };
/** A row repeats from its own day on: that makes a Template from it. */
export const ARow = meta.story({
  ...repeating(null, { at: databasePage, rows: [hedge!, fenceDue] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Repeat…" }));
    const its = await panel();
    await nextIs(its, "Next: Thursday · 17 Jan 2027 · 17 Feb 2027.");
    await userEvent.click(its.getByRole("button", { name: "Repeat" }));
    await waitFor(() =>
      expect(body().getByText("Made a Template from it. This row is the first.")).toBeVisible(),
    );
    await expect(known(loaded).setup.repeats).toMatchObject([{ from: "2026-12-17" }]);
    await expect(rowTitles(canvas)).toHaveLength(2);
  },
});

const cameRow = { ...fence!, values: { ...fence!.values, [jobs.due.id]: "2027-01-01" } };
/** A row that came by itself says so, and leads to its Template. */
export const ARowThatCame = meta.story({
  ...repeating(monthly, { at: fence!.page, rows: [cameRow] }),
  beforeEach: ({ loaded }: { loaded: Loaded }) => {
    const undo = repeating(monthly, { at: fence!.page, rows: [cameRow] }).beforeEach({ loaded });
    (loaded.queryClient as QueryClient).setQueryData(
      orpc.database.madeBy.queryKey({ input: { pageId: fence!.page.id } }),
      () => ({ template: pruning.page.id, day: "2027-01-01" }),
    );
    return undo;
  },
  play: async ({ canvas }) => {
    const line = await canvas.findByText(/^Made by itself for 1 Jan 2027, from the Template/);
    await expect(line).toBeVisible();
    await expect(within(line).getByRole("link", { name: /Prune a tree/ })).toHaveAttribute(
      "href",
      `/pages/${pruning.page.id}`,
    );
  },
});

/** Where the daily notes are kept no row repeats. */
export const NotForDailyNotes = meta.story({
  ...repeating(null, { at: databasePage }),
  beforeEach: ({ loaded }: { loaded: Loaded }) => {
    const undo = repeating(null, { at: databasePage }).beforeEach({ loaded });
    (loaded.queryClient as QueryClient).setQueryData(dailyNotesQuery.queryKey, {
      databaseId: databasePage.id,
      todaysId: null,
    });
    return undo;
  },
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Repeat…" }));
    const its = await panel();
    await expect(its.getByText(/^Rows here can't repeat/)).toBeVisible();
    await expect(its.queryByRole("button", { name: "Repeat" })).toBeNull();
  },
});

/** On a phone the setup is a sheet. */
export const OnAPhone = meta.story({
  ...repeating({ ...monthly, unit: "week", weekdays: [1, 4], ahead: 30 }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const its = await open(canvas, userEvent);
    await nextIs(its, "Next: Thursday · Monday · 24 Dec. 9 rows are there at once.");
    await expect(its.getByRole("button", { name: "Save" })).toBeVisible();
  },
});

/** And the line on the Template, with much to say. */
export const TheLineOnAPhone = meta.story({
  ...repeating({
    ...monthly,
    every: 2,
    unit: "week",
    weekdays: [1, 3, 5],
    until: "2027-12-31",
    ahead: 182,
  }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(
        "Repeats every 2 weeks on Monday, Wednesday and Friday, until 31 Dec 2027, half a year ahead.",
      ),
    ).toBeVisible();
  },
});

/** A plot is let from a day on, some until another one, for so many hours of work a month. */
const plots = samplePage(idOf("ba", 9700), "Plots", 60, { database: true });
const lets = {
  since: property(60, "Since", "date"),
  until: property(61, "Let until", "date"),
  hours: property(62, "Hours", "number"),
  who: property(63, "Who", "text"),
};
const plot = property(64, "Plot", "pages", { linksTo: plots.id, single: true });
const letPlots: SampleRow[] = (
  [
    ["By the pond", { [lets.since.id]: "2026-03-20", [lets.hours.id]: 4 }],
    ["The hill", { [lets.since.id]: "2027-01-05", [lets.until.id]: "2027-03-31" }],
    ["Behind the shed", {}],
  ] as const
).map(([title, values], index) => ({
  page: samplePage(idOf("ba", 9701 + index), title, index, { parentId: plots.id }),
  values,
}));
const forEach: Repeat = {
  every: 1,
  unit: "month",
  from: "2026-12-01",
  date: jobs.due.id,
  ahead: 60,
  each: {
    by: plot.id,
    begins: lets.since.id,
    ends: lets.until.id,
    takes: [{ property: jobs.hours.id, from: lets.hours.id }],
  },
};
/** The same, where a job can be for a plot. */
const ofPlots = (repeat: Repeat | null, shown = letPlots) => {
  const story = repeating(repeat, {
    properties: [...properties, jobs.hours, plot],
    others: [plots, ...shown.map(({ page }) => page)],
  });
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      seedDatabase(queryClient, plots.id, setupOf(Object.values(lets)), shown);
      seedListed(queryClient, plots, setupOf(Object.values(lets)));
      return undo;
    },
  };
};

/** It can make a row for each of another Database, from its first day until its last. */
export const ForEachOfAnother = meta.story({
  ...ofPlots(forEach),
  play: async ({ canvas, userEvent, loaded }) => {
    await expect(
      await canvas.findByText(
        "Repeats every month, for each Plot, from its Since, until its Let until, 60 days ahead.",
      ),
    ).toBeVisible();
    const its = await open(canvas, userEvent);
    await expect(
      its.getByRole("button", { name: "What it makes: One for each Plot" }),
    ).toBeVisible();
    await expect(its.getByRole("button", { name: "Which day it begins: Its Since" })).toBeVisible();
    await expect(its.getByText("Empty, it is the day each begins on")).toBeVisible();
    await nextIs(its, "Next: Sunday · 5 Jan 2027 · 20 Jan 2027. 4 rows are there at once.");
    await nextIs(its, "They are for 2 of the 3 rows in Plots.");
    const takes = within(its.getByRole("group", { name: "Takes over" }));
    await userEvent.click(takes.getByRole("checkbox", { name: "Who" }));
    await userEvent.click(its.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(repeatNow(loaded)?.each?.takes?.map(({ property: id }) => id)).toEqual([
        jobs.who.id,
        jobs.hours.id,
      ]),
    );
  },
});

/** Picked, it begins with the first Date there, and takes over what has the same name. */
export const PickedForEach = meta.story({
  ...ofPlots(null),
  play: async ({ canvas, userEvent, loaded }) => {
    const its = await open(canvas, userEvent, "Repeat…");
    await pick(its, userEvent, /^What it makes: One row/, "One for each Plot");
    await expect(
      await its.findByRole("button", { name: "Which day it begins: Its Since" }),
    ).toBeVisible();
    await expect(its.getByRole("checkbox", { name: "Hours" })).toBeChecked();
    await type(its, userEvent, "On which day of the month", "1");
    await pick(its, userEvent, /^Which day it ends/, "Its Let until");
    await nextIs(its, "Next: 1 Jan 2027 · 1 Feb 2027 · 1 Mar 2027.");
    await userEvent.click(its.getByRole("button", { name: "Repeat" }));
    await expect(
      await canvas.findByText(
        "Repeats every month on the 1st, for each Plot, from its Since, until its Let until.",
      ),
    ).toBeVisible();
    await expect(repeatNow(loaded)).toMatchObject({ monthday: 1, each: { by: plot.id } });
  },
});

/** While none there says when it begins, it makes nothing yet. */
export const ForEachOfNone = meta.story({
  ...ofPlots(forEach, letPlots.slice(2)),
  play: async ({ canvas, userEvent }) => {
    const its = await open(canvas, userEvent);
    await expect(its.getByText(/^No row in Plots has a day to come yet\./)).toBeVisible();
    await expect(its.getByRole("button", { name: "Save" })).toBeEnabled();
  },
});

/** On a phone. */
export const ForEachOnAPhone = meta.story({
  ...ofPlots(forEach),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const its = await open(canvas, userEvent);
    await nextIs(its, "They are for 2 of the 3 rows in Plots.");
  },
});
/** In German on a phone, with all it asks. */
export const InGermanOnAPhone = meta.story({
  ...ofPlots(forEach),
  globals: { ...phone, language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Ändern…" }));
    const shown = await body().findByRole("dialog", { name: "Wiederholen" });
    await waitFor(() => expect(shown).toBeVisible());
    const its = within(shown);
    await expect(
      its.getByRole("button", { name: "Was erstellt wird: Eine je Plot" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(its.getByText(/^Als Nächstes:/)).toHaveTextContent(
        "Das gilt für 2 der 3 Zeilen in Plots.",
      ),
    );
  },
});
