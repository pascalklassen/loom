import { titleColumn, type NewRowSettings, type Page, type TrashEntry } from "@loom/contract";
import { newRowsIn, pageFormat } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import { orpc } from "../rpc/client.ts";
import { body, known, phone } from "../../.storybook/database-story.ts";
import {
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { PageChanges } from "../chats/page-changes.tsx";
import {
  idOf,
  optionIn,
  options,
  property,
  rowAt,
  seedDatabase,
  setupOf,
  type SampleRow,
} from "../databases/database-samples.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { seedHistory } from "./history-samples.ts";
import { docOf, line, pageIds, samplePage } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// A button for new rows in a Page's text: what a press asks for, what comes of it, and what
// "Set up" in its "…" changes.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const plan = samplePage(pageIds.plan, "Household", 50);
const expenses = samplePage(idOf("ba", 9300), "Expenses", 10, { database: true, icon: "🧾" });

const amount = property(51, "Amount", "number", { look: "euro" });
const kind = property(52, "Kind", "choice", options(52, ["Food", "Fuel", "Home"]));
const paidOn = property(53, "Paid on", "date");
const shared = property(54, "Shared", "checkbox");
const shop = property(55, "Shop's page", "web");
const setup = setupOf([amount, kind, paidOn, shared, shop]);
const rows = [
  rowAt(9301, "Bakery", { [amount.id]: 6.4, [paidOn.id]: "2026-12-14" }, expenses),
  rowAt(9302, "Winter tires", { [amount.id]: 312 }, expenses),
];
const filled = rowAt(9310, "Filling station", { [kind.id]: optionIn(kind, "Fuel").id }, expenses);
const fuel: SampleRow = { ...filled, page: { ...filled.page, template: filled.page.id } };

const buttonOf = (settings: Partial<NewRowSettings> = {}) => ({
  type: "newRow",
  attrs: { database: expenses.id, label: "", asks: null, template: null, ...settings },
});
/** "Add an expense", the amount first. */
const anExpense = buttonOf({ label: "Add an expense", asks: [amount.id, titleColumn] });
const before = "What we spend, by the day it was paid.";
const after = "At the end of the month we settle up.";
const around = (...blocks: Parameters<typeof docOf>) => docOf(line(before), ...blocks, line(after));

function household(
  doc: ReturnType<typeof docOf>,
  {
    held = rows,
    more,
  }: {
    held?: SampleRow[];
    more?: (queryClient: QueryClient, loaded: Loaded) => void;
  } = {},
) {
  const story = writingOn(plan, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      queryClient.setQueryData(pagesQuery.queryKey, [
        plan,
        expenses,
        ...held.map(({ page }) => page),
      ]);
      seedDatabase(queryClient, expenses.id, setup, held);
      more?.(queryClient, loaded);
      return undo;
    },
  };
}

const buttonsNow = (loaded: Loaded) => newRowsIn(serverOf(loaded, plan.id).doc);
/** The rows that were made, each with what it holds. */
const made = (loaded: Loaded) => {
  const pages = (loaded.queryClient as QueryClient).getQueryData<Page[]>(pagesQuery.queryKey)!;
  const earlier = new Set([fuel, ...rows].map(({ page }) => page.id));
  const { rows: held } = known(loaded, expenses.id);
  return pages
    .filter(({ id, parentId }) => parentId === expenses.id && !earlier.has(id))
    .map(({ id, title }) => [title, held.find(({ page }) => page === id)?.values]);
};
/** The one in the text: the sidebar has a button of that name too. */
const inText = async (canvas: Canvas, name: string) =>
  within(await textOf(canvas)).findByRole("button", { name });
