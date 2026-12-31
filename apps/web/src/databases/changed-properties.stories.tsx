import type { MovedPage, Page } from "@loom/contract";
import { propertiesOf } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  nameIn,
  names,
  phone,
  rowTitles,
  table,
  value,
  newPage,
  closeOpen,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { jobs, picked, takes, tenRows, tenTasks, tenThatTake } from "./database-samples.ts";

// Changing a Property loses nothing: another type for it, the question where some values
// don't fit, the Trash, a row that moves out, how a number looks, and Ctrl+Z.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

type UserEvent = Parameters<typeof editColumn>[1];

const written = () => gardenJobs({ rows: tenThatTake, properties: [jobs.who, takes] });
const columns = (loaded: Loaded) =>
  propertiesOf(known(loaded).setup).map(({ name, type }) => `${name}: ${type}`);
const inTrash = (loaded: Loaded) =>
  (loaded.queryClient as QueryClient)
    .getQueryData(trashQuery.queryKey)!
    .map((entry) => entry.kind === "property" && `${entry.property.name}: ${entry.values}`);
/** Picks one of a few in the Property's panel. */
async function pick(panel: Canvas, userEvent: UserEvent, label: string, choice: string) {
  await userEvent.click(panel.getByRole("button", { name: new RegExp(`^${label}: `) }));
  await userEvent.click(await body().findByRole("menuitem", { name: choice }));
}
const menuItem = (name: RegExp) => body().findByRole("menuitem", { name });
const fieldsIn = (list: HTMLElement) =>
  within(list)
    .getAllByRole<HTMLInputElement>("textbox")
    .map((field) => field.value);
/** A line goes at once, and doesn't wait for the few seconds it has. */
const isOver = (line: string) =>
  waitFor(() => expect(body().queryByText(line)).toBeNull(), { timeout: 1000 });
const undoLine = () => body().getByRole("button", { name: "Undo", hidden: true });

/** Every value fits: a Text becomes a Choice at once, with one value for each different text. */
export const ATypeThatFits = meta.story({
  ...written(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Who");
    await pick(panel, userEvent, "Type", "Choice");
    await waitFor(() => expect(body().getByText("Changed Who to Choice.")).toBeVisible());
    const list = panel.getByRole("list", { name: "Values" });
    await expect(fieldsIn(list)).toEqual(expect.arrayContaining(["Robin", "Kim", "Kim and Robin"]));
    await expect(columns(loaded)).toEqual(["Who: choice", "Takes: text"]);
    await expect(inTrash(loaded)).toEqual([]);
  },
});

/** The Undo in its line gives the Property its old type again. */
export const ATypeTakenBack = meta.story({
  ...written(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Who");
    await pick(panel, userEvent, "Type", "Choice");
    await body().findByText("Changed Who to Choice.");
    await userEvent.click(undoLine());
    await waitFor(() => expect(columns(loaded)).toEqual(["Who: text", "Takes: text"]));
    await expect(panel.getByRole("button", { name: "Type: Text" })).toBeVisible();
  },
});

/** Some don't: it says how many, with an example, and changes nothing yet. */
export const ATypeThatDoesntFit = meta.story({
  ...written(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Takes");
    await pick(panel, userEvent, "Type", "Number");
    const question = await panel.findByRole("group", { name: "Change to Number?" });
    await expect(question).toHaveTextContent(
      "2 of 9 values don't fit, such as “a morning” or “two hours”. Those will be empty. The old Property goes to the Trash with all its values.",
    );
    await waitFor(() => expect(question).toHaveFocus());
    await expect(columns(loaded)).toEqual(["Who: text", "Takes: text"]);
  },
});

/** Cancel leaves it as it was. */
export const NotAnotherTypeAfterAll = meta.story({
  ...written(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Takes");
    await pick(panel, userEvent, "Type", "Number");
    await userEvent.click(await panel.findByRole("button", { name: "Cancel" }));
    await expect(panel.queryByRole("group", { name: "Change to Number?" })).toBeNull();
    await expect(panel.getByRole("button", { name: "Type: Text" })).toHaveFocus();
    await expect(columns(loaded)).toEqual(["Who: text", "Takes: text"]);
  },
});

