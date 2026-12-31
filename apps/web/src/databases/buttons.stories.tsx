import type { Property } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within, type UserEventObject } from "storybook/test";
import { intoTheTrash } from "../../.storybook/database-answers.ts";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  names,
  phone,
  rowTitles,
  valueOf,
} from "../../.storybook/database-story.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  databasePage,
  finish,
  finished,
  jobs,
  optionIn,
  picked,
  property,
  tenToFinish,
  type SampleView,
} from "./database-samples.ts";

// Buttons: a Property that sets values in its row with one press. To press, done, as it is
// set up, and wherever a row shows.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const { state } = picked;
const done = optionIn(state, "Done").id;
const [pruning, fence] = tenToFinish;
const properties = [state, finished, finish, jobs.who];

const toFinish = (more: Parameters<typeof gardenJobs>[0] = {}) =>
  gardenJobs({ rows: tenToFinish, properties, ...more });

const button = (canvas: Canvas, name: string | RegExp) => canvas.findByRole("button", { name });
const setsOf = (loaded: Loaded, name = "Finish") =>
  known(loaded).setup.properties.find((each: Property) => each.name === name)?.sets;
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
const panel = async () => within(await body().findByRole("dialog", { name: "Property" }));
type User = Pick<UserEventObject, "click">;
const setOneMore = async (userEvent: User, name: string) => {
  await userEvent.click((await panel()).getByRole("button", { name: "Set a Property" }));
  await userEvent.click(await item(name));
};

/** One press sets the State and the day. A line says so and has Undo. */
export const ToPress = meta.story({
  ...toFinish(),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await button(canvas, "Finish of Mend the fence"));
    await waitFor(() =>
      expect(body().getByText("Set State to Done and Finished to today.")).toBeVisible(),
    );
    await expect(valueOf(loaded, fence!, state)).toBe(done);
    await expect(valueOf(loaded, fence!, finished)).toBe("2026-12-15");
    // It goes on having the focus.
    await expect(await button(canvas, "Finish of Mend the fence: done")).toHaveFocus();
  },
});

/** Undo gives the row back all that it held. */
export const TakenBack = meta.story({
  ...toFinish(),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await button(canvas, "Finish of Mend the fence"));
    await body().findByText("Set State to Done and Finished to today.");
    await userEvent.click(body().getByRole("button", { name: "Undo", hidden: true }));
    await expect(await button(canvas, "Finish of Mend the fence")).toBeEnabled();
    await expect(valueOf(loaded, fence!, state)).toBe(optionIn(state, "Under way").id);
    await expect(valueOf(loaded, fence!, finished)).toBeUndefined();
  },
});

/** The row holds all of it, on another day too: a press does nothing. */
export const Done = meta.story({
  ...toFinish(),
  play: async ({ canvas, loaded, userEvent }) => {
    const pressed = await button(canvas, "Finish of Prune the apple trees: done");
    await expect(pressed).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(pressed);
    await expect(valueOf(loaded, pruning!, finished)).toBe("2026-12-05");
    await expect(body().queryByText(/^Set State/)).toBeNull();
  },
});

const unfinished: SampleView = {
  name: "To do",
  filters: [{ property: state.id, test: "not", value: "done" }],
};
/** A row that fits its View no more stays until the person is elsewhere. */
export const StaysWhileThePersonIsThere = meta.story({
  ...toFinish({ views: [unfinished] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, "Finish of Mend the fence"));
    await button(canvas, "Finish of Mend the fence: done");
    await expect(rowTitles(canvas)).toContain("Mend the fence");
    await userEvent.click(await button(canvas, "More for the View To do"));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(rowTitles(canvas)).not.toContain("Mend the fence"));
  },
});

const plain = [state, finished, jobs.who, jobs.hours, jobs.done, picked.needs];
const addOne = async (canvas: Canvas, userEvent: Pick<UserEventObject, "click" | "type">) => {
  await userEvent.click(
    within(await names(canvas)).getByRole("button", { name: "Add a Property" }),
  );
  await userEvent.type(await body().findByRole("textbox", { name: "Name" }), "Finish");
  await userEvent.click(body().getByRole("button", { name: "Button" }));
};
/** A new one asks what it sets. */
export const JustAdded = meta.story({
  ...toFinish({ properties: plain }),
  play: async ({ canvas, userEvent }) => {
    await addOne(canvas, userEvent);
    const its = await panel();
    await expect(await its.findByText("It sets nothing yet.")).toBeVisible();
    await expect(its.getByRole("button", { name: "Set a Property" })).toBeVisible();
  },
});