const press = async (canvas: Canvas, name: string) => {
  const button = await inText(canvas, name);
  await waitFor(() => expect(button).toBeEnabled());
  button.click();
  return button;
};
/** A toast fades in. */
const toldOf = async (words: string | RegExp) => {
  const told = await screen.findByText(words);
  await waitFor(() => expect(told).toBeVisible());
};
const panel = async (name: string) => within(await body().findByRole("dialog", { name }));
const openSetup = async (canvas: Canvas, label: string) => {
  await userEvent.click(
    await canvas.findByRole("button", { name: `More for the button ${label}` }),
  );
  await userEvent.click(await body().findByRole("menuitem", { name: "Set up" }));
  return panel("Button for new rows");
};

/** Among the words of a Page, with "…" beside it. */
export const InAPage = meta.story({
  ...household(around(anExpense)),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Add an expense" })).toBeEnabled();
    await expect(
      canvas.getByRole("button", { name: "More for the button Add an expense" }),
    ).toBeVisible();
  },
});

/** The amount, Enter, what for, Enter: the row is there, and a line says so, with Undo. */
export const AnAmountAndDone = meta.story({
  ...household(around(anExpense)),
  play: async ({ canvas, loaded }) => {
    const button = await press(canvas, "Add an expense");
    const asked = await panel("Add an expense");
    await expect(asked.getByRole("textbox", { name: "Amount" })).toHaveFocus();
    await userEvent.keyboard("12,50{Enter}");
    await expect(asked.getByRole("textbox", { name: "Title" })).toHaveFocus();
    await userEvent.keyboard("Market{Enter}");
    await toldOf("“Market” is in Expenses now");
    await expect(made(loaded)).toEqual([["Market", { [amount.id]: 12.5 }]]);
    await waitFor(() => expect(button).toHaveFocus());
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(made(loaded)).toEqual([]));
  },
});

/** Until it is set up it names its Database, and asks for the title and what Quick note asks for. */
export const AsItIsAtFirst = meta.story({
  ...household(around(buttonOf())),
  play: async ({ canvas }) => {
    await press(canvas, "New in Expenses");
    const asked = await panel("New in Expenses");
    await expect(asked.getByRole("textbox", { name: "Title" })).toHaveFocus();
    await expect(asked.getByRole("textbox", { name: "Amount" })).toBeVisible();
    await expect(asked.getByRole("button", { name: "Kind: None" })).toBeVisible();
    await expect(asked.getByRole("button", { name: /^Paid on: Today/ })).toBeVisible();
  },
});

/** What can't be read is said under its field, and no row is made of it. */
export const NotANumber = meta.story({
  ...household(around(anExpense)),
  play: async ({ canvas, loaded }) => {
    await press(canvas, "Add an expense");
    const asked = await panel("Add an expense");
    await userEvent.keyboard("twelve");
    await userEvent.click(asked.getByRole("button", { name: "Add" }));
    await expect(await asked.findByText("This isn't a number.")).toBeVisible();
    await expect(asked.getByRole("textbox", { name: "Amount" })).toHaveFocus();
    await expect(made(loaded)).toEqual([]);
  },
});

