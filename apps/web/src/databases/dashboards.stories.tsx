import type { View } from "@loom/contract";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  dragging,
  gardenJobs,
  known,
  phone,
  newPage,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  idOf,
  jobs,
  picked,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View as a dashboard: other Views of its Database side by side.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { state, size } = picked;
const { due, who, hours } = jobs;
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));

const isDone = (id: unknown) =>
  state.options!.some((option) => option.id === id && option.part === "done");

const viewId = (at: number) => idOf("1e", at + 1);
const [figures, chart, open, board] = [1, 2, 3, 4].map(viewId) as [string, string, string, string];
const tiles = [
  { view: figures, wide: true },
  { view: chart, wide: false },
  { view: open, wide: false },
  { view: board, wide: true },
];
const others: SampleView[] = [
  {
    name: "Numbers",
    layout: "figures",
    totals: [
      { property: "title", total: "count" },
      { property: hours.id, total: "sum" },
    ],
  },
  { name: "By state", layout: "chart", groups: { property: state.id } },
  { name: "Up next", layout: "list", shown: [due.id], sorts: [{ property: due.id, down: false }] },
  { name: "Board", layout: "board", by: state.id, shown: [size.id, due.id] },
];

const asDashboard = (asked: Partial<SampleView> = {}, more: SampleView[] = others) =>
  gardenJobs({
    rows,
    properties: [state, size, who, hours, due],
    views: [{ name: "Overview", layout: "dashboard", tiles, ...asked }, ...more],
  });

const viewsNow = (loaded: Loaded): View[] => known(loaded).setup.views;
const tilesNow = (loaded: Loaded) => viewsNow(loaded)[0]!.tiles;
const onIt = async (canvas: Canvas) =>
  within(await canvas.findByRole("list", { name: "Views on Overview" }));
const heading = async (canvas: Canvas, name: string) =>
  (await onIt(canvas)).findByRole("link", { name });
const tileOf = async (canvas: Canvas, name: string) => (await heading(canvas, name)).closest("li")!;
const openMore = async (
  canvas: Canvas,
  userEvent: { click: (at: Element) => Promise<void> },
  name: string,
) =>
  userEvent.click(
    await (await onIt(canvas)).findByRole("button", { name: `More for the View ${name}` }),
  );

/** Each View is drawn as it is on its own, in half of the width or in all of it. */
export const ADashboard = meta.story({
  ...asDashboard(),
  play: async ({ canvas }) => {
    const [numbers, byState, next] = [
      await tileOf(canvas, "Numbers"),
      await tileOf(canvas, "By state"),
      await tileOf(canvas, "Up next"),
    ];
    await expect(next.offsetTop).toBe(byState.offsetTop);
    await expect(numbers.offsetWidth).toBeGreaterThan(byState.offsetWidth * 2);
    await expect(within(next).getAllByRole("listitem")).toHaveLength(10);
    // It is set up in the View itself.
    await expect(within(byState).queryByRole("button", { name: "Add a total" })).toBeNull();
  },
});

/** Its own filter counts in every one of them, beside theirs. */
export const Filtered = meta.story({
  ...asDashboard({ filters: [{ property: state.id, test: "is", value: "done" }] }),
  play: async ({ canvas }) => {
    const next = await tileOf(canvas, "Up next");
    const done = rows.filter(({ values }) => isDone(values[state.id]));
    await expect(within(next).getAllByRole("listitem")).toHaveLength(done.length);
  },
});

