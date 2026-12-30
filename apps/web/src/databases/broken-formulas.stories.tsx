import type { Property } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within, type UserEventObject } from "storybook/test";
import { intoTheTrash, seedTypeBefore } from "../../.storybook/database-answers.ts";
import {
  body,
  gardenJobs,
  known,
  names,
  phone,
  rowTitles,
  table,
  value,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { databaseQuery } from "./database-query.ts";
import {
  buying,
  databasePage,
  fiveToBuy,
  jobs,
  lateness,
  optionIn,
  picked,
  seedToday,
  tenRows,
  type SampleRow,
} from "./database-samples.ts";

// A Formula that worked and doesn't any more: the sign at its name, why, and the way
// back. And those that read the day it is, which moves on in an open View.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { price, amount, total, dear } = buying;
const { state } = picked;
const button = (name: string | RegExp) => body().getByRole("button", { name });
const says = (words: string | RegExp) =>
  waitFor(() =>
    expect(body().getByRole("textbox", { name: "Formula" })).toHaveAccessibleDescription(words),
  );
const pressName = async (
  canvas: Canvas,
  userEvent: Pick<UserEventObject, "click">,
  name: string | RegExp,
) => userEvent.click(within(await names(canvas)).getByRole("button", { name }));
const menu = async () => within(await body().findByRole("menu"));
const withoutSign = async (canvas: Canvas, name: string) =>
  waitFor(async () =>
    expect(within(await names(canvas)).getByRole("button", { name })).toBeVisible(),
  );

/** What the server knows of why the Formulas here stopped working. */
const seedBefore = (
  { queryClient }: Loaded,
  properties: readonly Property[],
  before: Property | null,
) => {
  const all = [{ id: databasePage.id, name: "", properties: [...properties] }];
  seedTypeBefore(queryClient as QueryClient, databasePage.id, all, before);
};

/** What there is to buy, with Price in the Trash. */
function withoutPrice(more: Parameters<typeof gardenJobs>[0] = {}) {
  const story = gardenJobs({
    rows: fiveToBuy,
    properties: [{ ...price, deleted: true }, amount, total, dear],
    ...more,
  });
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      const undo = story.beforeEach(context);
      intoTheTrash(context.loaded.queryClient as QueryClient, databasePage.id, price);
      return undo;
    },
  };
}

const asChoice = (property: Property): Property => ({
  ...property,
  type: "choice",
  look: undefined,
  options: [],
});

/** The same with Price as a Text, and one of its values as `said`. */
function withPriceAsText({
  said,
  ...more
}: { said?: string } & Parameters<typeof gardenJobs>[0] = {}) {
  const text: Property = { ...price, type: "text", look: undefined };
  const properties = [text, amount, total, dear];
  const rows = fiveToBuy.map(
    ({ page, values: { [price.id]: held, ...others } }, index): SampleRow => ({
      page,
      values: { ...others, [price.id]: (index === 0 && said) || String(held) },
    }),
  );
  const story = gardenJobs({ rows, properties, ...more });
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      const undo = story.beforeEach(context);
      seedBefore(context.loaded, properties, price);
      return undo;
    },
  };
}

/** What it reads was deleted: a sign at its name, and in the name's menu why, and the way back. */
export const InATable = meta.story({
  ...withoutPrice({ properties: [{ ...price, deleted: true }, amount, total] }),
  play: async ({ canvas, userEvent }) => {
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("#REF!");
    await pressName(canvas, userEvent, "Total: Price was deleted.");
    const open = await menu();
    await expect(open.getByText("Price was deleted.")).toBeVisible();
    await expect(open.getAllByRole("menuitem")[0]).toHaveTextContent("Restore Price");
  },
});

/** Restored from there, the Property is back and the Formula works again. */
export const Restored = InATable.extend({
  play: async (context) => {
    await InATable.input.play!(context as never);
    const { canvas, userEvent } = context;
    await userEvent.click((await menu()).getByRole("menuitem", { name: "Restore Price" }));
    await withoutSign(canvas, "Total");
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("168,00 €");
    // It stands where it stood.
    await expect(await value(canvas, "Price of Gravel")).toHaveTextContent("42,00 €");
    const columns = within(await names(canvas)).getAllByRole("button");
    await expect(columns.slice(0, 3).map((each) => each.textContent)).toEqual([
      "Title",
      "Price",
      "Amount",
    ]);
  },
});

/** One that reads it is broken with it, and says which one is at fault. */
export const OneThatReadsIt = meta.story({
  ...withoutPrice(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await pressName(canvas, userEvent, "Dear: Total doesn't work: Price was deleted.");
    await expect((await menu()).getByRole("menuitem", { name: "Restore Price" })).toBeVisible();
  },
});

