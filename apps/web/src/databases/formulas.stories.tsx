import type { Property } from "@loom/contract";
import { expect, waitFor, within, type UserEventObject } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  nameIn,
  phone,
  rowTitles,
  table,
  value,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { buying, fiveToBuy } from "./database-samples.ts";

// Formulas: a Property worked out from a row's others. Its line in the panel, with
// suggestions, what it gives or what is wrong with it, and its values in a View.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { price, amount, from, total, each, dear } = buying;
const toBuy = (more: Parameters<typeof gardenJobs>[0] = {}) =>
  gardenJobs({ rows: fiveToBuy, properties: [price, amount, from, total], ...more });

const button = (name: string | RegExp) => body().getByRole("button", { name });
const panel = async (name = "Formula") => within(await body().findByRole("dialog", { name }));
const field = () => body().getByRole("textbox", { name: "Formula" });
/** Takes what is suggested. The test's own keys miss what the browser then writes in the field. */
const take = async (userEvent: Pick<UserEventObject, "keyboard">, keys = "{Enter}") => {
  await userEvent.keyboard(keys);
  const line = field() as HTMLTextAreaElement;
  const { value: written, selectionStart } = line;
  line.value = written;
  line.setSelectionRange(selectionStart, selectionStart);
};
const lineOf = (loaded: Loaded, name: string) =>
  known(loaded).setup.properties.find((property: Property) => property.name === name)?.formula;
/** What stands under the line. */
const says = (words: string | RegExp) =>
  waitFor(() => expect(field()).toHaveAccessibleDescription(words));
/** The letters that are underlined. */
const marked = () => field().parentElement!.querySelector("mark")?.textContent;
/** Leaves the panel, by a press on the page beside it. */
const pressBeside = (userEvent: Pick<UserEventObject, "setup">) =>
  userEvent
    .setup({ pointerEventsCheck: 0 })
    .pointer({ keys: "[MouseLeft]", target: document.body });

/** A new one: its name, then its type, then its line, and what that gives for a real row. */
export const ANewOne = meta.story({
  ...toBuy({ properties: [price, amount, from] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    const making = await panel("New Property");
    await userEvent.type(making.getByRole("textbox", { name: "Name" }), "Total");
    await userEvent.click(making.getByRole("button", { name: "Formula" }));
    await expect(field()).toHaveFocus();
    await says("Names of Properties go in [ ]. Type a letter for suggestions.");
    await expect(button("Save")).toBeDisabled();
    await userEvent.type(field(), "[[Price]*[[Amount]");
    await says("“Seed potatoes” gives 13.5");
    await expect(button("Save")).toBeEnabled();
    await expect(known(loaded).setup.properties).toHaveLength(3);
  },
});

/** Saved, it has a column, with a value for each row. */
export const ANewOneSaved = ANewOne.extend({
  play: async (context) => {
    await ANewOne.input.play!(context as never);
    const { canvas, userEvent, loaded } = context;
    await userEvent.click(button("Save"));
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(lineOf(loaded, "Total")).toBe(total.formula);
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("168");
    await expect(await nameIn(canvas, "Total")).toHaveFocus();
  },
});

/** Left without Save, one that works is kept as well, and a line says so. */
export const ANewOneKeptOnClosing = ANewOne.extend({
  play: async (context) => {
    await ANewOne.input.play!(context as never);
    const { canvas, userEvent, loaded } = context;
    await userEvent.click(button("Close New Property"));
    await expect(await body().findByText("Added Total.")).toBeInTheDocument();
    await expect(lineOf(loaded, "Total")).toBe(total.formula);
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("168");
  },
});

/** A few letters and Enter, each time: names, functions, and the values of a Choice. */
export const Suggestions = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Total of Gate hinges"));
    await userEvent.clear(field());
    await userEvent.keyboard("i");
    await expect(await body().findByRole("option", { name: /^IF / })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await take(userEvent);
    await expect(field()).toHaveValue("IF()");
    await userEvent.keyboard("fro");
    await take(userEvent);
    await expect(field()).toHaveValue("IF([From])");
    await userEvent.keyboard('="');
    const list = within(await body().findByRole("listbox", { name: "Suggestions" }));
    await expect(list.getAllByRole("option").map((all) => all.textContent)).toEqual([
      "Nurserya value of From",
      "Builders' yarda value of From",
    ]);
    await expect(field()).toHaveAttribute(
      "aria-activedescendant",
      list.getAllByRole("option")[0]!.id,
    );
    await userEvent.keyboard("{ArrowDown}");
    await says(/^IF\(/);
  },
});