/** What fits is a number now, the rest is empty, and the old Property is in the Trash. */
export const AnotherTypeAllTheSame = meta.story({
  ...written(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Takes");
    await pick(panel, userEvent, "Type", "Number");
    await userEvent.click(await panel.findByRole("button", { name: "Change to Number" }));
    await body().findByText("Changed Takes to Number.");
    await waitFor(() => expect(body().getByText("The old one is in the Trash.")).toBeVisible());
    await expect(columns(loaded)).toEqual(["Who: text", "Takes: number"]);
    await expect(inTrash(loaded)).toEqual(["Takes (Text): 9"]);
    await userEvent.click(panel.getByRole("button", { name: "Close Property" }));
    await expect(await value(canvas, "Takes of Mend the fence")).toHaveTextContent("6");
    await expect(
      await canvas.findByRole("button", { name: /^Takes of Sharpen the shears: empty$/ }),
    ).toBeInTheDocument();
  },
});

/** The old Property restored: it stands beside the one it was, with all it held. */
export const BothColumns = meta.story({
  ...written(),
  play: async ({ canvas, userEvent, loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    const panel = await editColumn(canvas, userEvent, "Takes");
    await pick(panel, userEvent, "Type", "Number");
    await userEvent.click(await panel.findByRole("button", { name: "Change to Number" }));
    await body().findByText("Changed Takes to Number.");
    await userEvent.click(panel.getByRole("button", { name: "Close Property" }));
    const [old] = queryClient.getQueryData(trashQuery.queryKey)!;
    const { restore } = await import("../trash/deleting.ts");
    await restore(queryClient, old!.id);
    await expect(await nameIn(canvas, "Takes (Text)")).toBeVisible();
    await expect(columns(loaded)).toEqual(["Who: text", "Takes: number", "Takes (Text): text"]);
    await expect(await value(canvas, "Takes \\(Text\\) of Sharpen the shears")).toHaveTextContent(
      "two hours",
    );
    // The line that said it was in the Trash is over, long before its time.
    await isOver("Changed Takes to Number.");
  },
});

const tasks = (properties = [jobs.who, picked.size]) =>
  gardenJobs({
    rows: tenRows.map(({ page, values }, index) => ({
      page,
      values: { ...values, ...tenTasks[index]!.values },
    })),
    properties,
  });

/** A Choice's values are all under To do as a Status, and every row is a Task. */
export const AChoiceAsAStatus = meta.story({
  ...tasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Size");
    await pick(panel, userEvent, "Type", "Status");
    await body().findByText("Changed Size to Status.");
    await waitFor(() => expect(body().getByText("Its 10 rows are Tasks now.")).toBeVisible());
    for (const { values } of known(loaded).rows)
      await expect(values).toHaveProperty(picked.size.id);
    // The last field is the one for another value.
    await expect(fieldsIn(panel.getByRole("list", { name: "To do" }))).toEqual([
      "Small",
      "Half a day",
      "A weekend",
      "",
    ]);
    await expect(panel.getByRole("list", { name: "In progress" })).toBeVisible();
  },
});

/** Pages stay Pages, and a Database has one Status. */
export const TypesItCantHave = meta.story({
  ...tasks([picked.state, picked.size]),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Size");
    await userEvent.click(panel.getByRole("button", { name: "Type: Choice" }));
    await expect(await menuItem(/^Pages/)).toHaveTextContent("PagesOnly for a new Property");
    await expect(await menuItem(/^Pages/)).toHaveAttribute("aria-disabled", "true");
    await expect(await menuItem(/^Status/)).toHaveTextContent("State is one already");
  },
});

/** From its column's menu: gone at once, with Undo. */
export const DeletedProperty = meta.story({
  ...written(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await nameIn(canvas, "Takes"));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await body().findByText("Takes is in the Trash.");
    await expect(within(await names(canvas)).queryByRole("button", { name: "Takes" })).toBeNull();
    await expect(inTrash(loaded)).toEqual(["Takes: 9"]);
    await waitFor(async () => expect(await nameIn(canvas, "Who")).toHaveFocus());
  },
});

