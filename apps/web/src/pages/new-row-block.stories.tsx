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
  storyDay,
  type SampleRow,
} from "../databases/database-samples.ts";
import { dailyNotesQuery } from "../daily-notes/daily-notes-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { sampleWorkspace } from "../workspaces/workspace-samples.ts";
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

/** In a locked Page it adds rows as ever: only how it is set up, and where it stands, stays. */
export const InALockedPage = meta.story({
  ...household(around(buttonOf({ label: "Add an expense", asks: [] })), {
    more: (queryClient) =>
      queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
        pages?.map((page) => (page.id === plan.id ? { ...page, locked: true } : page)),
      ),
  }),
  play: async ({ canvas, loaded }) => {
    await waitFor(async () =>
      expect(await textOf(canvas)).toHaveAttribute("contenteditable", "false"),
    );
    await press(canvas, "Add an expense");
    await waitFor(() => expect(made(loaded)).toHaveLength(1));
    await expect(
      canvas.queryByRole("button", { name: "More for the button Add an expense" }),
    ).toBeNull();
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
  },
});

/** Undo in the line that says so takes the row back. */
export const TakenBack = meta.story({
  ...household(around(anExpense)),
  play: async ({ canvas, loaded }) => {
    await press(canvas, "Add an expense");
    await panel("Add an expense");
    await userEvent.keyboard("12,50{Enter}Market{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(made(loaded)).toEqual([]));
  },
});

/** Enter passes over a Checkbox, which nobody types in, and a day that is picked. */
export const EnterPassesOverWhatIsPicked = meta.story({
  ...household(
    around(
      buttonOf({ label: "Add an expense", asks: [amount.id, shared.id, titleColumn, paidOn.id] }),
    ),
  ),
  play: async ({ canvas, loaded }) => {
    await press(canvas, "Add an expense");
    const asked = await panel("Add an expense");
    await userEvent.click(asked.getByRole("checkbox", { name: "Shared" }));
    await userEvent.click(asked.getByRole("textbox", { name: "Amount" }));
    await userEvent.keyboard("12,50{Enter}");
    await expect(asked.getByRole("textbox", { name: "Title" })).toHaveFocus();
    await userEvent.keyboard("Market{Enter}");
    await waitFor(() =>
      expect(made(loaded)).toEqual([
        ["Market", { [amount.id]: 12.5, [shared.id]: true, [paidOn.id]: storyDay }],
      ]),
    );
  },
});

/** While Loom takes its time Add keeps its width, and nothing can be changed. */
export const BeingAdded = meta.story({
  ...household(around(anExpense), {
    more: (queryClient) =>
      queryClient.setMutationDefaults(orpc.page.create.mutationKey(), {
        mutationFn: () => new Promise(() => {}),
      }),
  }),
  play: async ({ canvas }) => {
    await press(canvas, "Add an expense");
    const asked = await panel("Add an expense");
    const add = asked.getByRole("button", { name: "Add" });
    const { width } = add.getBoundingClientRect();
    await userEvent.keyboard("12,50{Enter}Market{Enter}");
    await waitFor(() => expect(add.querySelector("svg")).not.toBeNull());
    await expect(add).toBeDisabled();
    await expect(add.getBoundingClientRect().width).toBe(width);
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
        mutationFn: () => Promise.reject(new TypeError("Failed to fetch")),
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

const fillUp = household(
  around(buttonOf({ label: "Filled up", asks: [amount.id, kind.id], template: fuel.page.id })),
  { held: [...rows, fuel] },
);

/** Its Template says what kind it is, and that stands in the field. */
export const FromATemplate = meta.story({
  ...fillUp,
  play: async ({ canvas }) => {
    await press(canvas, "Filled up");
    const asked = await panel("Filled up");
    await expect(asked.getByRole("button", { name: "Kind: Fuel" })).toBeVisible();
  },
});

export const AddedFromATemplate = meta.story({
  ...fillUp,
  play: async ({ canvas, loaded }) => {
    await press(canvas, "Filled up");
    await panel("Filled up");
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
    await userEvent.type(settings.getByRole("textbox", { name: "Says" }), "Spent");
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

async function askForAButton(canvas: Canvas) {
  const text = await textOf(canvas);
  text.focus();
  document.getSelection()!.collapse(text.lastElementChild, 0);
  await userEvent.keyboard("/button");
}

/** A word of its name finds it in "/". */
export const InTheList = meta.story({
  ...household(docOf(line(before), line(""))),
  play: async ({ canvas }) => {
    await askForAButton(canvas);
    await expect(await screen.findByRole("option", { name: "Button for new rows" })).toBeVisible();
  },
});

/** From "/": which Database, and it is there. */
export const PickedFromTheList = meta.story({
  ...household(docOf(line(before), line(""))),
  play: async ({ canvas, loaded }) => {
    await askForAButton(canvas);
    await userEvent.keyboard("{Enter}");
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

const inTheTrash = household(around(anExpense), {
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
});

/** Its Database is in the Trash. */
export const ADeletedDatabase = meta.story({
  ...inTheTrash,
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("This button's Database, “Expenses”, was deleted."),
    ).toBeVisible();
  },
});

/** Restored there, the button is as it was. */
export const TheDatabaseRestored = meta.story({
  ...inTheTrash,
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Restore" }));
    await expect(await canvas.findByRole("button", { name: "Add an expense" })).toBeVisible();
  },
});

/** Its Database is in a Workspace that is closed, and takes no rows. */
export const InAClosedWorkspace = meta.story({
  ...household(around(anExpense), {
    more: (queryClient) => {
      const workspace = { ...sampleWorkspace, state: "closed" as const };
      queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
      const inIt = { workspaceId: workspace.id };
      queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages = []) =>
        pages.map((page) => (page.id === expenses.id ? { ...page, ...inIt } : page)),
      );
    },
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("The Workspace of its Database is closed, so it takes no new rows."),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add an expense" })).toBeDisabled();
  },
});

/** A day has at most one note, so in their Database it asks for nothing and opens today's. */
export const ForTheDailyNotes = meta.story({
  ...household(around(buttonOf({ label: "Today's note" })), {
    more: (queryClient) =>
      queryClient.setQueryData(dailyNotesQuery.queryKey, {
        databaseId: expenses.id,
        todaysId: rows[0]!.page.id,
      }),
  }),
  play: async ({ canvas }) => {
    const button = await inText(canvas, "Today's note");
    await expect(button).toBeEnabled();
    await expect(button).not.toHaveAttribute("aria-haspopup");
  },
});

/** Esc from the button holds it: all of it is under a blue, as a View is. */
export const HeldByTheKeyboard = meta.story({
  ...household(around(anExpense)),
  play: async ({ canvas, loaded }) => {
    (await inText(canvas, "Add an expense")).focus();
    await userEvent.keyboard("{Escape}");
    const text = await textOf(canvas);
    await expect(text).toHaveFocus();
    const block = text.querySelector(".new-row-block")!;
    await waitFor(() =>
      expect(getComputedStyle(block, "::after").backgroundColor).toMatch(/^rgba\(35, 131, 226/),
    );
    await expect(buttonsNow(loaded)).toEqual([anExpense.attrs]);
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
    await expect(await version.findByText("Asks for Amount")).toBeVisible();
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
      await canvas.findByText("Button for new rows “Add an expense”. Asks for Amount and Title"),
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

/** "Set up" in German, on a phone: the button says which Database gets the row. */
export const SettingItUpInGerman = meta.story({
  ...household(around(buttonOf()), { held: [...rows, fuel] }),
  globals: { language: "de-DE", ...phone },
  play: async ({ canvas }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: "Mehr für den Button Neu in Expenses" }),
    );
    await userEvent.click(await body().findByRole("menuitem", { name: "Einrichten" }));
    const settings = await panel("Button für neue Zeilen");
    await expect(settings.getByRole("textbox", { name: "Beschriftung" })).toBeVisible();
  },
});