/** A Status, the day of the press, or a value of its own. */
export const BeingSetUp = meta.story({
  ...toFinish({ properties: plain }),
  play: async ({ canvas, loaded, userEvent }) => {
    await addOne(canvas, userEvent);
    // The Done of a Status and the day of the press are what a Button is mostly for.
    await setOneMore(userEvent, "State");
    await setOneMore(userEvent, "Finished");
    await setOneMore(userEvent, "Hours");
    const its = await panel();
    await expect(its.getByRole("button", { name: "What State is set to: Done" })).toBeVisible();
    await expect(
      its.getByRole("button", { name: "Which day Finished is set to: Day of the press" }),
    ).toBeVisible();
    await userEvent.click(its.getByRole("button", { name: "What Hours is set to: empty" }));
    await userEvent.type(await its.findByRole("textbox", { name: "What Hours is set to" }), "2");
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(setsOf(loaded)).toEqual([
        { property: state.id, to: done },
        { property: finished.id, to: { today: true } },
        { property: jobs.hours.id, to: 2 },
      ]),
    );
  },
});

/** A day so many days after the press, and a number that goes up by one. */
export const CountedFromThePress = meta.story({
  ...toFinish({ properties: plain }),
  play: async ({ canvas, loaded, userEvent }) => {
    await addOne(canvas, userEvent);
    await setOneMore(userEvent, "Finished");
    await setOneMore(userEvent, "Hours");
    const its = await panel();
    await userEvent.click(its.getByRole("button", { name: /^Which day Finished is set to/ }));
    await userEvent.click(await item("Days after the press"));
    const days = await its.findByRole("textbox", { name: /^How many days after it Finished/ });
    await expect(days).toHaveValue("7");
    await userEvent.clear(days);
    await userEvent.type(days, "2.5{Enter}");
    await expect(its.getByRole("alert")).toHaveTextContent("It takes whole days");
    await userEvent.clear(days);
    await userEvent.type(days, "14{Enter}");
    await userEvent.click(its.getByRole("button", { name: "How Hours is set: Set to" }));
    await userEvent.click(await item("Add"));
    await expect(
      await its.findByRole("textbox", { name: "How much is added to Hours" }),
    ).toHaveValue("1");
    await waitFor(() =>
      expect(setsOf(loaded)).toEqual([
        { property: finished.id, to: { today: true, plus: 14 } },
        { property: jobs.hours.id, to: { add: 1 } },
      ]),
    );
  },
});

const later: Property = {
  ...finish,
  name: "Later",
  sets: [
    { property: finished.id, to: { today: true, plus: 7 } },
    { property: jobs.hours.id, to: { add: 1 } },
  ],
};
/** One that counts is never done: each press adds one more. */
export const PressedTwice = meta.story({
  ...toFinish({ properties: [finished, jobs.hours, later] }),
  play: async ({ canvas, loaded, userEvent }) => {
    const before = Number(valueOf(loaded, fence!, jobs.hours) ?? 0);
    await userEvent.click(await button(canvas, "Later of Mend the fence"));
    await waitFor(() => expect(valueOf(loaded, fence!, finished)).toBe("2026-12-22"));
    await userEvent.click(await button(canvas, "Later of Mend the fence"));
    await waitFor(() => expect(valueOf(loaded, fence!, jobs.hours)).toBe(before + 2));
  },
});

/** Another value by the list it is picked from elsewhere, over the panel, which stays. */
export const PickingWhatItSets = meta.story({
  ...toFinish(),
  play: async ({ canvas, loaded, userEvent }) => {
    const its = await editColumn(canvas, userEvent, "Finish");
    await userEvent.click(its.getByRole("button", { name: "What State is set to: Done" }));
    const picking = within(await body().findByRole("dialog", { name: "What State is set to" }));
    await userEvent.click(picking.getByRole("option", { name: "Given up" }));
    await waitFor(() =>
      expect(setsOf(loaded)?.[0]).toEqual({
        property: state.id,
        to: optionIn(state, "Given up").id,
      }),
    );
    await waitFor(() =>
      expect(its.getByRole("button", { name: "What State is set to: Given up" })).toHaveFocus(),
    );
  },
});

/** A day of its own, by the calendar every Date has. */
export const ADayOfItsOwn = meta.story({
  ...toFinish(),
  play: async ({ canvas, loaded, userEvent }) => {
    const its = await editColumn(canvas, userEvent, "Finish");
    await userEvent.click(its.getByRole("button", { name: /^Which day Finished is set to/ }));
    await userEvent.click(await item("A day"));
    await userEvent.click(
      await its.findByRole("button", { name: "What Finished is set to: 15 Dec 2026" }),
    );
    await userEvent.click(await body().findByRole("button", { name: "Tomorrow" }));
    await waitFor(() =>
      expect(setsOf(loaded)?.[1]).toEqual({ property: finished.id, to: "2026-12-16" }),
    );
    await expect(
      its.getByRole("button", { name: "What Finished is set to: 16 Dec 2026" }),
    ).toBeVisible();
  },
});

const empty: Property = { ...finish, sets: [] };
/** Without anything to set it can't be pressed, and says why. */
export const NothingToSetYet = meta.story({
  ...toFinish({ properties: [state, finished, empty], at: fence!.page }),
  play: async ({ canvas }) => {
    await expect(
      await button(canvas, "Finish of Mend the fence: It sets nothing yet."),
    ).toBeDisabled();
    await expect(await canvas.findByText("It sets nothing yet.")).toBeVisible();
  },
});