/** Loom can't be reached: the panel stays, with all that was typed. */
export const NotAdded = meta.story({
  ...household(around(anExpense), {
    more: (queryClient) =>
      queryClient.setMutationDefaults(orpc.page.create.mutationKey(), {
        mutationFn: () => Promise.reject(new Error("offline")),
      }),
  }),
  play: async ({ canvas }) => {
    await press(canvas, "Add an expense");
    const asked = await panel("Add an expense");
    await userEvent.keyboard("12,50{Enter}{Enter}");
    await toldOf(/^Couldn't make the row/);
    await expect(asked.getByRole("textbox", { name: "Amount" })).toHaveValue("12,50");
    await expect(asked.getByRole("button", { name: "Add" })).toBeEnabled();
  },
});

/** What was typed is there again after the panel was closed. */
export const ClosedOverWhatWasTyped = meta.story({
  ...household(around(anExpense)),
  play: async ({ canvas }) => {
    const button = await press(canvas, "Add an expense");
    await panel("Add an expense");
    await userEvent.keyboard("12,50{Escape}");
    await waitFor(() => expect(button).toHaveFocus());
    await press(canvas, "Add an expense");
    const asked = await panel("Add an expense");
    await expect(asked.getByRole("textbox", { name: "Amount" })).toHaveValue("12,50");
  },
});

/** Its Template says what kind it is, and that stands in the field. */
export const FromATemplate = meta.story({
  ...household(
    around(buttonOf({ label: "Filled up", asks: [amount.id, kind.id], template: fuel.page.id })),
    { held: [...rows, fuel] },
  ),
  play: async ({ canvas, loaded }) => {
    await press(canvas, "Filled up");
    const asked = await panel("Filled up");
    await expect(asked.getByRole("button", { name: "Kind: Fuel" })).toBeVisible();
    await userEvent.keyboard("71,3{Enter}");
    await waitFor(() =>
      expect(made(loaded)).toEqual([
        ["", { [amount.id]: 71.3, [kind.id]: optionIn(kind, "Fuel").id }],
      ]),
    );
  },
});

/** One that asks for nothing adds a row with the press. */
export const AsksForNothing = meta.story({
  ...household(around(buttonOf({ label: "Another one", asks: [] }))),
  play: async ({ canvas, loaded }) => {
    await press(canvas, "Another one");
    await toldOf("A new row is in Expenses now");
    await expect(made(loaded)).toEqual([["", {}]]);
  },
});

/** What it says, what it asks for and what its rows start from. Each change counts at once. */
export const SettingItUp = meta.story({
  ...household(around(buttonOf()), { held: [...rows, fuel] }),
  play: async ({ canvas, loaded }) => {
    const settings = await openSetup(canvas, "New in Expenses");
    const asksFor = () =>
      within(settings.getByRole("list", { name: "Asks for" }))
        .getAllByRole("listitem")
        .map(({ textContent }) => textContent);
    await expect(asksFor()).toEqual(["Title", "Amount", "Kind", "Paid on"]);
    // A web address takes longer to fill in than a press should.
    await expect(settings.queryByText("Shop's page")).toBeNull();
    await userEvent.type(settings.getByRole("textbox", { name: "What it says" }), "Spent");
    await userEvent.click(settings.getByRole("switch", { name: "Ask for Kind" }));
    await userEvent.click(settings.getByRole("button", { name: "Move Amount up" }));
    await waitFor(() => expect(asksFor()).toEqual(["Amount", "Title", "Paid on"]));
    await userEvent.click(settings.getByRole("button", { name: "Starts from: No Template" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Filling station" }));
    await waitFor(() =>
      expect(buttonsNow(loaded)).toEqual([
        {
          database: expenses.id,
          label: "Spent",
          asks: [amount.id, titleColumn, paidOn.id],
          template: fuel.page.id,
        },
      ]),
    );
  },
});

/** From "/": which Database, and it is there. */
export const PickedFromTheList = meta.story({
  ...household(docOf(line(before), line(""))),
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/button{Enter}");
    await screen.findByRole("listbox", { name: "Pick a Database" });
    await userEvent.keyboard("{Enter}");
    await expect(await inText(canvas, "New in Expenses")).toBeVisible();
    await waitFor(() => expect(buttonsNow(loaded)).toEqual([buttonOf().attrs]));
  },
});

/** Its menu takes it out, and Ctrl+Z brings it back. */
export const Removed = meta.story({
  ...household(around(anExpense)),
  play: async ({ canvas, loaded }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: "More for the button Add an expense" }),
    );
    await userEvent.click(await body().findByRole("menuitem", { name: "Remove from this Page" }));
    await waitFor(() => expect(buttonsNow(loaded)).toEqual([]));
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(buttonsNow(loaded)).toEqual([anExpense.attrs]));
  },
});

