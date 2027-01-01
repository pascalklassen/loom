import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor } from "storybook/test";
import {
  body,
  gardenJobs,
  rowTitles,
  table,
  value,
  valueOf,
} from "../../.storybook/database-story.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import { jobs, optionIn, picked, tenRows, tenTasks, type SampleRow } from "./database-samples.ts";

// The cells of a table: gone through with the arrow keys, and copied, pasted into, filled
// and emptied together.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
});

const { state, size } = picked;
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
const properties = [jobs.who, jobs.hours, jobs.done, jobs.due, size, state];
const jobsIn = (more: Parameters<typeof gardenJobs>[0] = {}) =>
  gardenJobs({ rows, properties, ...more });

const title = (canvas: Canvas, name: RegExp | string) => canvas.findByRole("link", { name });
const bar = (canvas: Canvas, name = "Selected cells") => canvas.findByRole("group", { name });
const press = (canvas: Canvas, name: string) => canvas.findByRole("button", { name });
const said = async (words: string | RegExp) => {
  const line = await body().findByText(words);
  await waitFor(() => expect(line).toBeVisible());
};

/** What a program puts on the clipboard, or takes from it, at the cell with the focus. */
function clipboard(type: "copy" | "cut" | "paste", has: Record<string, string> = {}) {
  const clipboardData = new DataTransfer();
  for (const [kind, words] of Object.entries(has)) clipboardData.setData(kind, words);
  document.activeElement!.dispatchEvent(
    new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true }),
  );
  return {
    "text/plain": clipboardData.getData("text/plain"),
    "text/html": clipboardData.getData("text/html"),
  };
}
const paste = (words: string) => clipboard("paste", { "text/plain": words });
const heldIn = (loaded: Loaded, property: (typeof properties)[number], count = 4) =>
  rows.slice(0, count).map((row) => valueOf(loaded, row, property) ?? null);

/** The arrow keys go from cell to cell, titles too, and typing goes into the one they are at. */
export const ByTheArrowKeys = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(await value(canvas, "Who of Mend the fence")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}{ArrowRight}");
    await expect(
      await canvas.findByRole("checkbox", { name: "Done of Order seed potatoes" }),
    ).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect(await value(canvas, "Hours of Order seed potatoes")).toHaveFocus();
    await userEvent.keyboard("12{Enter}");
    await waitFor(() => expect(valueOf(loaded, rows[2]!, jobs.hours)).toBe(12));
    await expect(await value(canvas, "Hours of Order seed potatoes")).toHaveFocus();
    await userEvent.keyboard("{Delete}");
    await waitFor(() => expect(valueOf(loaded, rows[2]!, jobs.hours)).toBeUndefined());
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    await expect(await title(canvas, "Order seed potatoes")).toHaveFocus();
  },
});

/** With Shift they pick all up to there, and a bar says how many and what can be done. */
export const Picked = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    (await value(canvas, "Who of Mend the fence")).focus();
    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{ArrowDown}{ArrowDown}{/Shift}");
    const tools = await bar(canvas);
    await expect(tools).toHaveTextContent("9 cells selected");
    await expect(await press(canvas, "Fill down")).toBeVisible();
    // The first one keeps the focus.
    await expect(await value(canvas, "Who of Mend the fence")).toHaveFocus();
    await expect(document.querySelectorAll("[data-picked]")).toHaveLength(9);
  },
});

/** A press that is dragged over other cells picks them, and so does one with Shift. */
export const PickedByMouse = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const from = await value(canvas, "Who of Mend the fence");
    const to = await value(canvas, "Hours of Turn the compost");
    await userEvent.pointer([
      { keys: "[MouseLeft>]", target: from },
      { target: await value(canvas, "Who of Order seed potatoes") },
      { target: to },
      { keys: "[/MouseLeft]", target: to },
    ]);
    await expect(await bar(canvas)).toHaveTextContent("8 cells selected");
    // Nothing was opened by it.
    await expect(canvas.queryByRole("textbox", { name: /^(?:Who|Hours) of/ })).toBeNull();
    await userEvent.keyboard("{Shift>}");
    await userEvent.click(await value(canvas, "Hours of Order seed potatoes"));
    await userEvent.keyboard("{/Shift}");
    await expect(await bar(canvas)).toHaveTextContent("4 cells selected");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.queryByRole("group", { name: "Selected cells" })).toBeNull());
    await expect(from).toHaveFocus();
    // A press alone still opens the value.
    await userEvent.click(from);
    await expect(
      await canvas.findByRole("textbox", { name: "Who of Mend the fence" }),
    ).toHaveFocus();
  },
});

/** Cells out of a spreadsheet: each column reads them its own way, and a line has what didn't fit. */
export const Pasted = meta.story({
  ...jobsIn(),
  play: async ({ canvas, loaded }) => {
    await table(canvas);
    (await value(canvas, "Who of Mend the fence")).focus();
    paste("Sasha\t1,5\tja\t24.12.2026\r\nKim\tsoon\t\t3.1.2027\r\n");
    await said("Changed 6 cells");
    await said("1 cell stayed as it was: “soon” doesn't fit in Hours.");
    await expect(heldIn(loaded, jobs.who).slice(1, 3)).toEqual(["Sasha", "Kim"]);
    await expect(valueOf(loaded, rows[1]!, jobs.hours)).toBe(1.5);
    await expect(valueOf(loaded, rows[2]!, jobs.hours)).toBe(rows[2]!.values[jobs.hours.id]);
    await expect(valueOf(loaded, rows[1]!, jobs.done)).toBe(true);
    await expect(valueOf(loaded, rows[2]!, jobs.due)).toBe("2027-01-03");
    await expect(await bar(canvas)).toHaveTextContent("8 cells selected");
  },
});

