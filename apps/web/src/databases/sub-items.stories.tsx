import { expect, waitFor, within } from "storybook/test";
import {
  body,
  dragging,
  gardenJobs,
  known,
  movesRefused,
  phone,
  table,
  valueOf,
  pointer,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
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

// Rows that stand under another row of a table or a list, by a Property that links to it.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { due, hours, who } = jobs;
const { state } = picked;
const parent = property(80, "Parent", "pages", { linksTo: databasePage.id, single: true });
const [, fence, seeds, greenhouse, compost, shears, path] = tenRows;

/** The fence needs the shears and the greenhouse, which needs the seeds; the path the compost. */
const under = new Map([
  [shears, fence],
  [greenhouse, fence],
  [seeds, greenhouse],
  [compost, path],
]);
const rows: SampleRow[] = tenRows.map((row, index) => {
  const over = under.get(row);
  return {
    page: row.page,
    values: {
      ...row.values,
      ...tenTasks[index]!.values,
      // The compost is where the path is that needs it.
      ...(row === compost ? { [state.id]: tenTasks[6]!.values[state.id]! } : {}),
      ...(over ? { [parent.id]: [over.page.id] } : {}),
    },
  };
});

const withSubItems = (
  asked: Partial<SampleView> = {},
  more: Omit<NonNullable<Parameters<typeof gardenJobs>[0]>, "views"> = {},
) =>
  gardenJobs({
    rows,
    properties: [state, who, hours, due, parent],
    views: [
      { name: "Jobs", layout: "table", shown: [state.id, who.id], under: parent.id, ...asked },
    ],
    ...more,
  });

const inOrder = [
  "Prune the apple trees",
  "Mend the fence",
  "Clean out the greenhouse, and wash the panes inside and out",
  "Order seed potatoes",
  "Sharpen the shears",
  "Lay the new path",
  "Turn the compost",
  "Fix the water butt",
  "Plan the beds",
  "Sow broad beans",
];
/** The rows as they stand, without what is said of their place. */
const rowTitles = (canvas: Canvas) =>
  canvas
    .getAllByRole("rowheader")
    .map((each: HTMLElement) => within(each).getByRole("link").textContent);
const titleOf = (canvas: Canvas, name: string) => canvas.findByRole("link", { name });
const startOf = async (canvas: Canvas, name: string) =>
  (await titleOf(canvas, name)).getBoundingClientRect().left;
const menuOf = (canvas: Canvas, name: string) =>
  canvas.getByRole("button", { name: `More for ${name}` });

/** Each stands under its row, further in, and is said to be under it. */
export const InATable = meta.story({
  ...withSubItems(),
  play: async ({ canvas }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toEqual(inOrder);
    const [first, second, third] = [
      await startOf(canvas, "Mend the fence"),
      await startOf(canvas, "Sharpen the shears"),
      await startOf(canvas, "Order seed potatoes"),
    ];
    await expect(second).toBeGreaterThan(first);
    await expect(third).toBeGreaterThan(second);
    await expect(
      canvas.getByRole("rowheader", { name: "Sharpen the shears under Mend the fence" }),
    ).toBeVisible();
  },
});

/** A row folds all away that stand under it, and says how many stand right under it. */
export const Folded = meta.story({
  ...withSubItems(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Fold Mend the fence" }));
    await expect(rowTitles(canvas)).not.toContain("Order seed potatoes");
    await expect(canvas.getByRole("link", { name: "Mend the fence 2 sub-items" })).toBeVisible();
    const arrow = canvas.getByRole("button", { name: "Unfold Mend the fence" });
    await expect(arrow).toHaveFocus();
    await expect(arrow).toHaveAttribute("aria-expanded", "false");
  },
});

export const InAList = meta.story({
  ...withSubItems({ layout: "list" }),
  play: async ({ canvas }) => {
    const lines = within(await canvas.findByRole("list", { name: "Jobs" })).getAllByRole("link");
    await expect(lines).toHaveLength(10);
    await expect(lines[2]).toHaveTextContent(/^Clean out the greenhouse/);
    await expect(lines[2]!.getBoundingClientRect().left).toBeGreaterThan(
      lines[1]!.getBoundingClientRect().left,
    );
  },
});

/** Under its row where both stand in the same Group, else by itself. */
export const InGroups = meta.story({
  ...withSubItems({ groups: { property: state.id } }),
  play: async ({ canvas }) => {
    await table(canvas);
    await expect(canvas.getByRole("button", { name: "Fold Lay the new path" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Fold Mend the fence" })).toBeNull();
  },
});

/** One whose row doesn't fit the filter stands by itself. */
export const ItsRowDoesNotFit = meta.story({
  ...withSubItems({ filters: [{ property: hours.id, test: "less-than", value: 5 }] }),
  play: async ({ canvas }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).not.toContain("Mend the fence");
    await expect(
      canvas.getByRole("button", { name: /^Fold Clean out the greenhouse/ }),
    ).toBeVisible();
  },
});

/** Where no Property says it yet, one is made for it with a press. */
export const TurnedOn = meta.story({
  ...withSubItems({ under: null }, { properties: [state, who, hours, due] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Jobs" }));
    (await body().findByRole("menuitem", { name: "Sub-items" })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await body().findByRole("menuitem", { name: "New Property “Parent”" }));
    await waitFor(() => {
      const { properties, views } = known(loaded).setup;
      const made = properties.find(({ name }) => name === "Parent");
      return expect([made?.linksTo, made?.single, views[0]!.under]).toEqual([
        databasePage.id,
        true,
        made?.id,
      ]);
    });
    await userEvent.click(menuOf(canvas, "Mend the fence"));
    await expect(await body().findByRole("menuitem", { name: "New sub-item" })).toBeVisible();
  },
});

/** The Properties that can say it, and the way to a new one. */
export const ItsMenu = meta.story({
  ...withSubItems(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Jobs" }));
    (await body().findByRole("menuitem", { name: "Sub-items" })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(await body().findByRole("menuitem", { name: /^Parent/ })).toBeVisible();
    await expect(body().getByRole("menuitem", { name: "None" })).toBeVisible();
  },
});

/** While it gets its title. */
export const NamingASubItem = meta.story({
  ...withSubItems(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(
      menuOf(canvas, "Clean out the greenhouse, and wash the panes inside and out"),
    );
    await userEvent.click(await body().findByRole("menuitem", { name: "New sub-item" }));
    await expect(await canvas.findByRole("textbox", { name: "Title" })).toHaveFocus();
  },
});

/** From a row's "…": it gets its title right under that, a step further in. */
export const NewSubItem = meta.story({
  ...withSubItems(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Fold Lay the new path" }));
    await userEvent.click(menuOf(canvas, "Lay the new path"));
    await userEvent.click(await body().findByRole("menuitem", { name: "New sub-item" }));
    const field = await canvas.findByRole("textbox", { name: "Title" });
    await expect(field).toHaveFocus();
    await expect(field.getBoundingClientRect().left).toBeGreaterThan(
      await startOf(canvas, "Lay the new path"),
    );
    await userEvent.keyboard("Buy gravel{Enter}");
    await waitFor(() => expect(canvas.getByRole("link", { name: "Buy gravel" })).toBeVisible());
    // The next one is typed under it, as another sub-item of the same row.
    await userEvent.keyboard("Mark the edges{Enter}{Enter}");
    await waitFor(() => expect(canvas.queryByRole("textbox", { name: "Title" })).toBeNull());
    await waitFor(() =>
      expect(rowTitles(canvas).slice(5, 9)).toEqual([
        "Lay the new path",
        "Buy gravel",
        "Mark the edges",
        "Turn the compost",
      ]),
    );
    const made = known(loaded).rows.filter(
      ({ values }) => values[parent.id]?.toString() === path!.page.id,
    );
    await expect(made).toHaveLength(3);
    await expect(await titleOf(canvas, "Mark the edges")).toHaveFocus();
  },
});

/** Alt and an arrow put a row under the one above it, and take it out again. */
export const UnderAndOutAgain = meta.story({
  ...withSubItems(),
  play: async ({ canvas, userEvent, loaded }) => {
    const beds = tenRows[8]!;
    (await titleOf(canvas, "Plan the beds")).focus();
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await expect(valueOf(loaded, beds, parent)).toEqual([tenRows[7]!.page.id]);
    await expect(await titleOf(canvas, "Plan the beds")).toHaveFocus();
    await expect(
      await canvas.findByRole("button", { name: "Fold Fix the water butt" }),
    ).toBeVisible();
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await waitFor(() => expect(valueOf(loaded, beds, parent)).toBeUndefined());
    await expect(await titleOf(canvas, "Plan the beds")).toHaveFocus();
    // Its "…" does the same.
    await userEvent.click(menuOf(canvas, "Sharpen the shears"));
    await expect(
      await body().findByRole("menuitem", { name: /^Take out one level/ }),
    ).toBeVisible();
  },
});

const lineOf = (canvas: Canvas, name: string) =>
  (canvas.getByRole("link", { name }) as HTMLElement).closest<HTMLElement>("[data-row]")!;
/** Where the line starts that says where a drop goes. */
const startOfDrop = (row: Element) =>
  waitFor(() => {
    const line = row.querySelector("[data-slot=landing]");
    if (!line) throw new Error("There is no line.");
    return line.getBoundingClientRect().left;
  });

/** The line starts as far in as the row will stand. */
export const HeldOverSubItems = meta.story({
  ...withSubItems(),
  parameters: {
    ...withSubItems().parameters,
    // What is dragged is pale while it is.
    a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
  },
  play: async ({ canvas }) => {
    await table(canvas);
    const beds = lineOf(canvas, "Plan the beds");
    const butt = lineOf(canvas, "Fix the water butt");
    const itsLast = lineOf(canvas, "Turn the compost");
    const drag = dragging(beds, butt, {});
    await drag.over();
    const byItself = await startOfDrop(butt);
    const { left, top } = itsLast.getBoundingClientRect();
    pointer("pointermove", itsLast, { clientX: left + 4, clientY: top + 4 });
    await expect(await startOfDrop(itsLast)).toBe(byItself + 20);
  },
});

/** A row that is dropped among sub-items is one of them, and one that is dropped beside a row no more. */
export const Dragged = meta.story({
  ...withSubItems(),
  play: async ({ canvas, loaded }) => {
    await table(canvas);
    const line = (name: string) => lineOf(canvas, name);
    const drop = async (name: string, before: string) => {
      const drag = dragging(line(name), line(before), {});
      await drag.over();
      await waitFor(() => expect(line(before)).toHaveAttribute("data-line", "start"));
      drag.drop();
    };
    await drop("Plan the beds", "Turn the compost");
    await waitFor(() => expect(valueOf(loaded, tenRows[8]!, parent)).toEqual([path!.page.id]));
    await expect(rowTitles(canvas).slice(5, 8)).toEqual([
      "Lay the new path",
      "Plan the beds",
      "Turn the compost",
    ]);
    await drop("Sharpen the shears", "Mend the fence");
    await waitFor(() => expect(valueOf(loaded, shears!, parent)).toBeUndefined());
    await expect(rowTitles(canvas).slice(1, 3)).toEqual(["Sharpen the shears", "Mend the fence"]);
  },
});

/** A move the server refuses goes back whole: the row it stands under and its place. */
export const MoveRefused = meta.story({
  ...withSubItems(),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    movesRefused(loaded);
    (await titleOf(canvas, "Sharpen the shears")).focus();
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    const trouble = await body().findByText("Couldn't change Parent of “Sharpen the shears”");
    await waitFor(() => expect(trouble).toBeVisible());
    await waitFor(() => expect(rowTitles(canvas)).toEqual(inOrder));
    await expect(await titleOf(canvas, "Sharpen the shears")).toHaveFocus();
    // Among those it stands beside, too.
    (await titleOf(canvas, "Plan the beds")).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await waitFor(() => expect(body().getByText("Couldn't move the Page")).toBeVisible());
    await waitFor(() => expect(rowTitles(canvas)).toEqual(inOrder));
  },
});

/** One that is dropped among sub-items is put back from there. */
export const DropRefused = meta.story({
  ...withSubItems(),
  play: async ({ canvas, loaded }) => {
    await table(canvas);
    movesRefused(loaded);
    const onto = lineOf(canvas, "Turn the compost");
    const drag = dragging(lineOf(canvas, "Plan the beds"), onto, {});
    await drag.over();
    await waitFor(() => expect(onto).toHaveAttribute("data-line", "start"));
    drag.drop();
    const trouble = await body().findByText("Couldn't change Parent of “Plan the beds”");
    await waitFor(() => expect(trouble).toBeVisible());
    await waitFor(() => expect(rowTitles(canvas)).toEqual(inOrder));
  },
});

/** There a table is a list, and an arrow is large enough for a finger. */
export const OnAPhone = InATable.extend({
  globals: phone,
  play: async ({ canvas }) => {
    const arrow = await canvas.findByRole("button", { name: "Fold Mend the fence" });
    await expect(arrow.getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
  },
});

/** The number goes with the last word of a title that takes two lines. */
export const FoldedOnAPhone = meta.story({
  ...withSubItems(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: /^Fold Clean out the greenhouse/ }),
    );
    await expect(canvas.getByRole("link", { name: /inside and out\s+1 sub-item/ })).toBeVisible();
  },
});

export const InGerman = meta.story({
  ...withSubItems(),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: "Mehr für Sharpen the shears" }),
    );
    await expect(await body().findByRole("menuitem", { name: "Neuer Untereintrag" })).toBeVisible();
  },
});