/** In a Template it can be set up, and adds nothing: the row would be a real one. */
export const InATemplate = meta.story({
  ...household(around(anExpense), {
    more: (queryClient) =>
      queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages = []) =>
        pages.map((page) => (page.id === plan.id ? { ...page, template: plan.id } : page)),
      ),
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("It adds rows in the Pages that are made from this Template."),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add an expense" })).toBeDisabled();
  },
});

/** Its Database is in the Trash. Once restored the button is as it was. */
export const ADeletedDatabase = meta.story({
  ...household(around(anExpense), {
    more: (queryClient) => {
      const entry: TrashEntry = {
        kind: "page",
        id: expenses.id,
        at: Date.now() - 86_400_000,
        by: { kind: "person" },
        pages: [expenses, ...rows.map(({ page }) => page)],
      };
      queryClient.setQueryData(trashQuery.queryKey, [entry]);
      queryClient.setQueryData(pagesQuery.queryKey, [plan]);
    },
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("This button's Database, “Expenses”, was deleted."),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Restore" }));
    await expect(await canvas.findByRole("button", { name: "Add an expense" })).toBeVisible();
  },
});

/** An old Version says what it was, and nothing is pressed there. */
export const InAnOldVersion = meta.story({
  ...household(around(anExpense), {
    more: (queryClient, loaded) =>
      seedHistory(queryClient, plan, serverOf(loaded, plan.id), [
        {
          at: new Date("2026-12-12T09:00"),
          content: { title: plan.title, doc: docOf(line(before), buttonOf({ asks: [amount.id] })) },
        },
        {
          at: new Date("2026-12-14T09:00"),
          content: { title: plan.title, doc: around(anExpense) },
        },
      ]),
  }),
  play: async ({ canvas }) => {
    const [bar] = await canvas.findAllByRole("banner");
    await userEvent.click(await within(bar!).findByRole("button", { name: /^More for/ }));
    await userEvent.click(await body().findByRole("menuitem", { name: "History" }));
    const beside = await canvas.findByRole("complementary", { name: "History" });
    const day = await within(beside).findByRole("region", { name: "Sat, 12 Dec" });
    await userEvent.click(within(day).getByRole("button"));
    const version = within(await canvas.findByRole("region", { name: "An old Version" }));
    await expect(
      await version.findByText("Button for new rows “New in Expenses”, asks for Amount"),
    ).toBeVisible();
    await expect(version.getByRole("button", { name: "New in Expenses" })).toBeDisabled();
  },
});

/** What Claude put in, as its chat shows it. */
export const PutInByClaude = meta.story({
  parameters: { layout: "padded" },
  beforeEach: household(docOf(line(before))).beforeEach,
  render: () => (
    <div className="max-w-xl">
      <PageChanges
        id={plan.id}
        title={plan.title}
        changes={[
          { type: "edited", format: pageFormat, passages: [{ before: [], after: [anExpense] }] },
        ]}
      />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("Button for new rows “Add an expense”, asks for Amount, Title"),
    ).toBeVisible();
  },
});

/** On a phone its panel is a sheet, with the keyboard for numbers. */
export const OnAPhone = meta.story({
  ...household(
    around(
      buttonOf({
        label: "Add an expense",
        asks: [amount.id, titleColumn, kind.id, paidOn.id, shared.id],
      }),
    ),
  ),
  globals: phone,
  play: async ({ canvas }) => {
    await press(canvas, "Add an expense");
    const asked = await panel("Add an expense");
    const field = asked.getByRole("textbox", { name: "Amount" });
    await expect(field).toHaveFocus();
    await expect(field).toHaveAttribute("inputmode", "decimal");
  },
});

export const SettingItUpOnAPhone = meta.story({
  ...household(around(anExpense), { held: [...rows, fuel] }),
  globals: phone,
  play: async ({ canvas }) => {
    const settings = await openSetup(canvas, "Add an expense");
    await expect(settings.getByRole("list", { name: "Asks for" })).toBeVisible();
  },
});
