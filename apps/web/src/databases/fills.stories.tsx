import type { Fill, FillsNow } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  phone,
  value,
} from "../../.storybook/database-story.ts";
import type { Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import { databasePage, jobs, tenRows } from "./database-samples.ts";
import { fillsQuery } from "./fills-query.ts";

// What Claude fills in by itself: how it is set up in a Property's panel, and what a row
// shows meanwhile. What is filled in is the server's to say.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const { who, hours } = jobs;
const ask = "The first name of whoever has the job";
const [first, second] = tenRows.map(({ page }) => page.id);
const idle: FillsNow = { rows: [], waiting: 0, failed: null };
const fillRows = fn(() => ({ rows: 10 }));
const stopFilling = fn();

const filledIn = (fill: Fill | undefined, now: FillsNow = idle, held = false) => {
  const property = { ...who, ...(fill ? { fill } : {}) };
  const rows = tenRows.map((row, index) => {
    const { [who.id]: name = "Robin", ...others } = row.values;
    // The first three are empty, or all have one.
    return { ...row, values: held || index > 2 ? { ...others, [who.id]: name } : others };
  });
  const base = gardenJobs({ rows, properties: [property, hours] });
  return {
    ...base,
    beforeEach: (context: { loaded: Loaded }) => {
      const queryClient = context.loaded.queryClient as QueryClient;
      queryClient.setQueryData(fillsQuery(databasePage.id).queryKey, now);
      for (const [key, does] of [
        [orpc.database.fillRows.mutationKey(), fillRows],
        [orpc.database.stopFilling.mutationKey(), stopFilling],
      ] as const) {
        does.mockClear();
        queryClient.setMutationDefaults(key, { mutationFn: async () => does() });
      }
      return base.beforeEach(context);
    },
  };
};
const fillNow = (loaded: Loaded) =>
  known(loaded).setup.properties.find(({ id }) => id === who.id)?.fill;

/** A switch, and then what to put there. Leaving the field keeps it, and so does closing the panel. */
export const SetUp = meta.story({
  ...filledIn(undefined),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Who");
    await userEvent.click(panel.getByRole("switch", { name: "Claude fills this in" }));
    await waitFor(() => expect(fillNow(loaded)).toEqual({ ask: "" }));
    const field = () => panel.findByRole("textbox", { name: "What to put here" });
    await expect(await field()).toHaveAttribute("placeholder", "It goes by the name “Who”");
    await userEvent.type(await field(), ask);
    await userEvent.tab();
    await waitFor(() => expect(fillNow(loaded)).toEqual({ ask }));
    await userEvent.type(await field(), ".");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(fillNow(loaded)).toEqual({ ask: `${ask}.` }));
  },
});

/** The rows there are wait for a press, which says how many it is about. */
export const EmptyRows = meta.story({
  ...filledIn({ ask }),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Who");
    await userEvent.click(await panel.findByRole("button", { name: "Fill in 3 empty rows" }));
    await waitFor(() => expect(fillRows).toHaveBeenCalledOnce());
  },
});

/** Once none is empty, the press is for what Claude wrote from something that changed since. */
export const NoneIsEmpty = meta.story({
  ...filledIn({ ask }, idle, true),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Who");
    await expect(
      await panel.findByRole("button", { name: "Bring all rows up to date" }),
    ).toBeVisible();
  },
});

/** While Claude is at a row its empty value says so, and the panel says how many there are. */
export const AtWork = meta.story({
  ...filledIn({ ask }, { rows: [first!, second!], waiting: 3, failed: null }),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findAllByText("Claude is filling this in…")).toHaveLength(2);
    // The person can be quicker.
    await userEvent.click(await value(canvas, `Who of ${tenRows[0]!.page.title}`));
    await expect(await canvas.findByRole("textbox", { name: /^Who of / })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    const panel = await editColumn(canvas, userEvent, "Who");
    await expect(panel.getByRole("status")).toHaveTextContent("Claude is filling in 3 rows.");
    await userEvent.click(panel.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(stopFilling).toHaveBeenCalledOnce());
  },
});

/** Claude couldn't: why, and another try. */
export const CouldNot = meta.story({
  ...filledIn(
    { ask },
    { rows: [], waiting: 0, failed: { rows: 3, why: "Claude Code isn't signed in." } },
  ),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Who");
    await expect(panel.getByRole("alert")).toHaveTextContent(
      "Claude couldn't fill in 3 rows. Claude Code isn't signed in.",
    );
    await userEvent.click(panel.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fillRows).toHaveBeenCalledOnce());
  },
});

export const OnAPhone = meta.story({
  ...filledIn({ ask }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Table" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Properties" }));
    await userEvent.click(await body().findByRole("button", { name: "Who" }));
    await expect(await body().findByRole("textbox", { name: "What to put here" })).toHaveValue(ask);
  },
});

export const InGerman = meta.story({
  ...filledIn({ ask: "Der Vorname" }, { rows: [first!], waiting: 2, failed: null }),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("Claude füllt das gerade aus …")).toBeVisible();
    await userEvent.click(
      within(await canvas.findByRole("group", { name: "Eigenschaften" })).getByRole("button", {
        name: "Who",
      }),
    );
    await userEvent.click(await body().findByRole("menuitem", { name: "Bearbeiten" }));
    await expect(await body().findByText("Claude füllt 2 Zeilen aus.")).toBeVisible();
  },
});