/** A View went by it, and would show other rows without a word: the line says so. */
export const DeletedPropertyThatAViewGoesBy = meta.story({
  ...gardenJobs({
    rows: tenThatTake,
    properties: [jobs.who, takes],
    views: [
      { name: "Table" },
      {
        name: "Known",
        filters: [{ property: takes.id, test: "filled" }],
        sorts: [{ property: takes.id, down: false }],
      },
    ],
  }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Takes"));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await body().findByText("Takes is in the Trash.");
    await waitFor(() =>
      expect(
        body().getByText(
          "“Known” is no longer filtered by “Takes is not empty”, and is no longer sorted by Takes.",
        ),
      ).toBeVisible(),
    );
  },
});

/** The Undo in its line. */
export const DeletedPropertyBack = meta.story({
  ...written(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await nameIn(canvas, "Takes"));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await body().findByText("Takes is in the Trash.");
    await userEvent.click(undoLine());
    await expect(await value(canvas, "Takes of Sharpen the shears")).toHaveTextContent("two hours");
    await expect(inTrash(loaded)).toEqual([]);
  },
});

/** From its panel. Without a Status the rows are no longer Tasks, and the line says how many. */
export const DeletedStatus = meta.story({
  ...tasks([jobs.who, picked.state]),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    await userEvent.click(panel.getByRole("button", { name: "Delete" }));
    await body().findByText("State is in the Trash.");
    await waitFor(() => expect(body().getByText("Its 10 rows are no longer Tasks.")).toBeVisible());
    await expect(body().queryByRole("dialog")).toBeNull();
  },
});

/** From the list of all of them, deleting one leads back there. */
export const DeletedFromTheList = meta.story({
  ...written(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Table" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Properties" }));
    const panel = within(await body().findByRole("dialog", { name: "Properties" }));
    await userEvent.click(panel.getByRole("button", { name: "Takes" }));
    const setup = within(await body().findByRole("dialog", { name: "Property" }));
    await userEvent.click(setup.getByRole("button", { name: "Delete" }));
    const list = within(await body().findByRole("dialog", { name: "Properties" }));
    await expect(list.getByRole("button", { name: "Who" })).toBeVisible();
    await expect(list.queryByRole("button", { name: "Takes" })).toBeNull();
  },
});

/** A condition on a Property in the Trash is skipped, and has it back from there. */
export const RestoredFromAFilter = meta.story({
  ...gardenJobs({
    rows: tenThatTake,
    properties: [jobs.who, takes],
    views: [{ name: "Table", filters: [{ property: takes.id, test: "filled" }] }],
  }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await nameIn(canvas, "Takes"));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await waitFor(() => expect(rowTitles(canvas)).toHaveLength(10));
    await userEvent.click(canvas.getByRole("button", { name: "Filter 1" }));
    const panel = within(await body().findByRole("dialog", { name: "Filter" }));
    await expect(panel.getByText("was deleted, so this is skipped")).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Restore Takes" }));
    await expect(await panel.findByRole("button", { name: /^What Takes must be/ })).toBeVisible();
    await waitFor(() => expect(inTrash(loaded)).toEqual([]));
    // The line that said it was deleted is over with its Undo, long before its time.
    await isOver("Takes is in the Trash.");
  },
});

/** Ctrl+Z takes back the last things one by one, and Ctrl+Shift+Z does them again. */
export const TakenBackByTheKeyboard = meta.story({
  ...written(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "Takes of Mend the fence"));
    const field = canvas.getByRole("textbox", { name: "Takes of Mend the fence" });
    await userEvent.type(field, "7{Enter}", { initialSelectionStart: 0, initialSelectionEnd: 1 });
    await userEvent.click(await nameIn(canvas, "Who"));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await body().findByText("Who is in the Trash.");

    await userEvent.keyboard("{Control>}z{/Control}");
    await expect(await nameIn(canvas, "Who")).toBeVisible();
    // The line that offered the same is gone with it.
    await waitFor(() => expect(body().queryByText("Who is in the Trash.")).toBeNull());
    await expect(await value(canvas, "Takes of Mend the fence")).toHaveTextContent("7");
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(async () =>
      expect(await value(canvas, "Takes of Mend the fence")).toHaveTextContent("6"),
    );
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await waitFor(async () =>
      expect(await value(canvas, "Takes of Mend the fence")).toHaveTextContent("7"),
    );
    await expect(columns(loaded)).toEqual(["Who: text", "Takes: text"]);
  },
});

