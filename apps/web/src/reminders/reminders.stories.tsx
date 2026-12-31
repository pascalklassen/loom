import type { Page, Property, Reminded, Reminder } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within, type UserEventObject } from "storybook/test";
import { body, editColumn, gardenJobs, known, phone } from "../../.storybook/database-story.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  databasePage,
  jobs,
  picked,
  ready,
  tenRows,
  tenTasks,
  type SampleRow,
} from "../databases/database-samples.ts";
import { devicesQuery } from "../settings/devices-query.ts";
import { remindersQuery } from "./reminders-query.ts";

// A Date that reminds: "Remind me" in its panel, and what an open Loom shows once a day is
// near. In the stories it is Tuesday, 15 December 2026.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

/** The last three are for tomorrow, and none of them is done. */
const rows: SampleRow[] = tenRows.slice(0, 4).map(({ page, values }, index) => ({
  page,
  values: {
    ...values,
    ...tenTasks[index]!.values,
    ...(index > 0 ? { [jobs.due.id]: "2026-12-16" } : {}),
  },
}));
const [, fence, seeds, greenhouse] = rows;
const theDay: Reminder = { before: 0, at: "09:00" };
const theEvening: Reminder = { before: 1, at: "18:00" };

const aPhone = {
  id: "phone",
  name: "Safari on iPhone",
  signedInAt: 0,
  lastSeenAt: 0,
  lastSeenFrom: null,
  push: true,
};
const reminding = (
  remind: Reminder[],
  {
    open = [],
    push = true,
    at = databasePage,
  }: { open?: Reminded[]; push?: boolean; at?: Page } = {},
) => {
  const due: Property = { ...jobs.due, ...(remind.length > 0 ? { remind } : {}) };
  const garden = gardenJobs({ at, rows, properties: [picked.state, due, jobs.who, ready] });
  return {
    ...garden,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = garden.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      queryClient.setQueryData(devicesQuery.queryKey, [{ ...aPhone, push }]);
      queryClient.setQueryData(remindersQuery.queryKey, open);
      return undo;
    },
  };
};
const remindNow = (loaded: Loaded, of = jobs.due) =>
  known(loaded).setup.properties.find(({ id }) => id === of.id)?.remind;
type User = Pick<UserEventObject, "click" | "clear" | "type" | "keyboard">;
const item = (name: string) => body().findByRole("menuitem", { name });

/** "Remind me" offers the usual ones first. */
export const RemindMe = meta.story({
  ...reminding([]),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Due");
    await userEvent.click(panel.getByRole("button", { name: "Remind me" }));
    await userEvent.click(await item("The day before at 18:00"));
    await expect(
      await panel.findByRole("button", { name: "Reminder 1: when: The day before" }),
    ).toBeVisible();
    await expect(remindNow(loaded)).toEqual([theEvening]);
  },
});

/** A Formula that gives a Date reminds too: under its line. */
export const OfAFormula = meta.story({
  ...reminding([]),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Ready by", "Formula");
    await userEvent.click(panel.getByRole("button", { name: "Remind me" }));
    await userEvent.click(await item("On the day at 09:00"));
    await waitFor(() => expect(remindNow(loaded, ready)).toEqual([theDay]));
    await expect(panel.getByRole("listitem")).toBeVisible();
  },
});

/** The usual ones, to pick from. */
export const Choices = meta.story({
  ...reminding([]),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Due");
    await userEvent.click(panel.getByRole("button", { name: "Remind me" }));
    await waitFor(async () => expect(await item("On the day at 09:00")).toBeVisible());
  },
});

const time = async (panel: Canvas, userEvent: User, name: string, to: string) => {
  const field = panel.getByLabelText(name);
  await userEvent.clear(field);
  await userEvent.type(field, to);
  await userEvent.keyboard("{Enter}");
};