const binned: Property = { ...finished, deleted: true };
const waiting = {
  ...state,
  options: state.options!.map((each) => (each.id === done ? { ...each, deleted: true } : each)),
};
const holed = toFinish({ properties: [waiting, binned, finish, jobs.who] });
/** What was deleted is skipped and named: the Property comes back from here. */
export const WithSomethingDeleted = meta.story({
  ...holed,
  beforeEach: (context: { loaded: Loaded }) => {
    const undo = holed.beforeEach(context);
    intoTheTrash(context.loaded.queryClient as QueryClient, databasePage.id, finished);
    return undo;
  },
  play: async ({ canvas, userEvent }) => {
    // None of it is left to set.
    await expect(
      await button(canvas, "Finish of Mend the fence: All that it set was deleted."),
    ).toBeDisabled();
    const its = await editColumn(canvas, userEvent, "Finish");
    await expect(
      its.getByText(/is to be “Done”, which was deleted, so this is skipped\.$/),
    ).toBeVisible();
    await expect(
      its.getByText(/was deleted, so this is skipped\.$/, { selector: "li:nth-child(2) p" }),
    ).toBeVisible();
    await expect(its.getByRole("button", { name: "Restore Finished" })).toBeVisible();
  },
});

/** Restored from there, it counts again. */
export const RestoredFromItsSetup = WithSomethingDeleted.extend({
  play: async ({ canvas, loaded, userEvent }) => {
    await button(canvas, "Finish of Mend the fence: All that it set was deleted.");
    const its = await editColumn(canvas, userEvent, "Finish");
    await userEvent.click(its.getByRole("button", { name: "Restore Finished" }));
    await expect(
      await its.findByRole("button", { name: /^Which day Finished is set to/ }),
    ).toBeVisible();
    await expect(
      known(loaded).setup.properties.every(({ id, deleted }) => id !== finished.id || !deleted),
    ).toBe(true);
  },
});

const board: SampleView = { name: "Board", layout: "board", by: state.id };
/** On a card it stands under what the card says. The card goes to its new column with the focus. */
export const OnACard = meta.story({
  ...toFinish({ views: [board] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, "Finish of Mend the fence"));
    const cards = within(await canvas.findByRole("list", { name: "Done" }));
    await waitFor(() =>
      expect(cards.getByRole("button", { name: "Finish of Mend the fence: done" })).toHaveFocus(),
    );
  },
});

const calendar: SampleView = {
  name: "Calendar",
  layout: "calendar",
  on: finished.id,
  shown: [finish.id],
};
/** A press gives the row its day, so it goes there with the focus. */
export const OnACalendar = meta.story({
  ...toFinish({ views: [calendar] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, /without a day$/));
    await userEvent.click(await button(canvas, "Finish of Mend the fence"));
    const day = within(await canvas.findByRole("list", { name: "Tuesday, 15 December 2026" }));
    await waitFor(() =>
      expect(day.getByRole("button", { name: "Finish of Mend the fence: done" })).toHaveFocus(),
    );
  },
});

const second = property(33, "Put off", "button", {
  sets: [{ property: state.id, to: optionIn(state, "Waiting for parts").id }],
});
/** Two of them on the row's own page, one to press and one that is done. */
export const OnTheRowsPage = meta.story({
  ...toFinish({ properties: [state, finished, finish, second], at: pruning!.page }),
  play: async ({ canvas, loaded, userEvent }) => {
    await button(canvas, "Finish of Prune the apple trees: done");
    await userEvent.click(await button(canvas, "Put off of Prune the apple trees"));
    await waitFor(() =>
      expect(valueOf(loaded, pruning!, state)).toBe(optionIn(state, "Waiting for parts").id),
    );
    await expect(await button(canvas, "Finish of Prune the apple trees")).toBeEnabled();
  },
});

/** Nothing points there, so why it can't be pressed stands beside it. */
export const NothingToSetOnAPhone = meta.story({
  ...toFinish({ properties: [state, empty] }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(
      await button(canvas, "Finish of Mend the fence: It sets nothing yet."),
    ).toBeDisabled();
  },
});

/** In a list it stands at the row's end, and a press doesn't open the row. */
export const OnAPhone = meta.story({
  ...toFinish(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, "Finish of Mend the fence"));
    await expect(await button(canvas, "Finish of Mend the fence: done")).toBeVisible();
    await expect(canvas.getByRole("list", { name: "Table" })).toBeVisible();
  },
});

/** Where one column shows, beside the card's status. */
export const OnABoardOnAPhone = meta.story({
  ...toFinish({ views: [board] }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(
      await button(canvas, "Finish of Clean out the greenhouse, and wash the panes inside and out"),
    ).toBeVisible();
  },
});

/** What it sets, in the sheet of its Property. */
export const SetUpOnAPhone = meta.story({
  ...toFinish({ at: fence!.page }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, "Finish"));
    const its = await panel();
    await expect(its.getByRole("button", { name: "What State is set to: Done" })).toBeVisible();
    await expect(its.getByRole("button", { name: "Stop setting State" })).toBeVisible();
  },
});