/** One without Views offers the others of its Database, and to make a new one. */
export const Empty = meta.story({
  ...asDashboard({ tiles: [] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await expect(await canvas.findByText(/other Views of this Database/)).toBeVisible();
    const add = () => canvas.findByText("Add a View");
    await userEvent.click(await add());
    await userEvent.click(await body().findByRole("menuitem", { name: "Up next" }));
    await expect(await heading(canvas, "Up next")).toBeVisible();
    await userEvent.click(await add());
    await expect(body().queryByRole("menuitem", { name: "Up next" })).toBeNull();
    await userEvent.click(await body().findByRole("menuitem", { name: "Board" }));
    // A board gets all of the width to begin with.
    await waitFor(() =>
      expect(tilesNow(loaded)).toEqual([
        { view: open, wide: false },
        { view: board, wide: true },
      ]),
    );
  },
});

/** How wide one is, where it stands and that it goes stand in its "…". */
export const SetUpInItsMenus = meta.story({
  ...asDashboard(),
  play: async ({ canvas, userEvent, loaded }) => {
    await openMore(canvas, userEvent, "By state");
    await userEvent.click(await body().findByRole("menuitem", { name: /^Full width/ }));
    await waitFor(() => expect(tilesNow(loaded)[1]).toEqual({ view: chart, wide: true }));
    await openMore(canvas, userEvent, "By state");
    await userEvent.click(await body().findByRole("menuitem", { name: /^Move left/ }));
    await waitFor(() => expect(tilesNow(loaded)[0]!.view).toBe(chart));
    await openMore(canvas, userEvent, "Numbers");
    await userEvent.click(
      await body().findByRole("menuitem", { name: "Remove from the dashboard" }),
    );
    await waitFor(() => expect(tilesNow(loaded)).toHaveLength(3));
    // The View itself is still there.
    await expect(viewsNow(loaded)).toHaveLength(5);
  },
});

/** Alt and an arrow moves the one with the focus, which keeps it. */
export const MovedByKeys = meta.story({
  ...asDashboard(),
  play: async ({ canvas, userEvent, loaded }) => {
    (await heading(canvas, "Numbers")).focus();
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() =>
      expect(tilesNow(loaded).map(({ view }) => view)).toEqual([chart, figures, open, board]),
    );
    await waitFor(async () => expect(await heading(canvas, "Numbers")).toHaveFocus());
  },
});

export const Dragged = meta.story({
  ...asDashboard(),
  play: async ({ canvas, loaded }) => {
    const chartTile = await tileOf(canvas, "By state");
    const from = (await heading(canvas, "Up next")).parentElement!;
    const drag = dragging(from, chartTile, { x: 4, y: 20 });
    await drag.over();
    await waitFor(() => expect(chartTile.querySelector("[data-slot=landing]")).toBeInTheDocument());
    drag.drop();
    await waitFor(() =>
      expect(tilesNow(loaded).map(({ view }) => view)).toEqual([figures, open, chart, board]),
    );
  },
});

/** What is changed in a tile is changed in that View. */
export const ChangedInATile = meta.story({
  ...asDashboard(),
  play: async ({ canvas, userEvent, loaded }) => {
    const tile = within(await tileOf(canvas, "Board"));
    const [fold] = await tile.findAllByRole("button", { name: /^Fold/ });
    await userEvent.click(fold!);
    await waitFor(() => expect(viewsNow(loaded)[4]!.folded).toHaveLength(1));
  },
});

/** A new row is made in the tile where it was started. */
export const NewRow = meta.story({
  ...asDashboard(),
  play: async ({ canvas, userEvent }) => {
    const tile = within(await tileOf(canvas, "Up next"));
    await userEvent.click(tile.getByRole("button", { name: "New in Up next" }));
    await newPage(canvas);
    await expect(tile.getByRole("link", { name: /^Untitled/ })).toBeVisible();
  },
});

/** A View that was deleted, or became a dashboard too, is skipped. */
export const WithOnesThatAreGone = meta.story({
  ...asDashboard({}, [
    ...others.slice(0, 2),
    { name: "Another", layout: "dashboard", tiles: [{ view: viewId(0), wide: true }] },
  ]),
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "By state")).toBeVisible();
    await expect((await onIt(canvas)).queryByRole("link", { name: "Another" })).toBeNull();
  },
});

/** One under the other. */
export const OnAPhone = meta.story({
  ...asDashboard(),
  globals: phone,
  play: async ({ canvas }) => {
    const [byState, next] = [await tileOf(canvas, "By state"), await tileOf(canvas, "Up next")];
    await expect(next.offsetTop).toBeGreaterThan(byState.offsetTop);
  },
});

export const InGerman = meta.story({ ...asDashboard(), globals: { language: "de-DE" } });
export const EmptyInGerman = meta.story({
  ...asDashboard({ tiles: [] }),
  globals: { language: "de-DE" },
});