/** Several, each at a day and a time of one's own. */
export const OnesOwn = meta.story({
  ...reminding([theEvening, theDay]),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Due");
    await time(panel, userEvent, "Reminder 2: at which time", "07:30");
    await waitFor(() =>
      expect(remindNow(loaded)).toEqual([theEvening, { before: 0, at: "07:30" }]),
    );
    await userEvent.click(panel.getByRole("button", { name: "Reminder 1: when: The day before" }));
    await userEvent.click(await item("Another number of days…"));
    const days = await panel.findByRole("textbox", { name: "Reminder 1: how many days before" });
    await waitFor(() => expect(days).toHaveFocus());
    await userEvent.clear(days);
    await userEvent.type(days, "10{Enter}");
    await expect(
      await panel.findByRole("button", { name: "Reminder 1: when: 10 days before" }),
    ).toBeVisible();
    await userEvent.click(
      panel.getByRole("button", { name: "Remove the reminder on the day at 07:30" }),
    );
    await expect(remindNow(loaded)).toEqual([{ before: 10, at: "18:00" }]);
  },
});

/** For Dates with a time, so long before it. Those without one have no such reminder. */
export const BeforeItsTime = meta.story({
  ...reminding([theDay]),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Due");
    await userEvent.click(panel.getByRole("button", { name: "Another reminder" }));
    await userEvent.click(await item("30 minutes before"));
    await userEvent.click(
      await panel.findByRole("button", { name: "Reminder 2: when: 30 minutes before" }),
    );
    await userEvent.click(await item("An hour before"));
    await waitFor(() => expect(remindNow(loaded)).toEqual([theDay, { minutes: 60 }]));
    await expect(panel.queryByLabelText("Reminder 2: at which time")).toBeNull();
    await expect(panel.getByText(/only for Dates with a time/)).toBeVisible();
  },
});

/** Its days while they are typed. */
export const DaysTyped = meta.story({
  ...reminding([theDay]),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Due");
    await userEvent.click(panel.getByRole("button", { name: "Reminder 1: when: On the day" }));
    await userEvent.click(await item("Another number of days…"));
    await waitFor(() =>
      expect(panel.getByRole("textbox", { name: /how many days/ })).toHaveFocus(),
    );
  },
});

/** What can't be read stays, with the reason under it. */
export const ThatCantBe = meta.story({
  ...reminding([theDay, theEvening]),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Due");
    await userEvent.click(panel.getByRole("button", { name: "Reminder 1: when: On the day" }));
    await userEvent.click(await item("Another number of days…"));
    const days = await panel.findByRole("textbox", { name: "Reminder 1: how many days before" });
    await waitFor(() => expect(days).toHaveFocus());
    await userEvent.clear(days);
    await userEvent.type(days, "400{Enter}");
    await expect(await panel.findByText("A number of days, from 0 to 365.")).toBeVisible();
    await expect(days).toHaveValue("400");
    await userEvent.clear(panel.getByLabelText("Reminder 2: at which time"));
    await userEvent.tab();
    await expect(await panel.findByText("It needs a time, such as 09:00.")).toBeVisible();
    await expect(remindNow(loaded)).toEqual([theDay, theEvening]);
  },
});

/** Five are the most there can be. */
export const AllFive = meta.story({
  ...reminding([
    { before: 30, at: "09:00" },
    { before: 7, at: "09:00" },
    { before: 2, at: "12:00" },
    theEvening,
    theDay,
  ]),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Due");
    await expect(panel.getByText("There can be 5 reminders at most.")).toBeVisible();
    await expect(panel.queryByRole("button", { name: "Another reminder" })).toBeNull();
  },
});

/** Without a Device that would hear of it, it says so and leads to Settings. */
export const WithoutADevice = meta.story({
  ...reminding([theDay], { push: false }),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Due");
    await expect(panel.getByText(/^No device has notifications on/)).toBeVisible();
    await expect(panel.getByRole("link", { name: "Turn them on in Settings" })).toHaveAttribute(
      "href",
      "/settings#devices",
    );
  },
});

