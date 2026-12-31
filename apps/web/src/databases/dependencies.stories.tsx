import type { StoredValue } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, waitFor, within, type userEvent as user } from "storybook/test";
import { body, gardenJobs, known, phone, valueOf } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import { change, withRows } from "./database-query.ts";
import {
  databasePage,
  jobs,
  picked,
  property,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// Rows of a timeline that wait for others: an arrow from the end of each to those that wait.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { state } = picked;
const { who } = jobs;
const on = property(41, "On", "date");
const by = property(43, "Waits for", "pages", { linksTo: databasePage.id });
const [prune, fence, seeds, greenhouse, compost, shears, path, butt, beds] = tenRows as [
  ...SampleRow[],
] & { length: 10 };

/** From when to when each is, and what it waits for. */
const plan = new Map<SampleRow, [days: string, ...waitsFor: SampleRow[]]>([
  [prune!, ["2026-12-02/2026-12-05"]],
  [fence!, ["2026-12-06/2026-12-13", prune!]],
  [seeds!, ["2026-12-08/2026-12-09", prune!]],
  // Begins while the fence is still at it.
  [greenhouse!, ["2026-12-11/2026-12-18", fence!]],
  [compost!, ["2026-12-19/2026-12-21", greenhouse!, seeds!]],
  [shears!, ["2026-12-16", path!]],
  [path!, ["2026-12-13/2026-12-14"]],
  // All of it is before what it waits for.
  [butt!, ["2026-12-24/2026-12-26"]],
  [beds!, ["2026-12-20/2026-12-21", butt!]],
]);
const rows: SampleRow[] = tenRows.map((row, index) => {
  const [days, ...waitsFor] = plan.get(row) ?? [undefined];
  const { [state.id]: status, ...others } = tenTasks[index]!.values;
  const isOpen = index === 0 || status === undefined ? {} : { [state.id]: status };
  const values: Record<string, StoredValue> = { ...row.values, ...others, ...isOpen };
  if (days) values[on.id] = days;
  if (waitsFor.length > 0) values[by.id] = waitsFor.map(({ page }) => page.id);
  return { page: row.page, values };
});
const waits = { by: by.id, moves: { from: on.id, until: null } };

const onTimeline = (
  asked: Partial<SampleView> = {},
  more: Partial<NonNullable<Parameters<typeof gardenJobs>[0]>> = {},
) =>
  gardenJobs({
    rows,
    properties: [state, who, on, by],
    views: [
      {
        name: "Jobs",
        layout: "timeline",
        on: on.id,
        timeline: { until: null, step: "month" },
        shown: [],
        ...asked,
      },
    ],
    waits,
    ...more,
  });

const line = (canvas: Canvas, name: RegExp) => canvas.findByRole("link", { name });
const openMenu = async (canvas: Canvas, userEvent: { click: (at: Element) => Promise<void> }) =>
  await userEvent.click(await canvas.findByRole("button", { name: "More for the View Jobs" }));

/** Each line says what it waits for, and those that begin too early have a red arrow. */
export const Arrows = meta.story({
  ...onTimeline(),
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await line(canvas, /Mend the fence.*, waits for Prune the apple trees$/),
    ).toBeVisible();
    await expect(
      await line(
        canvas,
        /Clean out the greenhouse.*waits for Mend the fence, but begins before that is over$/,
      ),
    ).toBeVisible();
    await expect(
      await line(canvas, /Turn the compost.*waits for Clean out .* and Order seed potatoes$/),
    ).toBeVisible();
    await expect(canvasElement.querySelectorAll("[data-arrow]")).toHaveLength(7);
    await expect(canvasElement.querySelectorAll("[data-arrow=early]")).toHaveLength(2);
  },
});

export const InAQuarter = meta.story(onTimeline({ timeline: { until: null, step: "quarter" } }));

export const OnAPhone = meta.story({ ...onTimeline(), globals: phone });

