import { titleColumn, type View } from "@loom/contract";
import { expect, waitFor, within } from "storybook/test";
import { body, gardenJobs, known, phone, newPage } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  jobs,
  nine,
  picked,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View as a list: each row a line, its title and at the end what else the View shows.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { state, size } = picked;
const { due, who, hours } = jobs;
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page: index === 1 ? { ...page, icon: "🪵" } : page,
  values: { ...values, ...tenTasks[index]!.values },
}));

const asList = (
  asked: Partial<SampleView> = {},
  more: Omit<NonNullable<Parameters<typeof gardenJobs>[0]>, "views"> = {},
) =>
  gardenJobs({
    rows,
    properties: [state, size, who, hours, due],
    views: [{ name: "Jobs", layout: "list", shown: [state.id, who.id, due.id], ...asked }],
    ...more,
  });

const viewNow = (loaded: Loaded): View => known(loaded).setup.views[0]!;
const list = (canvas: Canvas, name = "Jobs") => canvas.findByRole("list", { name });
const line = async (canvas: Canvas, name: RegExp) =>
  within(await list(canvas)).getByRole("link", { name });

/** Each row is one line, and leads to its page. */
export const AList = meta.story({
  ...asList(),
  play: async ({ canvas }) => {
    const fence = await line(canvas, /Mend the fence/);
    await expect(fence).toHaveTextContent(/Under way, Kim, Today$/);
    await expect(fence.getBoundingClientRect().height).toBeLessThan(44);
    await expect(within(await list(canvas)).getAllByRole("listitem")).toHaveLength(10);
    // No value is changed where it stands, so it has no names of columns.
    await expect(canvas.queryByRole("table")).toBeNull();
  },
});

/** Of more values than have room the last ones aren't seen, and none is cut in the middle. */
export const MoreValuesThanRoom = meta.story({
  ...asList({ shown: nine.map(({ id }) => id) }, { properties: nine }),
  play: async ({ canvas }) => {
    const link = await line(canvas, /Mend the fence/);
    await expect(link.scrollWidth).toBeLessThanOrEqual(link.clientWidth);
    await expect(link.getBoundingClientRect().height).toBeLessThan(44);
  },
});

/** Its Groups fold and have totals of their own, as a table's do. */
export const InGroups = meta.story({
  ...asList({
    groups: { property: state.id },
    totals: [
      { property: titleColumn, total: "count" },
      { property: hours.id, total: "sum" },
    ],
  }),
  play: async ({ canvas, userEvent, loaded }) => {
    const waiting = await canvas.findByRole("region", { name: "Waiting for parts" });
    await expect(waiting).toHaveTextContent("Hours 0,5");
    await userEvent.click(within(waiting).getByRole("button", { name: /^Waiting for parts/ }));
    await waitFor(() => expect(within(waiting).queryByRole("list")).toBeNull());
    await expect(viewNow(loaded).folded).toHaveLength(1);
    await expect(await list(canvas, "Totals")).toHaveTextContent("Hours: 30,5");
  },
});

/** A new row opens beside the list, and stands on top of it. */
export const NewRow = meta.story({
  ...asList(),
  play: async ({ canvas, userEvent }) => {
    await list(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await userEvent.keyboard("Rake the leaves");
    await waitFor(async () =>
      expect(within(await list(canvas)).getAllByRole("link")[0]).toHaveTextContent(
        /^Rake the leaves/,
      ),
    );
  },
});

/** Under it a row for each line that is typed. */
export const RowsTyped = meta.story({
  ...asList(),
  play: async ({ canvas, userEvent }) => {
    await list(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "Add a row" }));
    await userEvent.keyboard("Rake the leaves{Enter}Net the pond");
    await waitFor(async () =>
      expect(
        within(await list(canvas))
          .getAllByRole("link")
          .at(-1),
      ).toHaveTextContent(/^Rake the leaves/),
    );
    await expect(canvas.getByRole("textbox", { name: "Title" })).toHaveValue("Net the pond");
  },
});

/** A table becomes one in its "…", and keeps what it shows. */
export const FromATable = meta.story({
  ...asList({ layout: "table" }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Jobs" }));
    (await body().findByRole("menuitem", { name: /^Layout/ })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await body().findByRole("menuitem", { name: "List" }));
    await expect(await line(canvas, /Mend the fence/)).toBeVisible();
    await expect(viewNow(loaded)).toMatchObject({
      layout: "list",
      shown: [state.id, who.id, due.id],
    });
  },
});

export const NothingFits = meta.story({
  ...asList({ filters: [{ property: hours.id, test: "more-than", value: 999 }] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No row fits this filter.")).toBeVisible();
  },
});

/** Where there is less room the values stand under the title, three at most. */
export const OnAPhone = AList.extend({
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await line(canvas, /Mend the fence/)).toHaveTextContent(/Under way, Kim, Today$/);
  },
});

export const InGerman = meta.story({
  ...asList({ groups: { property: state.id } }),
  globals: { language: "de-DE" },
});