/** The keyboard alone, from the first letter to what it gives. Esc closes the list first. */
export const FromSuggestions = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Total of Gate hinges"));
    await userEvent.clear(field());
    await userEvent.keyboard("rou");
    await take(userEvent);
    await userEvent.keyboard("pri");
    await take(userEvent, "{Tab}");
    await expect(field()).toHaveValue("ROUND([Price])");
    await userEvent.keyboard("*am");
    await expect(body().getByRole("listbox")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(body().queryByRole("listbox")).not.toBeInTheDocument();
    await expect(field()).toHaveValue("ROUND([Price]*am)");
    await userEvent.keyboard("o");
    await take(userEvent);
    await userEvent.keyboard(",0");
    await expect(field()).toHaveValue("ROUND([Price]*[Amount],0)");
    await says("“Gate hinges” gives €14.00");
  },
});

/** What is wrong, in a sentence, with the letters it is about underlined. */
export const AWrongOne = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "Total of Seed potatoes"));
    await userEvent.clear(field());
    await userEvent.type(field(), "[[Prise]*[[Amount]");
    await says("There is no Property called Prise. Did you mean Price?");
    await expect(marked()).toBe("[Prise]");
    await expect(button("Save")).toBeDisabled();
    // The panel stays with it, and so does what is kept.
    await pressBeside(userEvent);
    await expect(button("Close Formula")).toBeVisible();
    await userEvent.click(button("Close Formula"));
    await expect(field()).toHaveFocus();
    await expect(lineOf(loaded, "Total")).toBe(total.formula);
  },
});

/** Cancel, or Esc, leaves it as it was. */
export const AWrongOneCancelled = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "Total of Seed potatoes"));
    await userEvent.type(field(), "*");
    // It isn't wrong while something is still suggested there.
    await userEvent.keyboard("{Escape}");
    await says("Something is missing at the end.");
    await userEvent.click(button("Cancel"));
    await expect(field()).toHaveValue("[Price]*[Amount]");
    await says("“Seed potatoes” gives €13.50");
    await userEvent.type(field(), "*2");
    // The list first, if one shows, and then the panel.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(lineOf(loaded, "Total")).toBe(total.formula);
    await expect(await value(canvas, "Total of Seed potatoes")).toHaveFocus();
  },
});

/** Two that would read each other: Loom names them. */
export const ALoop = meta.story({
  ...toBuy({ properties: [price, amount, total, dear] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Total of Seed potatoes"));
    await userEvent.clear(field());
    await userEvent.type(field(), "IF([[Dear],1,[[Price])");
    await says(/Total.*Dear/);
    await expect(marked()).toBe("[Dear]");
    await expect(button("Save")).toBeDisabled();
  },
});

/** Closing keeps one that works, says so, and offers Undo. */
export const KeptOnClosing = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "Total of Gate hinges"));
    await userEvent.type(field(), "*2");
    await says("“Gate hinges” gives €27.60");
    await pressBeside(userEvent);
    const said = await body().findByText("Changed the Formula of Total.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(body().queryByRole("dialog")).not.toBeInTheDocument();
    await expect(await value(canvas, "Total of Gate hinges")).toHaveTextContent("€27.60");
    await expect(lineOf(loaded, "Total")).toBe(`${total.formula}*2`);
  },
});

export const KeptOnClosingUndone = KeptOnClosing.extend({
  play: async (context) => {
    await KeptOnClosing.input.play!(context as never);
    const { canvas, userEvent, loaded } = context;
    await userEvent.click(button("Undo"));
    await waitFor(() => expect(lineOf(loaded, "Total")).toBe(total.formula));
    await expect(await value(canvas, "Total of Gate hinges")).toHaveTextContent("€13.80");
  },
});

/** Excel's code where a row has none, quietly; what is empty gives nothing. */
export const WithErrors = meta.story({
  ...toBuy({ properties: [price, amount, each, dear, total] }),
  play: async ({ canvas }) => {
    const twine = await value(canvas, "For one of Garden twine");
    await expect(twine).toHaveTextContent("#DIV/0!");
    await expect(twine).toHaveAttribute("title", "#DIV/0!. It divides by 0.");
    await expect(await value(canvas, "Dear of Garden twine")).toHaveTextContent("No");
    // Numbers stand at their column's end, and so does its name.
    const [name, held] = [await nameIn(canvas, "Total"), await value(canvas, "Total of Gravel")];
    await expect(
      Math.abs(name.getBoundingClientRect().right - held.getBoundingClientRect().right),
    ).toBeLessThan(2);
  },
});