export const OneThatReadsItRestored = OneThatReadsIt.extend({
  play: async (context) => {
    await OneThatReadsIt.input.play!(context as never);
    const { canvas, userEvent } = context;
    await userEvent.click((await menu()).getByRole("menuitem", { name: "Restore Price" }));
    await withoutSign(canvas, "Dear");
    await withoutSign(canvas, "Total");
    await expect(await value(canvas, "Dear of Gravel")).toHaveTextContent("Yes");
  },
});

const withoutAnyPrice = gardenJobs({ rows: fiveToBuy, properties: [amount, total] });
/** What was deleted for good can't come back, so only another line helps. */
export const GoneForGood = meta.story({
  ...withoutAnyPrice,
  beforeEach: (context) => {
    seedBefore(context.loaded, [amount, total], null);
    return withoutAnyPrice.beforeEach(context);
  },
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("#REF!");
    await pressName(canvas, userEvent, "Total: A Property it reads was deleted for good.");
    const items = (await menu()).getAllByRole("menuitem");
    await expect(items[0]).toHaveTextContent("Edit");
    await userEvent.click(items[0]!);
    await says("A Property it reads was deleted for good.");
    await expect(body().queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument();
  },
});

/** Another type is taken back from the same place, and a line offers Undo. */
export const AnotherType = meta.story({
  ...withPriceAsText(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await pressName(canvas, userEvent, "Total: Price is a Text now.");
    await expect(
      (await menu()).getByRole("menuitem", { name: "Make Price a Number again" }),
    ).toBeVisible();
  },
});

const textPrice = withPriceAsText();
/** Another type again: the reason follows, though the line fails for the same one. */
export const YetAnotherType = meta.story({
  ...textPrice,
  beforeEach: (context) => {
    const properties = [asChoice(price), amount, total, dear];
    seedBefore(context.loaded, properties, price);
    return textPrice.beforeEach(context);
  },
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    await within(await names(canvas)).findByRole("button", { name: "Total: Price is a Text now." });
    // Set somewhere else, and heard of here.
    (loaded.queryClient as QueryClient).setQueryData(
      databaseQuery(databasePage.id).queryKey,
      (now) =>
        now && {
          ...now,
          setup: {
            ...now.setup,
            properties: now.setup.properties.map((each) =>
              each.id === price.id ? asChoice(each) : each,
            ),
          },
        },
    );
    await waitFor(() => pressName(canvas, userEvent, "Total: Price is a Choice now."));
    await expect(
      (await menu()).getByRole("menuitem", { name: "Make Price a Number again" }),
    ).toBeVisible();
  },
});

export const AnotherTypeTakenBack = AnotherType.extend({
  play: async (context) => {
    await AnotherType.input.play!(context as never);
    const { canvas, userEvent } = context;
    await userEvent.click(
      (await menu()).getByRole("menuitem", { name: "Make Price a Number again" }),
    );
    await body().findByText("Changed Price to Number.");
    await withoutSign(canvas, "Total");
    await withoutSign(canvas, "Dear");
    await expect(await value(canvas, "Price of Gravel")).toHaveTextContent("42,00 €");
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("168,00 €");
  },
});

/** What was written there since may not fit: its panel opens and asks. */
export const AnotherTypeThatAsks = meta.story({
  ...withPriceAsText({ said: "about 5" }),
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    await pressName(canvas, userEvent, "Total: Price is a Text now.");
    await userEvent.click(
      (await menu()).getByRole("menuitem", { name: "Make Price a Number again" }),
    );
    const question = await body().findByRole("group", { name: "Make Price a Number again?" });
    await waitFor(() => expect(question).toHaveFocus());
    await says("Price is a Text now.");
    await expect(question).toHaveTextContent("1 of 5 values of Price doesn't fit: “about 5”.");
    await expect(known(loaded).setup.properties[0]!.type).toBe("text");
  },
});

export const AnotherTypeAnyway = AnotherTypeThatAsks.extend({
  play: async (context) => {
    await AnotherTypeThatAsks.input.play!(context as never);
    const { canvas, userEvent } = context;
    const question = within(body().getByRole("group", { name: "Make Price a Number again?" }));
    await userEvent.click(question.getByRole("button", { name: "Make Price a Number again" }));
    await says(/gives nothing/);
    await userEvent.click(button("Close Formula"));
    await withoutSign(canvas, "Total");
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("168,00 €");
    await expect(await value(canvas, "Price of Gravel")).toHaveTextContent("42,00 €");
  },
});