/** A new row and a deleted one are taken back too. */
export const RowsTakenBack = meta.story({
  ...written(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await userEvent.keyboard("Rake the leaves");
    await waitFor(() => expect(rowTitles(canvas)[0]).toBe("Rake the leaves"));
    await closeOpen(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await waitFor(() => expect(rowTitles(canvas)).not.toContain("Mend the fence"));

    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(rowTitles(canvas)).toContain("Mend the fence"));
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(rowTitles(canvas)).not.toContain("Rake the leaves"));
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await waitFor(() => expect(rowTitles(canvas)).toContain("Rake the leaves"));
  },
});

/** In a field Ctrl+Z is the field's own. */
export const TakenBackInAField = meta.story({
  ...written(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Who"));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await body().findByText("Who is in the Trash.");
    await userEvent.click(await value(canvas, "Takes of Mend the fence"));
    await userEvent.keyboard("{Control>}z{/Control}");
    await expect(within(await names(canvas)).queryByRole("button", { name: "Who" })).toBeNull();
    await expect(canvas.getByRole("textbox", { name: "Takes of Mend the fence" })).toHaveFocus();
  },
});

const takenBack = fn(async (asked: { changes: number[] }) => ({ ...asked, left: [] }));
/** Moves the fence out of the Database, into its Project. */
const movingOut = {
  ...written(),
  beforeEach: (context: { loaded: Loaded }) => {
    const queryClient = context.loaded.queryClient as QueryClient;
    takenBack.mockClear();
    queryClient.setMutationDefaults(orpc.database.takeBack.mutationKey(), {
      mutationFn: takenBack,
    });
    queryClient.setMutationDefaults(orpc.page.move.mutationKey(), {
      mutationFn: async ({ pageId }: { pageId: string }): Promise<MovedPage> => {
        const pages: Page[] = queryClient.getQueryData(pagesQuery.queryKey)!;
        const page = pages.find(({ id }) => id === pageId)!;
        return { ...page, left: ["Who", "Takes"], changes: [31] };
      },
    });
    return written().beforeEach(context);
  },
};
async function moveOut(canvas: Canvas, userEvent: UserEvent) {
  await table(canvas);
  await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
  await userEvent.click(await body().findByRole("menuitem", { name: "Move to…" }));
  await userEvent.click(await body().findByRole("option", { name: /^loom-reimagined/ }));
  await body().findByText("“Mend the fence” moved without Who and Takes");
}

/** A row moved out of its Database names what it left behind. */
export const ARowMovedOut = meta.story({
  ...movingOut,
  play: async ({ canvas, userEvent }) => {
    await moveOut(canvas, userEvent);
    const why =
      "There is no such Property where it is now. It has these values again once it is back.";
    await waitFor(() => expect(body().getByText(why)).toBeVisible());
    await expect(rowTitles(canvas)).not.toContain("Mend the fence");
  },
});

/** Its Undo takes the move back, which brings the values along. */
export const ARowMovedBack = meta.story({
  ...movingOut,
  play: async ({ canvas, userEvent }) => {
    await moveOut(canvas, userEvent);
    await userEvent.click(undoLine());
    await waitFor(() => expect(takenBack.mock.calls[0]?.[0]).toEqual({ changes: [31] }));
  },
});

const costs = tenRows.map(({ page }, index) => ({
  page,
  values: {
    [jobs.cost.id]: [0, 48.9, 23.456, 1200][index % 4]!,
    [jobs.hours.id]: [0.25, 1, 0.125, 0.5][index % 4]!,
  },
}));

/** A Number as money and in percent, set up in its panel. */
export const HowANumberLooks = meta.story({
  ...gardenJobs({ rows: costs, properties: [jobs.cost, { ...jobs.hours, name: "Share" }] }),
  play: async ({ canvas, userEvent }) => {
    const share = await editColumn(canvas, userEvent, "Share");
    await pick(share, userEvent, "Looks like", "Percent");
    await userEvent.click(share.getByRole("button", { name: "Close Property" }));
    await expect(await value(canvas, "Share of Order seed potatoes")).toHaveTextContent("12,5 %");
    const panel = await editColumn(canvas, userEvent, "Cost");
    await pick(panel, userEvent, "Looks like", "Euro");
    await waitFor(() => expect(document.body).toHaveTextContent("48,90 €"));
    await pick(panel, userEvent, "Decimals", "None");
    await expect(panel.getByRole("button", { name: "Decimals: None" })).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Close Property" }));
    await expect(await value(canvas, "Cost of Order seed potatoes")).toHaveTextContent("23 €");
  },
});

