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
  titleIn,
  value,
  formulaField,
  takeSuggested,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { buying, fiveToBuy, property, withColours } from "./database-samples.ts";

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
const field = formulaField;
const take = takeSuggested;
const lineOf = (loaded: Loaded, name: string) =>
  known(loaded).setup.properties.find((one: Property) => one.name === name)?.formula;
/** What stands under the line. */
const says = (words: string | RegExp) =>
  waitFor(() => expect(field()).toHaveAccessibleDescription(words));
/** That none of their words are cut off. */
async function readsWhole(options: HTMLElement[]) {
  await expect(options.length).toBeGreaterThan(3);
  for (const words of options.flatMap((option) => [...option.children])) {
    await expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
  }
}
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
    await says("“Seed potatoes” gives 13,5");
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

/** The way back to the types makes nothing, and the line waits there. */
export const ANewOneAtTheTypes = ANewOne.extend({
  play: async (context) => {
    await ANewOne.input.play!(context as never);
    const { userEvent, loaded } = context;
    const making = await panel("New Property");
    await userEvent.click(button("All types"));
    await expect(making.getByRole("button", { name: "Formula" })).toBeEnabled();
    await expect(known(loaded).setup.properties).toHaveLength(3);
    await userEvent.click(making.getByRole("button", { name: "Formula" }));
    await expect(field()).toHaveValue("[Price]*[Amount]");
    await userEvent.click(button("All types"));
    await expect(making.getByRole("button", { name: "Number" })).toBeEnabled();
  },
});

/** Cancel drops it, line and all, whether it works or not. */
export const ANewOneCancelled = ANewOne.extend({
  play: async (context) => {
    await ANewOne.input.play!(context as never);
    const { canvas, userEvent, loaded } = context;
    await userEvent.click(button("Cancel"));
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(known(loaded).setup.properties).toHaveLength(3);
    await expect(await nameIn(canvas, "Add a Property")).toHaveFocus();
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

/** What each function does has a line of its own under its name. */
export const SuggestedFunctions = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Total of Gate hinges"));
    await userEvent.clear(field());
    await userEvent.keyboard("i");
    const list = within(await body().findByRole("listbox", { name: "Suggestions" }));
    await expect(list.getByRole("option", { name: /^IF / })).toHaveTextContent(
      "One value when a condition is true, and another when it isn't.",
    );
    await readsWhole(list.getAllByRole("option"));
    await says("");
  },
});

/** Save takes the first press, though the list goes with it: nothing moves before the press is over. */
export const SavedFromSuggestions = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "Total of Gate hinges"));
    await userEvent.type(field(), "*[[Amount]");
    await says("“Gate hinges” gives 27,60\u00a0€");
    const inPrice = async () => {
      await userEvent.pointer({ keys: "[MouseLeft]", target: field(), offset: 3 });
      await body().findByRole("listbox", { name: "Suggestions" });
    };
    await inPrice();
    for (const name of ["Save", "Cancel"]) {
      const { top } = button(name).getBoundingClientRect();
      await userEvent.pointer({ keys: "[MouseLeft>]", target: button(name) });
      await new Promise((done) => setTimeout(done, 50));
      await expect(body().getByRole("listbox")).toBeVisible();
      await expect(button(name).getBoundingClientRect().top).toBe(top);
      if (name === "Cancel") break;
      // Let go beside it, so nothing is saved yet.
      await userEvent.pointer({ keys: "[/MouseLeft]", target: field() });
      await inPrice();
    }
    await userEvent.pointer({ keys: "[/MouseLeft]", target: button("Cancel") });
    await expect(field()).toHaveValue("[Price]*[Amount]");
    await expect(lineOf(loaded, "Total")).toBe(total.formula);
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
    await says("“Gate hinges” gives 14,00\u00a0€");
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
    await says("“Seed potatoes” gives 13,50\u00a0€");
    await userEvent.type(field(), "*2");
    // The list first, if one shows, and then the panel.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(lineOf(loaded, "Total")).toBe(total.formula);
    await expect(await value(canvas, "Total of Seed potatoes")).toHaveFocus();
  },
});