/** A row's page says why in the value's place, and its panel has the way back. */
export const OnARow = meta.story({
  ...withoutPrice({ at: fiveToBuy[4]!.page }),
  play: async ({ canvas, userEvent }) => {
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("Price was deleted.");
    await userEvent.click(button("Total: Price was deleted."));
    await says("Price was deleted.");
    await expect(button("Restore Price")).toBeEnabled();
  },
});

export const OnARowRestored = OnARow.extend({
  play: async (context) => {
    await OnARow.input.play!(context as never);
    const { canvas, userEvent } = context;
    await userEvent.click(button("Restore Price"));
    await says("“Gravel” gives 168,00\u00a0€");
    await userEvent.click(button("Close Formula"));
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("168,00 €");
    await expect(button("Total")).toBeVisible();
  },
});

export const OnARowOnAPhone = meta.story({
  ...withoutPrice({ at: fiveToBuy[4]!.page }),
  globals: phone,
  play: async ({ canvas }) => {
    const gone = await value(canvas, "Dear of Gravel");
    await expect(gone).toHaveAccessibleName(
      "Dear of Gravel: Total doesn't work: Price was deleted.",
    );
    await expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
  },
});

/** A list has no names of columns, so a line over the rows says it. */
export const InAList = meta.story({
  ...withoutPrice(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const lines = within(await canvas.findByRole("list", { name: "Formulas that don't work" }));
    await expect(lines.getAllByRole("button")).toHaveLength(2);
    await userEvent.click(lines.getByRole("button", { name: "Total: Price was deleted." }));
    await says("Price was deleted.");
    await expect(button("Restore Price")).toBeEnabled();
  },
});

/** Nor has a board, so the line stands over its columns. */
export const OnABoard = meta.story({
  ...withoutPrice({
    rows: fiveToBuy.map(({ page, values }, index): SampleRow => {
      const { id } = optionIn(state, index < 2 ? "Not started" : "Under way");
      return { page, values: { ...values, [state.id]: id } };
    }),
    properties: [state, { ...price, deleted: true }, amount, total],
    views: [{ name: "Board", layout: "board", by: state.id }],
  }),
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole("region", { name: "Not started" });
    const lines = within(canvas.getByRole("list", { name: "Formulas that don't work" }));
    await userEvent.click(lines.getByRole("button", { name: "Total: Price was deleted." }));
    await says("Price was deleted.");
    await expect(button("Restore Price")).toBeEnabled();
  },
});

/** The list of a View's Properties has the sign too, also for one the View doesn't show. */
export const AmongTheProperties = meta.story({
  ...withoutPrice({ views: [{ name: "Table", shown: [amount.id] }] }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(button("More for the View Table"));
    await userEvent.click(await body().findByRole("menuitem", { name: "Properties" }));
    const panel = within(await body().findByRole("dialog", { name: "Properties" }));
    await expect(panel.getByRole("button", { name: "Total: Price was deleted." })).toBeVisible();
  },
});

export const AmongThePropertiesOpened = AmongTheProperties.extend({
  play: async (context) => {
    await AmongTheProperties.input.play!(context as never);
    await context.userEvent.click(button("Total: Price was deleted."));
    await says("Price was deleted.");
  },
});

const { due, done, who } = jobs;
const { overdue, sign } = lateness;
/** A sign over a date that has passed, and nothing over the others. */
export const Overdue = meta.story({
  ...gardenJobs({ rows: tenRows, properties: [who, due, done, sign] }),
  play: async ({ canvas }) => {
    await table(canvas);
    await waitFor(() =>
      expect(
        canvas.getAllByRole("button", { name: /^Sign of .*: ⚠️ \d+ late$/ }).length,
      ).toBeGreaterThan(0),
    );
    await expect(
      canvas.getAllByRole("button", { name: /^Sign of .*: empty$/ }).length,
    ).toBeGreaterThan(0);
  },
});

/** At midnight an open View shows, filters and sorts by the new day, without a press. */
export const AtMidnight = meta.story({
  ...gardenJobs({
    rows: tenRows,
    properties: [who, due, done, overdue],
    views: [
      {
        name: "Late",
        filters: [{ property: overdue.id, test: "ticked" }],
        sorts: [{ property: due.id, down: true }],
      },
    ],
  }),
  play: async ({ canvas, loaded }) => {
    await table(canvas);
    const before = rowTitles(canvas);
    seedToday(loaded.queryClient as QueryClient, "2026-12-20");
    await waitFor(() => expect(rowTitles(canvas).length).toBeGreaterThan(before.length));
    await expect(rowTitles(canvas)).toEqual(expect.arrayContaining(before));
  },
});
