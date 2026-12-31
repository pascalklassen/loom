import type { Property, Rule } from "@loom/contract";
import { expect, waitFor, within } from "storybook/test";
import { body, editColumn, gardenJobs, known, phone } from "../../.storybook/database-story.ts";
import type { Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { finished, jobs, optionIn, picked, tenToFinish } from "./database-samples.ts";

// What a Status, a Choice or a Checkbox sets by itself as it becomes one of its values. What
// a row then holds is the server's to say, so here is how it is set up.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const { state } = picked;
const done = optionIn(state, "Done").id;
const toToday = { property: finished.id, to: { today: true } } as const;
const byItself = (rules: Rule[] = [], others: readonly Property[] = [finished, jobs.who]) =>
  gardenJobs({ rows: tenToFinish, properties: [{ ...state, rules }, ...others, jobs.done] });
const rulesNow = (loaded: Loaded, of = state) =>
  known(loaded).setup.properties.find(({ id }) => id === of.id)?.rules;
const item = (name: string) => body().findByRole("menuitem", { name });

/** A value is picked, and the day it happens is put in a Date. More can be set along with it. */
export const WhenItBecomesDone = meta.story({
  ...byItself(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    await userEvent.click(panel.getByRole("button", { name: "When it becomes…" }));
    await userEvent.click(await item("Done"));
    await waitFor(() => expect(rulesNow(loaded)).toEqual([{ becomes: done, sets: [toToday] }]));
    const list = within(await panel.findByRole("list", { name: "When it becomes Done, set" }));
    await expect(
      list.getByRole("button", { name: "Which day Finished is set to: Today" }),
    ).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Set a Property" }));
    await userEvent.click(await item("Who"));
    await userEvent.click(await list.findByRole("button", { name: /^What Who is set to/ }));
    await userEvent.keyboard("Kim{Enter}");
    await waitFor(() =>
      expect(rulesNow(loaded)).toEqual([
        { becomes: done, sets: [toToday, { property: jobs.who.id, to: "Kim" }] },
      ]),
    );
  },
});

/** Each value has its own, and the X beside one takes all of it away. */
export const OneForEachValue = meta.story({
  ...byItself([
    { becomes: done, sets: [toToday] },
    {
      becomes: optionIn(state, "Not started").id,
      sets: [{ property: finished.id, to: null }],
    },
  ]),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    await expect(
      await panel.findByRole("list", { name: "When it becomes Not started, set" }),
    ).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Set nothing for Done" }));
    await waitFor(() => expect(rulesNow(loaded)).toHaveLength(1));
  },
});

/** A Checkbox has two: checked and not checked. */
export const OfACheckbox = meta.story({
  ...byItself(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Done");
    await userEvent.click(panel.getByRole("button", { name: "When it becomes…" }));
    await userEvent.click(await item("checked"));
    await waitFor(() =>
      expect(rulesNow(loaded, jobs.done)).toEqual([{ becomes: true, sets: [toToday] }]),
    );
    await expect(
      await panel.findByRole("list", { name: "When it becomes checked, set" }),
    ).toBeVisible();
  },
});

/** A day so many days on, as for what comes round again. */
export const SomeDaysLater = meta.story({
  ...byItself([{ becomes: done, sets: [toToday] }]),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    await userEvent.click(
      await panel.findByRole("button", { name: "Which day Finished is set to: Today" }),
    );
    await userEvent.click(await item("Days from today"));
    await waitFor(() =>
      expect(rulesNow(loaded)).toEqual([
        { becomes: done, sets: [{ property: finished.id, to: { today: true, plus: 7 } }] },
      ]),
    );
  },
});

/** What it sets was deleted: it is skipped, and comes back from there. */
export const WhatItSetsWasDeleted = meta.story({
  ...byItself([{ becomes: done, sets: [toToday] }], [{ ...finished, deleted: true }, jobs.who]),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    await expect(panel.getByText(/was deleted, so this is skipped\./)).toBeVisible();
    await expect(panel.getByRole("button", { name: "Restore Finished" })).toBeVisible();
  },
});

export const OnAPhone = meta.story({
  ...byItself([{ becomes: done, sets: [toToday, { property: jobs.who.id, to: "Kim" }] }]),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Table" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Properties" }));
    await userEvent.click(await body().findByRole("button", { name: "State" }));
    await expect(
      await body().findByRole("list", { name: "When it becomes Done, set" }),
    ).toBeVisible();
  },
});