/** Where numbers are percent, what is typed is one too. */
export const APercentTyped = meta.story({
  ...gardenJobs({
    rows: costs,
    properties: [{ ...jobs.hours, name: "Share", look: "percent" }],
  }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "Share of Mend the fence"));
    const field = canvas.getByRole("textbox", { name: "Share of Mend the fence" });
    await expect(field).toHaveValue("100%");
    await userEvent.clear(field);
    await userEvent.type(field, "15{Enter}");
    await expect(await value(canvas, "Share of Mend the fence")).toHaveTextContent("15 %");
    const fence = tenRows[1]!.page.id;
    await waitFor(() =>
      expect(known(loaded).rows.find(({ page }) => page === fence)?.values[jobs.hours.id]).toBe(
        0.15,
      ),
    );
  },
});

/** On a row's page the same panel stands at the Property's name. */
export const OnARowsPage = meta.story({
  ...gardenJobs({
    rows: tenThatTake,
    properties: [jobs.who, takes],
    at: tenThatTake[1]!.page,
  }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Takes" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await waitFor(() => expect(panel.getByRole("textbox", { name: "Name" })).toHaveFocus());
    await expect(panel.getByRole("button", { name: "Type: Text" })).toBeVisible();
  },
});

/** Deleted there, its line is gone from the row's page, and Ctrl+Z has it back. */
export const TakenBackOnARowsPage = meta.story({
  ...gardenJobs({
    rows: tenThatTake,
    properties: [jobs.who, takes],
    at: tenThatTake[1]!.page,
  }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Takes" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await userEvent.click(panel.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(canvas.queryByRole("button", { name: "Takes" })).toBeNull());
    await userEvent.keyboard("{Control>}z{/Control}");
    await expect(await canvas.findByRole("button", { name: "Takes" })).toBeVisible();
  },
});

/** A new Number goes on to how it looks. */
export const ANewNumber = meta.story({
  ...gardenJobs({ rows: costs, properties: [jobs.cost] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    await userEvent.keyboard("Share");
    await userEvent.click(body().getByRole("button", { name: "Number" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await expect(panel.getByRole("textbox", { name: "Name" })).toHaveValue("Share");
    await pick(panel, userEvent, "Looks like", "Percent");
    await expect(await panel.findByRole("button", { name: "Looks like: Percent" })).toBeVisible();
  },
});

/** On a phone the panel is a sheet, reached from "Properties", and the question fits in it. */
export const TheQuestionOnAPhone = meta.story({
  ...written(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Table" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Properties" }));
    const list = within(await body().findByRole("dialog", { name: "Properties" }));
    await userEvent.click(list.getByRole("button", { name: "Takes" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    // No field opens the keyboard by itself.
    await expect(panel.getByRole("textbox", { name: "Name" })).not.toHaveFocus();
    await pick(panel, userEvent, "Type", "Number");
    await expect(await panel.findByRole("button", { name: "Change to Number" })).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});

/** The line at the top, over the list the person is back at. */
export const DeletedOnAPhone = meta.story({
  ...written(),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Table" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Properties" }));
    const list = within(await body().findByRole("dialog", { name: "Properties" }));
    await userEvent.click(list.getByRole("button", { name: "Takes" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await userEvent.click(panel.getByRole("button", { name: "Delete" }));
    await body().findByText("Takes is in the Trash.");
    await expect(
      within(body().getByRole("dialog", { name: "Properties" })).getByRole("button", {
        name: "Who",
      }),
    ).toBeVisible();
  },
});

/** How a number looks, in the sheet. */
export const ANumbersLookOnAPhone = meta.story({
  ...gardenJobs({
    rows: costs,
    properties: [{ ...jobs.cost, look: "euro", decimals: 0 }],
  }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More for the View Table" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Properties" }));
    const list = within(await body().findByRole("dialog", { name: "Properties" }));
    await userEvent.click(list.getByRole("button", { name: "Cost" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await expect(panel.getByRole("button", { name: "Looks like: Euro" })).toBeVisible();
    await expect(panel.getByRole("textbox", { name: "Name" })).not.toHaveFocus();
  },
});