/** A value goes from cell to cell as it is, over all that are picked, and as words elsewhere. */
export const CopiedAndPasted = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    (await value(canvas, "Size of Mend the fence")).focus();
    await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
    const copied = clipboard("copy");
    await expect(copied["text/plain"]).toBe("A weekend\tUnder way");
    (await value(canvas, "Size of Order seed potatoes")).focus();
    await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
    clipboard("paste", copied);
    const [weekend, doing] = [optionIn(size, "A weekend").id, optionIn(state, "Under way").id];
    await waitFor(() => expect(heldIn(loaded, size).slice(1)).toEqual([weekend, weekend, weekend]));
    await expect(heldIn(loaded, state).slice(1)).toEqual([doing, doing, doing]);
  },
});

/** What goes on under the last row makes new ones, and a Choice gets the values it lacks. */
export const PastedPastTheEnd = meta.story({
  ...jobsIn({ rows: rows.slice(0, 3), properties: [size, jobs.hours] }),
  play: async ({ canvas, loaded }) => {
    const asked: unknown[] = [];
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.giveCells.mutationKey(), {
      mutationFn: async (input) => {
        asked.push(input);
        return { changes: [18] };
      },
    });
    await table(canvas);
    (await title(canvas, "Order seed potatoes")).focus();
    paste("Order beans\tAn hour\t1\nSow the beans\tSmall\t2\nWater them\tAn hour\t0.5\textra");
    await said("Changed 3 cells");
    await said(/^2 new rows stand under the others\. New value: An hour\. 1 cell had no place/);
    await expect(rowTitles(canvas)[2]).toContain("Order beans");
    await expect(asked).toMatchObject([
      {
        options: [{ propertyId: size.id, name: "An hour" }],
        rows: [{ title: "Order beans", values: { [size.id]: "An hour", [jobs.hours.id]: 1 } }],
        added: [
          { title: "Sow the beans", values: { [size.id]: optionIn(size, "Small").id } },
          { title: "Water them", values: { [size.id]: "An hour" } },
        ],
        under: rows[2]!.page.id,
      },
    ]);
  },
});

/** The first row goes down over the others, by the bar or its key, and Delete empties them. */
export const FilledDown = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    (await value(canvas, "Who of Mend the fence")).focus();
    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowDown}{ArrowDown}{/Shift}");
    await userEvent.click(await press(canvas, "Fill down"));
    const { [jobs.who.id]: who, [jobs.hours.id]: hours } = rows[1]!.values;
    await waitFor(() => expect(heldIn(loaded, jobs.who).slice(1)).toEqual([who, who, who]));
    await expect(heldIn(loaded, jobs.hours).slice(1)).toEqual([hours, hours, hours]);
    // They are picked still.
    await userEvent.keyboard("{Delete}");
    await said("Emptied 6 cells");
    await expect(heldIn(loaded, jobs.who).slice(1)).toEqual([null, null, null]);
  },
});

/** Rows that wait for the pasted ones moved on with them, which the line says, also of one cell. */
export const PastedAndMovedAlong = meta.story({
  ...jobsIn(),
  play: async ({ canvas, loaded }) => {
    const answer = { changes: [18, 19, 20], along: rows.slice(2, 4).map(({ page }) => page.id) };
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.giveCells.mutationKey(), {
      mutationFn: () => Promise.resolve(answer),
    });
    await table(canvas);
    (await value(canvas, "Due of Mend the fence")).focus();
    paste("2026-12-20");
    await said("Changed 1 cell");
    await said("2 rows that wait for others moved along.");
    await expect(body().getByRole("button", { name: "Undo" })).toBeVisible();
  },
});

/** One the server refuses: the cells are as they were. */
export const PastingRefused = meta.story({
  ...jobsIn(),
  play: async ({ canvas, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.giveCells.mutationKey(), {
      mutationFn: () => Promise.reject(new Error("The disk is full.")),
    });
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    paste("Mend the gate\tSasha");
    await said("Couldn't change 2 cells");
    await expect(await title(canvas, "Mend the fence")).toBeVisible();
    await expect(valueOf(loaded, rows[1]!, jobs.who)).toBe(rows[1]!.values[jobs.who.id]);
  },
});

/** Over rows that a rule of the View colours, in German. */
export const InGerman = meta.story({
  ...jobsIn({
    views: [
      {
        name: "Jobs",
        colours: [{ property: jobs.done.id, test: "unticked", colour: "red" }],
      },
    ],
  }),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await canvas.findByRole("group", { name: "Eigenschaften" });
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{ArrowDown}{/Shift}");
    await expect(await bar(canvas, "Ausgewählte Zellen")).toHaveTextContent("6 Zellen ausgewählt");
  },
});
