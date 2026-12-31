import { expect, waitFor, type UserEventObject } from "storybook/test";
import type { Page, StoredValue, View } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { body, gardenJobs, known, phone } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { blockCodeQuery } from "../blocks/block-query.ts";
import { eager, faulty, habits, jobTiles } from "../blocks/block-samples.ts";
import { samplePage } from "../pages/page-samples.ts";
import { trashQuery } from "../trash/trash-query.ts";
import {
  jobs,
  picked,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View that a Custom block draws. What is in the block's frame nothing here can look into:
// its height says that it drew.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { state } = picked;
const block = samplePage("9a000000-0000-4000-8000-0000000000b2", "Job tiles", 20, { block: true });
const other = samplePage("9a000000-0000-4000-8000-0000000000b3", "Season wheel", 30, {
  block: true,
});
const gone = samplePage("9a000000-0000-4000-8000-0000000000b4", "Bed plan", 40, { block: true });
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => {
  const held: Record<string, StoredValue> = { ...values, ...tenTasks[index]!.values };
  return { page, values: held };
});
const custom: SampleView = {
  name: "Tiles",
  layout: "custom",
  block: block.id,
  shown: [jobs.who.id],
};

function drawnBy(
  code: string | null,
  { view = {}, others = [block] }: { view?: Partial<SampleView>; others?: Page[] } = {},
) {
  const garden = gardenJobs({
    rows,
    properties: [state, jobs.who, jobs.due],
    views: [{ ...custom, ...view }],
    others,
  });
  return {
    ...garden,
    beforeEach: (context: { loaded: Loaded }) => {
      const undo = garden.beforeEach(context);
      const queryClient = context.loaded.queryClient as QueryClient;
      queryClient.setQueryData(blockCodeQuery(block).queryKey, code);
      queryClient.setQueryData(blockCodeQuery(other).queryKey, habits);
      return undo;
    },
  };
}

const viewNow = (loaded: Loaded): View => known(loaded).setup.views[0]!;
/** The block's frame, once it drew so much. */
const frameOver = (canvas: Canvas, height: number) =>
  waitFor(
    () => {
      const frame = canvas
        .queryAllByTitle("Tiles")
        .find(({ tagName }: HTMLElement) => tagName === "IFRAME");
      expect(frame?.clientHeight).toBeGreaterThan(height);
      return frame!;
    },
    { timeout: 5000 },
  );

/** The bar and the ten tiles are the block's own, with the rows Loom gave it. */
export const DrawnByABlock = meta.story({
  ...drawnBy(jobTiles),
  play: async ({ canvas }) => {
    await expect(await frameOver(canvas, 200)).toHaveAttribute("sandbox", "allow-scripts");
    await expect(canvas.getByRole("button", { name: "Filter" })).toBeVisible();
  },
});

export const OnAPhone = meta.story({
  ...drawnBy(jobTiles),
  globals: phone,
  play: async ({ canvas }) => void (await frameOver(canvas, 300)),
});

const pickAnother = async ({
  canvas,
  userEvent,
}: {
  canvas: Canvas;
  userEvent: UserEventObject;
}) => {
  await frameOver(canvas, 200);
  await userEvent.click(canvas.getByRole("button", { name: "More for the View Tiles" }));
  (await body().findByRole("menuitem", { name: "Drawn by" })).focus();
  await userEvent.keyboard("{ArrowRight}");
  return body().findByRole("menuitem", { name: "Season wheel" });
};
/** Its "…" has the Custom blocks of the Project, to have another one draw the View. */
export const PickingAnother = meta.story({
  ...drawnBy(jobTiles, { others: [block, other] }),
  play: async (context) => {
    await expect(await pickAnother(context)).toBeVisible();
    await expect(body().getByRole("menuitem", { name: "Open “Job tiles”" })).toBeVisible();
  },
});

export const AnotherPicked = meta.story({
  ...drawnBy(jobTiles, { others: [block, other] }),
  play: async (context) => {
    await context.userEvent.click(await pickAnother(context));
    await waitFor(() => expect(viewNow(context.loaded).block).toBe(other.id));
    await frameOver(context.canvas, 100);
  },
});

export const WithAFault = meta.story({
  ...drawnBy(faulty),
  play: async ({ canvas }) => {
    const says = await canvas.findByText(/^Something in this block failed/);
    await expect(says).toHaveTextContent(/reading 'map'/);
  },
});

/** Its code sets a value as soon as it has the rows, which only the person's press may do. */
export const ChangesWithoutAPress = meta.story({
  ...drawnBy(jobTiles + eager),
  play: async ({ canvas, loaded }) => {
    const before = known(loaded).rows;
    await frameOver(canvas, 200);
    const says = await body().findByText(/^Nothing changed: a Custom block/);
    // It fades in.
    await waitFor(() => expect(says).toBeVisible());
    await expect(known(loaded).rows).toEqual(before);
  },
});

/** Made a custom View by hand: Claude makes a block for it, or one that is there draws it. */
export const WithoutABlock = meta.story({
  ...drawnBy(jobTiles, { view: { block: null } }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^This View needs a Custom block/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Use Job tiles" })).toBeVisible();
    // A row would have no place in it, so the sidebar's New is the only one.
    await expect(canvas.getAllByRole("button", { name: "New" })).toHaveLength(1);
  },
});

export const WithoutABlockInGerman = meta.story({
  ...drawnBy(jobTiles, { view: { block: null }, others: [block, other] }),
  globals: { language: "de-DE", ...phone },
});

export const UsingOneThatIsThere = meta.story({
  ...drawnBy(jobTiles, { view: { block: null } }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Use Job tiles" }));
    await waitFor(() => expect(viewNow(loaded).block).toBe(block.id));
    await frameOver(canvas, 200);
  },
});

/** The block has nothing to draw, and Loom says why. */
export const NoRowFits = meta.story({
  ...drawnBy(jobTiles, { view: { filters: [{ property: jobs.who.id, test: "empty" }] } }),
  beforeEach: (context) => {
    const garden = gardenJobs({
      rows: rows.slice(0, 2),
      properties: [state, jobs.who],
      views: [{ ...custom, filters: [{ property: jobs.who.id, test: "empty" }] }],
      others: [block],
    });
    const { loaded } = context as unknown as { loaded: Loaded };
    (loaded.queryClient as QueryClient).setQueryData(blockCodeQuery(block).queryKey, jobTiles);
    return garden.beforeEach({ loaded });
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No row fits this filter.")).toBeVisible();
  },
});

/** Its code can't be had from the server. */
export const NotLoaded = meta.story({
  ...drawnBy(jobTiles, { view: { block: gone.id }, others: [gone] }),
  play: async ({ canvas }) => {
    const says = await canvas.findByText(/^Couldn't load Bed plan: /, {}, { timeout: 15_000 });
    await expect(says).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeVisible();
  },
});

const withoutIt = drawnBy(jobTiles, { others: [] });
export const ItsBlockWasDeleted = meta.story({
  ...withoutIt,
  beforeEach: (context) => {
    const undo = withoutIt.beforeEach(context as { loaded: Loaded });
    const queryClient = context.loaded["queryClient"] as QueryClient;
    queryClient.setQueryData(trashQuery.queryKey, [
      { kind: "page", id: block.id, at: Date.now(), by: { kind: "person" }, pages: [block] },
    ]);
    return () => {
      queryClient.setQueryData(trashQuery.queryKey, []);
      undo();
    };
  },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("Job tiles, which drew this View, was deleted."),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Restore Job tiles" })).toBeVisible();
  },
});