/** Euros are written as in Germany, and what is typed for them is read that way: 1.200 is a thousand and more. */
export const EurosTyped = meta.story({
  ...toBuy(),
  play: async ({ canvas, userEvent }) => {
    const cell = () => canvas.getByRole("textbox", { name: /^Price of Gravel/ });
    const type = async (words: string) => {
      await userEvent.click(await value(canvas, "Price of Gravel"));
      await userEvent.clear(cell());
      await userEvent.keyboard(`${words}{Enter}`);
    };
    for (const [words, shown] of [
      ["1.234,50 €", "1.234,50 €"],
      ["12.50", "12,50 €"],
      ["1.200", "1.200,00 €"],
      ["12,50", "12,50 €"],
    ] as const) {
      await type(words);
      await waitFor(async () =>
        expect(await value(canvas, "Price of Gravel")).toHaveTextContent(shown),
      );
    }
    // What it is changed from has the comma too.
    await userEvent.click(await value(canvas, "Price of Gravel"));
    await expect(cell()).toHaveValue("12,5");
    await userEvent.keyboard("{Escape}");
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
    await says("“Gate hinges” gives 27,60\u00a0€");
    await pressBeside(userEvent);
    const said = await body().findByText("Changed the Formula of Total.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(body().queryByRole("dialog")).not.toBeInTheDocument();
    await expect(await value(canvas, "Total of Gate hinges")).toHaveTextContent("27,60 €");
    await expect(lineOf(loaded, "Total")).toBe(`${total.formula}*2`);
  },
});

export const KeptOnClosingUndone = KeptOnClosing.extend({
  play: async (context) => {
    await KeptOnClosing.input.play!(context as never);
    const { canvas, userEvent, loaded } = context;
    await userEvent.click(button("Undo"));
    await waitFor(() => expect(lineOf(loaded, "Total")).toBe(total.formula));
    await expect(await value(canvas, "Total of Gate hinges")).toHaveTextContent("13,80 €");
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
  },
});

/** Nothing was changed, so nothing keeps the panel open. */
export const WhatItReadsIsGoneClosed = WhatItReadsIsGone.extend({
  play: async (context) => {
    await WhatItReadsIsGone.input.play!(context as never);
    await context.userEvent.click(button("Close Formula"));
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
  },
});

/** The rows while a panel is open, which has all else hidden from a screen reader. */
const titlesBeside = (canvas: Canvas) =>
  canvas.getAllByRole("rowheader", { hidden: true }).map(titleIn);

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
    await userEvent.click(filter.getByRole("button", { name: "What Dear must be: is checked" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "is not checked" }));
    await expect(
      filter.getByRole("button", { name: "What Dear must be: is not checked" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(titlesBeside(canvas)).toEqual([
        "Gate hinges",
        "Seed potatoes",
        "Garden twine",
        "Water butt",
      ]),
    );
  },
});

const shops = withColours(from, ["green", "orange"]);
/** Where to buy: "Anywhere" is none of the shops, and "Nursery" stands in the line. */
const where = property(30, "Where", "formula", {
  formula: `IF({property:${price.id}}>80,"Anywhere",IF({property:${price.id}}>40,"Nursery",{property:${from.id}}))`,
});
/** A text that is the name of a Choice's value has the color that it has there. */
export const NamesOfValues = meta.story({
  ...toBuy({ properties: [price, shops, where] }),
  play: async ({ canvas }) => {
    const colourOf = async (of: string) =>
      (await value(canvas, of)).querySelector("[data-status]")?.getAttribute("data-status");
    await expect(await colourOf("From of Seed potatoes")).toBe("green");
    await expect(await colourOf("Where of Seed potatoes")).toBe("green");
    await expect(await colourOf("Where of Gravel")).toBe("green");
    await expect(await colourOf("Where of Gate hinges")).toBe("orange");
    await expect(await value(canvas, "Where of Water butt")).toHaveTextContent("Anywhere");
    await expect(await colourOf("Where of Water butt")).toBeUndefined();
  },
});