/** A press on it says why, for that row. */
export const WhyAnError = WithErrors.extend({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "For one of Garden twine"));
    await expect(field()).toHaveValue("[Price]/[Amount]");
    await says("“Garden twine” gives #DIV/0!. It divides by 0.");
  },
});

/** What it reads was deleted: no value, and the line says what to bring back. */
export const WhatItReadsIsGone = meta.story({
  ...toBuy({ properties: [{ ...price, deleted: true }, amount, total, dear] }),
  play: async ({ canvas, userEvent }) => {
    const gone = await value(canvas, "Total of Gravel");
    await expect(gone).toHaveTextContent("#REF!");
    await userEvent.click(gone);
    await says("Price was deleted.");
    await expect(marked()).toBe("[Price]");
    await expect(button("Restore Price")).toBeEnabled();
    // Nothing was changed, so nothing keeps the panel open.
    await userEvent.click(button("Close Formula"));
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
  },
});

/** A View asks a Formula what it would ask a value of that kind, and sorts by it. */
export const FilteredAndSorted = meta.story({
  ...toBuy({
    properties: [price, amount, dear, total],
    views: [
      {
        name: "Dear ones",
        filters: [{ property: dear.id, test: "ticked" }],
        sorts: [{ property: total.id, down: true }],
      },
    ],
  }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toEqual(["Gravel"]);
    await userEvent.click(await canvas.findByRole("button", { name: "Filter 1" }));
    const filter = await panel("Filter");
    await userEvent.click(filter.getByRole("button", { name: "What Dear must be: is ticked" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "is not ticked" }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(rowTitles(canvas)).toEqual([
        "Gate hinges",
        "Seed potatoes",
        "Garden twine",
        "Water butt",
      ]),
    );
  },
});

/** How a number it gives looks is set under its line. */
export const HowItLooks = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Total"));
    await userEvent.click(await body().findByRole("menuitem", { name: "Edit" }));
    await panel();
    await userEvent.click(button("Looks like: Euro"));
    await userEvent.click(await body().findByRole("menuitem", { name: "Percent" }));
    await says("“Seed potatoes” gives 1,350%");
    await userEvent.click(button("Close Formula"));
    await expect(await value(canvas, "Total of Gravel")).toHaveTextContent("16,800%");
  },
});

/** One is never made of another type, nor another type of one. */
export const NoOtherType = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent }) => {
    const setup = await editColumn(canvas, userEvent, "Price");
    await userEvent.click(setup.getByRole("button", { name: "Type: Number" }));
    await expect(await body().findByRole("menuitem", { name: /^Formula/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
});

/** On its row's page, with this row as its example. */
export const OnARow = meta.story({
  ...toBuy({ at: fiveToBuy[4]!.page, properties: [price, amount, from, total, dear] }),
  play: async ({ canvas, userEvent }) => {
    await expect(await value(canvas, "Dear of Gravel")).toHaveTextContent("Yes");
    await userEvent.click(await value(canvas, "Total of Gravel"));
    await says("“Gravel” gives €168.00");
  },
});

/** On a phone: the line in a sheet, and what it gives. No keyboard comes by itself. */
export const OnAPhone = meta.story({
  ...toBuy({ at: fiveToBuy[1]!.page, properties: [price, amount, from, total, each] }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Total of Gate hinges"));
    await says("“Gate hinges” gives €13.80");
    await expect(field()).not.toHaveFocus();
  },
});

export const SuggestionsOnAPhone = OnAPhone.extend({
  globals: phone,
  play: async (context) => {
    await OnAPhone.input.play!(context as never);
    await context.userEvent.type(field(), "+[[");
    const list = within(await body().findByRole("listbox", { name: "Suggestions" }));
    await context.userEvent.click(list.getByRole("option", { name: /^Amount/ }));
    await expect(field()).toHaveValue("[Price]*[Amount]+[Amount]");
  },
});

/** A list says what a number is, and names what is ticked. */
export const InAList = meta.story({
  ...toBuy({
    properties: [price, amount, total, dear],
    views: [{ name: "Table", shown: [total.id, dear.id] }],
  }),
  globals: phone,
  play: async ({ canvas }) => {
    const rows = within(await canvas.findByRole("list", { name: "Table" }));
    await expect(rows.getByRole("link", { name: /Gravel/ })).toHaveTextContent(
      "Total €168.00, Dear",
    );
    await expect(rows.getByRole("link", { name: /hinges/ })).toHaveTextContent(/Total €13.80$/);
  },
});
