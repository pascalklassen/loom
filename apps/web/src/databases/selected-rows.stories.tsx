import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  gardenJobs,
  phone,
  rowTitles,
  table,
  valueOf,
} from "../../.storybook/database-story.ts";
import type { Canvas } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import { jobs, optionIn, picked, tenRows, tenTasks, type SampleRow } from "./database-samples.ts";

// Several rows, picked to change, move or delete all of them at once.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
});

const { state, needs } = picked;
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
const properties = [state, jobs.who, jobs.due, needs, jobs.done];
const jobsIn = (layout: "table" | "list" = "table") =>
  gardenJobs({ rows, properties, views: [{ name: "Jobs", layout }] });

const title = (canvas: Canvas, name: RegExp | string) => canvas.findByRole("link", { name });
const tick = (canvas: Canvas, name: string) =>
  canvas.findByRole("checkbox", { name: `Select ${name}` });
const bar = async (canvas: Canvas, name = "Selected rows") =>
  within(await canvas.findByRole("group", { name }));
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
/** A line comes in from the edge. */
const said = async (words: string) => {
  const line = await body().findByText(words);
  await waitFor(() => expect(line).toBeVisible());
};
const listed = () => document.querySelectorAll("[data-view-frame] [data-row]");
const setting = async (
  canvas: Canvas,
  userEvent: { click: (at: Element) => Promise<void> },
  name: string,
) => {
  await userEvent.click((await bar(canvas)).getByRole("button", { name: "Change" }));
  await userEvent.click(await item(name));
};

/** Space on a title starts it, a press picks one more, and one with Shift all up to there. */
export const Selected = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard(" ");
    await expect(await tick(canvas, "Mend the fence")).toBeChecked();
    await userEvent.click(await title(canvas, "Turn the compost"));
    await expect(await tick(canvas, "Turn the compost")).toBeChecked();
    await expect(canvas.queryByRole("complementary", { name: "Row" })).toBeNull();
    await userEvent.keyboard("{Shift>}");
    await userEvent.click(await title(canvas, "Lay the new path"));
    await userEvent.keyboard("{/Shift}");
    await expect(await tick(canvas, "Sharpen the shears")).toBeChecked();
    const tools = await bar(canvas);
    await expect(tools.getByRole("status")).toHaveTextContent("4 rows selected");
    await userEvent.click(tools.getByRole("button", { name: "All 10" }));
    await expect(tools.getByRole("status")).toHaveTextContent("10 rows selected");
    await expect(tools.queryByRole("button", { name: "All 10" })).toBeNull();
    // The button is gone, and the keys go on from the bar.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.queryByRole("group", { name: "Selected rows" })).toBeNull());
    await expect(canvas.queryByRole("checkbox", { name: "Select Mend the fence" })).toBeNull();
    await expect(await title(canvas, "Lay the new path")).toHaveFocus();
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard(" ");
    await userEvent.click(await tick(canvas, "Order seed potatoes"));
    await expect((await bar(canvas)).getByRole("status")).toHaveTextContent("2 rows selected");
  },
});

/** The tick comes beside the row under the pointer, and one beside the names picks all of them. */
export const ByTheTick = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(canvas.queryByRole("checkbox", { name: "Select Mend the fence" })).toBeNull();
    const row = (await title(canvas, "Mend the fence")).closest("tr")!;
    const left = row.getBoundingClientRect().left;
    await userEvent.hover(row);
    const its = await tick(canvas, "Mend the fence");
    // Level with its row, and in the room at its left.
    const [box, line] = [its.getBoundingClientRect(), row.getBoundingClientRect()];
    await expect(Math.abs(box.top + box.bottom - line.top - line.bottom)).toBeLessThan(3);
    await expect(box.right).toBeLessThanOrEqual(line.left);
    await userEvent.click(its);
    await expect(its).toBeChecked();
    await expect((await bar(canvas)).getByRole("status")).toHaveTextContent("1 row selected");
    await expect(row.getBoundingClientRect().left).toBe(left);
    const all = canvas.getByRole("checkbox", { name: "All 10" });
    await expect(all).toBePartiallyChecked();
    await userEvent.click(all);
    await expect((await bar(canvas)).getByRole("status")).toHaveTextContent("10 rows selected");
    await expect(all).toBeChecked();
    await userEvent.click(all);
    await waitFor(() => expect(canvas.queryByRole("group", { name: "Selected rows" })).toBeNull());
    await userEvent.hover(row);
    await userEvent.click(await tick(canvas, "Mend the fence"));
    await userEvent.hover((await title(canvas, "Turn the compost")).closest("tr")!);
    await userEvent.click(await tick(canvas, "Turn the compost"));
    await expect((await bar(canvas)).getByRole("status")).toHaveTextContent("2 rows selected");
  },
});