/** The same on a row's page on a phone. */
export const NamesOfValuesOnAPhone = meta.story({
  ...toBuy({ at: fiveToBuy[4]!.page, properties: [price, shops, where] }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await value(canvas, "Where of Gravel")).toHaveTextContent("Nursery");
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
    await says("“Seed potatoes” gives 1.350\u00a0%");
    const gravel = canvas.getByRole("button", { name: /^Total of Gravel: /, hidden: true });
    await expect(gravel).toHaveTextContent("16.800 %");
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
    await says("“Gravel” gives 168,00\u00a0€");
  },
});

/** On a phone: the line in a sheet, and what it gives. No keyboard comes by itself. */
export const OnAPhone = meta.story({
  ...toBuy({ at: fiveToBuy[1]!.page, properties: [price, amount, from, total, each] }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Total of Gate hinges"));
    await says("“Gate hinges” gives 13,80\u00a0€");
    await expect(field()).not.toHaveFocus();
  },
});

export const SuggestionsOnAPhone = OnAPhone.extend({
  globals: phone,
  play: async (context) => {
    await OnAPhone.input.play!(context as never);
    await context.userEvent.type(field(), "+i");
    const list = within(await body().findByRole("listbox", { name: "Suggestions" }));
    await readsWhole(list.getAllByRole("option"));
    const sheet = await body().findByRole("dialog", { name: "Formula" });
    await expect(sheet.scrollWidth).toBe(sheet.clientWidth);
  },
});

/** A tap takes one. */
export const SuggestionTakenOnAPhone = OnAPhone.extend({
  globals: phone,
  play: async (context) => {
    await OnAPhone.input.play!(context as never);
    await context.userEvent.type(field(), "+[[");
    const list = within(await body().findByRole("listbox", { name: "Suggestions" }));
    await context.userEvent.click(list.getByRole("option", { name: /^Amount/ }));
    await expect(field()).toHaveValue("[Price]*[Amount]+[Amount]");
    // Changed, it can be left as it was, without an Esc.
    await expect(button("Cancel")).toBeVisible();
  },
});

/** A wrong line on a phone, which has no Esc: Cancel is the way out. */
export const AWrongOneOnAPhone = OnAPhone.extend({
  globals: phone,
  play: async (context) => {
    await OnAPhone.input.play!(context as never);
    const { userEvent, loaded } = context;
    await userEvent.type(field(), "*[[Prise]");
    await says("There is no Property called Prise. Did you mean Price?");
    await userEvent.click(button("Close Formula"));
    await expect(field()).toBeVisible();
    await userEvent.click(button("Cancel"));
    await expect(field()).toHaveValue("[Price]*[Amount]");
    await userEvent.type(field(), "*[[Prise]");
    await expect(button("Cancel")).toBeVisible();
    await expect(lineOf(loaded, "Total")).toBe(total.formula);
  },
});

/** The same for a new one. */
export const ANewWrongOneOnAPhone = meta.story({
  ...toBuy({ at: fiveToBuy[1]!.page, properties: [price, amount, from] }),
  globals: phone,
  play: async ({ canvas, userEvent, loaded }) => {
    const write = async () => {
      await userEvent.click(await canvas.findByRole("button", { name: "Add a Property" }));
      const making = await panel("New Property");
      await userEvent.type(making.getByRole("textbox", { name: "Name" }), "Half");
      await userEvent.click(making.getByRole("button", { name: "Formula" }));
      await userEvent.type(field(), "[[Prise]*2");
      await says("There is no Property called Prise. Did you mean Price?");
    };
    await write();
    await userEvent.click(button("Cancel"));
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await write();
    await userEvent.click(button("All types"));
    await userEvent.click(button("Formula"));
    await expect(field()).toHaveValue("[Prise]*2");
    await expect(button("Cancel")).toBeVisible();
    await expect(known(loaded).setup.properties).toHaveLength(3);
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
      "Total 168,00 €, Dear",
    );
    await expect(rows.getByRole("link", { name: /hinges/ })).toHaveTextContent(/Total 13,80 €$/);
  },
});