/** On a phone the panel is a sheet. */
export const OnAPhone = meta.story({
  ...reminding([theEvening, theDay], { push: false, at: fence!.page }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Due" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await expect(panel.getByLabelText("Reminder 2: at which time")).toBeVisible();
  },
});

const about = (day: string, ...those: SampleRow[]): Reminded => ({
  id: `${jobs.due.id}:${day}`,
  in: { id: databasePage.id, title: databasePage.title },
  propertyId: jobs.due.id,
  day,
  rows: those.map(({ page: { id, title } }) => ({ id, title })),
});

/** In an open Loom it stays until it is seen, and leads to its row. */
export const Said = meta.story({
  ...reminding([theEvening], { open: [about("2026-12-16", fence!)] }),
  play: async () => {
    const says = await body().findByText("Tomorrow: Mend the fence");
    await waitFor(() => expect(says).toBeVisible());
    await expect(body().getByRole("button", { name: "Open" })).toBeVisible();
    await expect(body().getByRole("button", { name: "Dismiss" })).toBeVisible();
  },
});

/** One with a time says it. */
export const SaidWithItsTime = meta.story({
  ...reminding([{ minutes: 30 }], {
    open: [
      {
        ...about("2026-12-15", fence!),
        rows: [{ id: fence!.page.id, title: fence!.page.title, at: "14:30" }],
      },
    ],
  }),
  play: async () => {
    const says = await body().findByText("Today, 14:30: Mend the fence");
    await waitFor(() => expect(says).toBeVisible());
  },
});

/** A line of a text by its words, with its Page under it. */
export const SaidByAText = meta.story({
  ...reminding([], {
    open: [
      {
        id: `${databasePage.id}:2026-12-15`,
        in: { id: databasePage.id, title: "Beds for next year" },
        day: "2026-12-15",
        rows: [{ id: databasePage.id, title: "Sow the garlic, then rest.", at: "14:30" }],
      },
    ],
  }),
  play: async () => {
    const says = await body().findByText("Today, 14:30: Sow the garlic, then rest.");
    await waitFor(() => expect(says).toBeVisible());
    await expect(body().getByText("Beds for next year")).toBeVisible();
  },
});

/** Opened, it is seen. */
export const Opened = meta.story({
  ...reminding([theEvening], { open: [about("2026-12-16", fence!)] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await body().findByRole("button", { name: "Open" }));
    await waitFor(() =>
      expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveValue("Mend the fence"),
    );
    await waitFor(() =>
      expect((loaded.queryClient as QueryClient).getQueryData(remindersQuery.queryKey)).toEqual([]),
    );
  },
});

/** Several of one moment are one. */
export const SeveralInOne = meta.story({
  ...reminding([theEvening], { open: [about("2026-12-16", fence!, seeds!, greenhouse!)] }),
  play: async () => {
    const says = await body().findByText("3 for tomorrow");
    await waitFor(() => expect(says).toBeVisible());
  },
});

/** Seen elsewhere, it goes here too. */
export const SeenElsewhere = meta.story({
  ...reminding([theEvening], { open: [about("2026-12-15", seeds!), about("2026-12-16", fence!)] }),
  play: async ({ loaded }) => {
    await body().findByText("Tomorrow: Mend the fence");
    (loaded.queryClient as QueryClient).setQueryData(remindersQuery.queryKey, [
      about("2026-12-15", seeds!),
    ]);
    await waitFor(() => expect(body().queryByText("Tomorrow: Mend the fence")).toBeNull());
    const left = await body().findByText(/^Today: /);
    await expect(within(left.closest("li")!).getByRole("button", { name: "Open" })).toBeVisible();
  },
});

export const SaidOnAPhone = meta.story({
  ...reminding([theEvening], { open: [about("2026-12-16", fence!, seeds!, greenhouse!)] }),
  globals: phone,
  play: async () => {
    const says = await body().findByText("3 for tomorrow");
    await waitFor(() => expect(says).toBeVisible());
  },
});