/** One value for all of them, picked as in a row. */
export const ChangedTogether = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard(" ");
    await userEvent.click(await title(canvas, "Order seed potatoes"));
    await setting(canvas, userEvent, "Who");
    // It is typed right away.
    await waitFor(() =>
      expect(body().getByRole("textbox", { name: "Who of 2 rows" })).toHaveFocus(),
    );
    await userEvent.keyboard("Sasha{Enter}");
    const go = body().getByRole("button", { name: "Change 2 rows" });
    await waitFor(() => expect(go).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    await said("Changed Who of 2 rows");
    for (const at of [1, 2]) await expect(valueOf(loaded, rows[at]!, jobs.who)).toBe("Sasha");
    await expect(valueOf(loaded, rows[3]!, jobs.who)).not.toBe("Sasha");
    // They stay picked, for the next change.
    await setting(canvas, userEvent, "State");
    await userEvent.click(await body().findByRole("button", { name: /^State of 2 rows/ }));
    await userEvent.click(await body().findByRole("option", { name: "Given up" }));
    await waitFor(() =>
      expect(body().getByRole("button", { name: "Change 2 rows" })).toHaveFocus(),
    );
    await userEvent.keyboard("{Enter}");
    const gone = optionIn(state, "Given up").id;
    await waitFor(() => expect(valueOf(loaded, rows[1]!, state)).toBe(gone));
    await said("Changed State of 2 rows");
    await setting(canvas, userEvent, "Due");
    // Nothing is picked yet, and emptying them is asked for by itself.
    await expect(
      await body().findByRole("button", { name: "Due of 2 rows: They differ" }),
    ).toBeVisible();
    await expect(body().getByRole("button", { name: "Change 2 rows" })).toBeDisabled();
    await expect(body().getByRole("button", { name: "Empty it in 2 rows" })).toBeEnabled();
  },
});

/** They go into the Trash in one act, and a line has the one Undo. */
export const DeletedTogether = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard(" ");
    await userEvent.click(await title(canvas, "Order seed potatoes"));
    await userEvent.click((await bar(canvas)).getByRole("button", { name: "Delete" }));
    await said("Deleted 2 rows");
    await expect(await title(canvas, /^Clean out the greenhouse/)).toHaveFocus();
    await expect(rowTitles(canvas)).toHaveLength(8);
    await expect(canvas.queryByRole("group", { name: "Selected rows" })).toBeNull();
  },
});

/** What the server refuses is there again, and says so. */
export const DeletingRefused = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.page.removeSeveral.mutationKey(), {
      mutationFn: () => Promise.reject(new Error("The disk is full.")),
    });
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard(" ");
    await userEvent.click(await title(canvas, "Order seed potatoes"));
    await userEvent.click((await bar(canvas)).getByRole("button", { name: "Delete" }));
    await said("Couldn't delete 2 rows");
    await expect(rowTitles(canvas)).toHaveLength(10);
    await expect((await bar(canvas)).getByRole("status")).toHaveTextContent("2 rows selected");
  },
});

/** "Move to…" takes all of them to one place. */
export const MovedTogether = meta.story({
  ...jobsIn("list"),
  play: async ({ canvas, userEvent, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.page.moveSeveral.mutationKey(), {
      mutationFn: () => Promise.resolve({ left: ["State", "Who"], changes: [17] }),
    });
    await userEvent.click(await canvas.findByRole("button", { name: "More for Mend the fence" }));
    await userEvent.click(await item(/^Select/));
    await userEvent.click(await title(canvas, /^Order seed potatoes/));
    await userEvent.click((await bar(canvas)).getByRole("button", { name: "Move to…" }));
    const dialog = within(await body().findByRole("dialog", { name: "Move 2 rows to…" }));
    await userEvent.keyboard("reading");
    await userEvent.click(await dialog.findByRole("option", { name: /^Reading list/ }));
    await said("Moved 2 rows");
    await expect(body().getByText(/there is no State and Who/)).toBeVisible();
    // In the sidebar they are under it now.
    await waitFor(() => expect(listed()).toHaveLength(8));
    await expect(canvas.queryByRole("group", { name: "Selected rows" })).toBeNull();
  },
});

/** The same in a list. */
export const InAList = meta.story({
  ...jobsIn("list"),
  play: async ({ canvas, userEvent }) => {
    (await title(canvas, /^Mend the fence/)).focus();
    await userEvent.keyboard(" ");
    await userEvent.click(await title(canvas, /^Turn the compost/));
    await expect((await bar(canvas)).getByRole("status")).toHaveTextContent("2 rows selected");
  },
});

/** A row that waits for the changed ones moved on with them, which the line says too. */
export const ChangedAndMovedAlong = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.setValues.mutationKey(), {
      mutationFn: () => Promise.resolve({ changes: [18, 19, 20], along: [rows[3]!.page.id] }),
    });
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard(" ");
    await userEvent.click(await title(canvas, "Order seed potatoes"));
    await setting(canvas, userEvent, "Done");
    await userEvent.click(await body().findByRole("button", { name: "Change 2 rows" }));
    await said("Changed Done of 2 rows");
    await said("1 row that waits for others moved along.");
  },
});

/** One the server refuses: the rows are as they were, and still picked. */
export const ChangeRefused = meta.story({
  ...jobsIn(),
  play: async ({ canvas, userEvent, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.setValues.mutationKey(), {
      mutationFn: () => Promise.reject(new Error("The disk is full.")),
    });
    await table(canvas);
    (await title(canvas, "Mend the fence")).focus();
    await userEvent.keyboard(" ");
    await userEvent.click(await title(canvas, "Order seed potatoes"));
    await setting(canvas, userEvent, "Done");
    await userEvent.click(await body().findByRole("button", { name: "Change 2 rows" }));
    await said("Couldn't change Done");
    await expect((await bar(canvas)).getByRole("status")).toHaveTextContent("2 rows selected");
  },
});

/** On a phone, started by the row's "…". */
export const OnAPhone = meta.story({
  ...jobsIn(),
  globals: { language: "de-DE", ...phone },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Mehr für Mend the fence" }));
    await userEvent.click(await item("Auswählen"));
    await userEvent.click(await title(canvas, /^Order seed potatoes/));
    const tools = await bar(canvas, "Ausgewählte Zeilen");
    await expect(tools.getByRole("status")).toHaveTextContent("2 Zeilen ausgewählt");
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});