/** Those that wait for a dragged one move along, which a line says, with Undo for all of it. */
export const MovedAlong = meta.story({
  ...onTimeline(),
  play: async ({ canvas, loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    const along: [SampleRow, string][] = [
      [fence!, "2026-12-07/2026-12-14"],
      [greenhouse!, "2026-12-15/2026-12-22"],
      [compost!, "2026-12-23/2026-12-25"],
    ];
    queryClient.setMutationDefaults(orpc.database.setValues.mutationKey(), {
      mutationFn: () => {
        const moved = along.map(([{ page }, days]) => ({
          page: page.id,
          values: { [on.id]: days },
        }));
        change(queryClient, databasePage.id, withRows(moved));
        return Promise.resolve({ changes: [5, 6, 7], along: moved.map(({ page }) => page) });
      },
    });
    const link = await line(canvas, /^Prune the apple trees/);
    link.focus();
    await fireEvent.keyDown(link, { key: "ArrowRight", altKey: true });
    await waitFor(() => expect(valueOf(loaded, prune!, on)).toBe("2026-12-03/2026-12-06"));
    const said = await body().findByText("3 rows that wait for it moved along.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(body().getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(valueOf(loaded, greenhouse!, on)).toBe("2026-12-15/2026-12-22");
  },
});

/** Drags a dot onto a bar with the pointer. */
const drop = async (dot: Element, over: Element, { letGo = true } = {}) => {
  const from = dot.getBoundingClientRect();
  const to = over.getBoundingClientRect();
  const at = { pointerId: 1, button: 0 };
  await fireEvent.pointerDown(dot, { ...at, clientX: from.left + 4, clientY: from.top + 4 });
  const there = { ...at, clientX: to.left + to.width / 2, clientY: to.top + to.height / 2 };
  await fireEvent.pointerMove(dot, there);
  if (letGo) await fireEvent.pointerUp(dot, there);
};

/** The dot after a bar is dragged onto the row that is to wait for it. */
export const LinkedByDragging = meta.story({
  ...onTimeline(),
  play: async ({ canvas, loaded }) => {
    const dotOf = async (name: RegExp) =>
      (await line(canvas, name)).closest("li")!.querySelector("[data-link-dot]")!;
    const barOf = async (name: RegExp) => (await line(canvas, name)).querySelector("[data-bar]")!;
    const dot = await dotOf(/^Order seed potatoes/);
    await drop(dot, await barOf(/^Fix the water butt/));
    await waitFor(() => expect(valueOf(loaded, butt!, by)).toEqual([seeds!.page.id]));
    // What it waits for itself can't wait for it, not through others either.
    await drop(await dotOf(/^Turn the compost/), await barOf(/^Prune the apple trees/));
    await expect(valueOf(loaded, prune!, by)).toBeUndefined();
    // While it is on its way.
    await drop(await dotOf(/^Order seed potatoes/), await barOf(/^Lay the new path/), {
      letGo: false,
    });
    await expect(await barOf(/^Lay the new path/)).toHaveClass("ring-2");
  },
});

/** Esc lets go of it, and nothing is linked where the pointer is then. */
export const LetGoWithEsc = meta.story({
  ...onTimeline(),
  play: async ({ canvas, canvasElement, userEvent, loaded }) => {
    const seedsLine = (await line(canvas, /^Order seed potatoes/)).closest("li")!;
    const over = (await line(canvas, /^Lay the new path/)).querySelector("[data-bar]")!;
    const dot = seedsLine.querySelector("[data-link-dot]")!;
    await drop(dot, over, { letGo: false });
    await expect(canvasElement.querySelector("line")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvasElement.querySelector("line")).toBeNull());
    await fireEvent.pointerUp(dot, { pointerId: 1, button: 0 });
    await expect(valueOf(loaded, path!, by)).toBeUndefined();
  },
});

/** The "…" of a row says as well what it waits for, for the keys and for a thumb. */
const pickedInItsMenu = async (
  canvas: Canvas,
  userEvent: Pick<typeof user, "click" | "type">,
  loaded: Loaded,
) => {
  await userEvent.click(await canvas.findByRole("button", { name: "More for Lay the new path" }));
  await userEvent.click(await body().findByRole("menuitem", { name: "Waits for…" }));
  await userEvent.type(await body().findByRole("combobox"), "seed{Enter}");
  await waitFor(() => expect(valueOf(loaded, path!, by)).toEqual([seeds!.page.id]));
  await expect(await body().findByRole("list", { name: "Linked now" })).toBeVisible();
};
export const PickedInItsMenu = meta.story({
  ...onTimeline(),
  play: ({ canvas, userEvent, loaded }) => pickedInItsMenu(canvas, userEvent, loaded),
});
export const PickedOnAPhone = meta.story({
  ...onTimeline(),
  globals: phone,
  play: ({ canvas, userEvent, loaded }) => pickedInItsMenu(canvas, userEvent, loaded),
});

/** What is done is late for nothing, whenever that was. */
export const DoneEarly = meta.story({
  ...onTimeline(
    {},
    {
      rows: rows.map((row) =>
        row.page === compost!.page
          ? { ...row, values: { ...row.values, [on.id]: "2026-12-11/2026-12-12" } }
          : row,
      ),
    },
  ),
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await line(canvas, /Turn the compost.*waits for Clean out .* and Order seed potatoes$/),
    ).toBeVisible();
    await expect(canvasElement.querySelectorAll("[data-arrow]")).toHaveLength(7);
    await expect(canvasElement.querySelectorAll("[data-arrow=early]")).toHaveLength(2);
  },
});

export const InGerman = meta.story({
  ...onTimeline(),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(
      await line(canvas, /^Clean out .*beginnt aber, bevor das vorbei ist$/),
    ).toBeVisible();
  },
});

/** Where no Property says it yet, one is made for it with a press, and rows move along. */
export const TurnedOn = meta.story({
  ...onTimeline({}, { properties: [state, who, on], waits: undefined }),
  play: async ({ canvas, userEvent, loaded }) => {
    await openMenu(canvas, userEvent);
    (await body().findByRole("menuitem", { name: "Dependencies" })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(
      await body().findByRole("menuitem", { name: "New Property “Waits for”" }),
    );
    await waitFor(() => {
      const { properties, waits: now } = known(loaded).setup;
      const made = properties.find(({ name }) => name === "Waits for");
      return expect([made?.linksTo, now]).toEqual([
        databasePage.id,
        { by: made?.id, moves: { from: on.id, until: null } },
      ]);
    });
  },
});

/** The rows that wait can stay where they are. */
export const ItsMenu = meta.story({
  ...onTimeline(),
  play: async ({ canvas, userEvent, loaded }) => {
    await openMenu(canvas, userEvent);
    await userEvent.click(
      await body().findByRole("menuitem", { name: /^Move the rows that wait/ }),
    );
    await waitFor(() => expect(known(loaded).setup.waits).toEqual({ by: by.id, moves: null }));
    await openMenu(canvas, userEvent);
    (await body().findByRole("menuitem", { name: "Dependencies" })).focus();
    await userEvent.keyboard("{ArrowRight}");
    const choices = within(await body().findByRole("menu", { name: "Dependencies" }));
    await expect(choices.getByRole("menuitem", { name: /^Waits for/ })).toBeVisible();
    await expect(choices.getByRole("menuitem", { name: "None" })).toBeVisible();
  },
});
