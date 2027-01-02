import type { CsvImport, CsvPicks } from "@loom/contract";
import { readCsv } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { cornerMore, seeded } from "../../.storybook/app-at.ts";
import { gardenJobs, phone } from "../../.storybook/database-story.ts";
import preview from "../../.storybook/preview.tsx";
import { databasePage, jobs, tenRows } from "../databases/database-samples.ts";
import { orpc } from "../rpc/client.ts";
import { askToImport, useImport } from "./import-store.ts";

// "Import…" for a Database and for a new one, and each state its dialog reaches, with the
// files as programs write them.

/** One that says all of it by itself, by a German spreadsheet. */
const clear = `Job;Who;Hours;Due;Done;Bed
Sow the broad beans;Kim;1,5;28.02.2027;x;North
Mend the cold frame;Robin;3;14.03.2027;;Greenhouse
Order seed potatoes;Kim;0,25;02.01.2027;x;
Turn the compost;;2;20.03.2027;;South
Paint the shed;Robin;12,5;01.05.2027;;
Wash the pots;Kim;1;07.02.2027;;Greenhouse
`;
/** Every number and every day of it can be read two ways. */
const unclear = `Job,Hours,Due
Dig the pond,"1.250",03/04/2027
Lay the path,"2.500",05/06/2027
`;
/** Amounts that can be read two ways as well. */
const euros = `Job,Cost
Dig the pond,1.250 €
Lay the path,2.500 €
`;
const wrongs = Array.from(
  { length: 7 },
  (_, index) => `Weed bed ${index + 1};${index === 3 ? "soon" : "a while"};1.4.2027`,
);
const misfitting = `Job;Hours;Due
Sow the broad beans;1,5;28.2.2027
${wrongs.join("\n")}
Net the cherries;2;31.6.2027
`;
/** The garden's own jobs, as an export of them would be. */
const again = [
  "Title,Who",
  ...tenRows.map(({ page, values }) => `"${page.title}",${values[jobs.who.id] ?? ""}`),
].join("\n");

const asked = fn();

const fileOf = (text: string, name = "jobs.csv") => new File([text], name, { type: "text/csv" });

/** Loom's server, which remembers these picks for a file, and has made what it is asked to. */
const server = (text = clear, last: CsvPicks | null = null) =>
  seeded((queryClient: QueryClient) => {
    asked.mockReset();
    asked.mockResolvedValue(undefined);
    useImport.setState(useImport.getInitialState(), true);
    queryClient.setQueryData(
      orpc.database.importPicks.queryKey({
        input: { databaseId: databasePage.id, header: readCsv(text).names },
      }),
      last,
    );
    queryClient.setMutationDefaults(orpc.database.import.mutationKey(), {
      mutationFn: async (input: unknown) => {
        await asked(input);
        return { databaseId: databasePage.id, changes: [100, 101] };
      },
    });
    queryClient.setMutationDefaults(orpc.database.takeBack.mutationKey(), {
      mutationFn: async (input: unknown) => {
        asked(input);
        return { changes: [], left: [], trashed: ["3f000000-0000-4000-8000-000000000001"] };
      },
    });
    return () => useImport.setState(useImport.getInitialState(), true);
  });

type Garden = Parameters<typeof gardenJobs>[0];
/** At the Database, with the dialog open and this file picked. */
const withFile = (text: string, { last, ...garden }: Garden & { last?: CsvPicks } = {}) => {
  const at = gardenJobs(garden);
  return {
    ...at,
    beforeEach: [at.beforeEach, server(text, last)],
  };
};

const meta = preview.meta({
  ...gardenJobs(),
  parameters: { ...gardenJobs().parameters, layout: "fullscreen" },
});

type Canvas = ReturnType<typeof within>;
interface Play {
  canvas: Canvas;
  userEvent: {
    click: (on: Element) => Promise<void>;
    keyboard: (keys: string) => Promise<void>;
    upload: (on: HTMLElement, file: File) => Promise<void>;
  };
}

async function dialogNamed(name: RegExp | string = /^Import into/) {
  const dialog = await screen.findByRole("dialog", { name });
  await waitFor(() => expect(dialog).toBeVisible());
  return within(dialog);
}
async function pick({ canvas, userEvent }: Play, file: File) {
  await canvas.findByRole("heading", { name: databasePage.title });
  askToImport({ databaseId: databasePage.id });
  const dialog = await dialogNamed();
  await userEvent.upload(dialog.getByLabelText("Loom file or CSV file"), file);
  return dialog;
}
/** By New, with "From a CSV file…". */
async function newFromAFile({ canvas, userEvent }: Play) {
  await userEvent.click(await canvas.findByRole("button", { name: "New" }));
  (await screen.findByRole("menuitem", { name: "Database" })).focus();
  await userEvent.keyboard("{ArrowRight}");
  await userEvent.click(await screen.findByRole("menuitem", { name: "From a CSV file…" }));
  const dialog = await dialogNamed("New Database from a CSV file");
  await userEvent.upload(dialog.getByLabelText("CSV file"), fileOf(clear, "Jobs_2027.csv"));
  await dialog.findByRole("textbox", { name: "Name" });
  return dialog;
}
const sent = () => asked.mock.calls[0]![0] as CsvImport & { into: unknown; picked: unknown };
const titlesIn = (dialog: Canvas) =>
  dialog.getAllByRole("rowheader").map((each: HTMLElement) => each.textContent);

/** In the "…" of a Database, and only of one. */
export const ItsPlaceInTheMenu = meta.story({
  ...withFile(clear),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await cornerMore(canvas));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Import…" }));
    const dialog = await dialogNamed("Import into “Jobs in the garden”");
    await waitFor(() =>
      expect(dialog.getByRole("button", { name: "Choose a file…" })).toHaveFocus(),
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  },
});

/** All of it goes somewhere, and it says itself how it is meant. */
export const AClearFile = meta.story({
  ...withFile(clear),
  play: async (play) => {
    const dialog = await pick(play, fileOf(clear));
    await dialog.findByText("6 rows come in.");
    await expect(dialog.getByRole("button", { name: "Job goes to: Title" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Hours goes to: Hours" })).toBeVisible();
    // The Database has no such Property, so it goes nowhere until someone says where.
    await play.userEvent.click(dialog.getByRole("button", { name: "Bed goes to: Nowhere" }));
    await play.userEvent.click(await screen.findByRole("menuitem", { name: "A new Property" }));
    await play.userEvent.click(await dialog.findByRole("button", { name: "Type of Bed: Text" }));
    await play.userEvent.click(await screen.findByRole("menuitem", { name: "Choice" }));
    await expect(titlesIn(dialog)).toEqual([
      "Sow the broad beans",
      "Mend the cold frame",
      "Order seed potatoes",
      "Turn the compost",
      "Paint the shed",
    ]);
    await expect(dialog.getByRole("cell", { name: "12,5" })).toBeVisible();
    await expect(dialog.getAllByRole("cell", { name: "Greenhouse" })[0]).toBeVisible();
  },
});

/** It closes the dialog, says so, and one Undo takes back all of it. */
export const Imported = meta.story({
  ...withFile(clear),
  play: async (play) => {
    const dialog = await pick(play, fileOf(clear));
    await play.userEvent.click(await dialog.findByRole("button", { name: "Import 6 rows" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const { columns, rows, into, picked } = sent();
    await expect(into).toMatchObject({ databaseId: databasePage.id });
    await expect(columns).toEqual(
      [jobs.who, jobs.hours, jobs.due, jobs.done].map(({ id }) => ({ property: id })),
    );
    await expect(rows[0]).toEqual({
      title: "Sow the broad beans",
      values: ["Kim", 1.5, "2027-02-28", true],
    });
    await expect(picked).toMatchObject({ header: ["Job", "Who", "Hours", "Due", "Done", "Bed"] });
    await screen.findByText("Imported 6 rows");
    await play.userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(asked).toHaveBeenLastCalledWith({ changes: [100, 101], withPages: true }),
    );
  },
});

/** Loom can't know what 1.250 is, nor which day 03/04 is, and asks before it shows anything. */
export const AFileThatAsks = meta.story({
  ...withFile(unclear),
  play: async (play) => {
    const dialog = await pick(play, fileOf(unclear));
    await dialog.findByText("Loom needs an answer first.");
    await expect(dialog.getByRole("button", { name: "Import 2 rows" })).toBeDisabled();
    await expect(dialog.getByRole("radiogroup", { name: "How much is 1.250?" })).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "3 Apr 2027" })).toBeVisible();
  },
});

/** The answers for euros are written as euros are. */
export const EurosThatAsk = meta.story({
  ...withFile(euros, { properties: [{ ...jobs.cost, look: "euro" }] }),
  play: async (play) => {
    const dialog = await pick(play, fileOf(euros));
    const question = within(
      await dialog.findByRole("radiogroup", { name: "How much is 1.250 €?" }),
    );
    await expect(question.getByRole("radio", { name: "1,25\u00a0€" })).toBeVisible();
    await play.userEvent.click(question.getByRole("radio", { name: "1.250,00\u00a0€" }));
    await expect(await dialog.findByRole("button", { name: "Import 2 rows" })).toBeEnabled();
  },
});

export const Answered = meta.story({
  ...withFile(unclear),
  play: async (play) => {
    const dialog = await pick(play, fileOf(unclear));
    await play.userEvent.click(await dialog.findByRole("radio", { name: "1,25" }));
    await play.userEvent.click(dialog.getByRole("radio", { name: "4 Mar 2027" }));
    await expect(await dialog.findByRole("cell", { name: "1,25" })).toBeVisible();
    // The question stays, to answer it otherwise.
    await play.userEvent.click(dialog.getByRole("radio", { name: "1.250" }));
    await expect(await dialog.findByRole("cell", { name: "1.250" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import 2 rows" })).toBeEnabled();
  },
});

/** Each by its line in the file, and the person says what becomes of them. */
export const ValuesThatDontFit = meta.story({
  ...withFile(misfitting),
  play: async (play) => {
    const dialog = await pick(play, fileOf(misfitting));
    await dialog.findByRole("heading", { name: "8 values don't fit" });
    const list = () => within(dialog.getByRole("list", { name: "Values that don't fit" }));
    await expect(list().getAllByRole("listitem")[0]).toHaveTextContent(
      "Line 3 Hours: “a while”. This isn't a number.",
    );
    await expect(dialog.getByRole("button", { name: "Import 9 rows" })).toBeEnabled();
    await play.userEvent.click(dialog.getByRole("button", { name: "Show 3 more" }));
    await expect(list().getAllByRole("listitem")).toHaveLength(8);
    await play.userEvent.click(dialog.getByRole("radio", { name: "Leave their rows out" }));
    await dialog.findByText("1 row comes in, 8 are left out.");
  },
});

/** The same file once more adds nothing. */
export const AllThereAlready = meta.story({
  ...withFile(again),
  play: async (play) => {
    const dialog = await pick(play, fileOf(again));
    await dialog.findByText("All 10 rows are there already.");
    await expect(dialog.getByRole("button", { name: "Import" })).toBeDisabled();
    // Compared by the title alone one more isn't new either; by nothing every line is.
    await play.userEvent.click(dialog.getByRole("checkbox", { name: "Who" }));
    await play.userEvent.click(dialog.getByRole("checkbox", { name: "Title" }));
    await dialog.findByText("Every line comes in as a new row.");
    await expect(dialog.getByRole("button", { name: "Import 10 rows" })).toBeEnabled();
  },
});

/** What was picked the last time for a file with these columns counts again. */
export const AFileLikeTheLast = meta.story({
  ...withFile(clear, {
    last: { columns: ["title", null, { property: jobs.hours.id }, null, null, null], sameBy: [0] },
  }),
  play: async (play) => {
    const dialog = await pick(play, fileOf(clear));
    await expect(await dialog.findByRole("button", { name: "Who goes to: Nowhere" })).toBeVisible();
    await expect(dialog.getByRole("checkbox", { name: "Job" })).toBeChecked();
    await expect(dialog.getByRole("checkbox", { name: "Hours" })).not.toBeChecked();
  },
});

export const NotACsv = meta.story({
  ...withFile(clear),
  play: async (play) => {
    const zip = new File([new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])], "jobs.csv");
    const dialog = await pick(play, zip);
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      "This is an Excel file or an archive. Save it as CSV first.",
    );
    await expect(dialog.getByRole("button", { name: "Choose another file…" })).toBeVisible();
  },
});

/** A file can be dropped anywhere on the dialog, as after one that wouldn't do. */
export const Dropped = meta.story({
  ...withFile(clear),
  play: async (play) => {
    const dialog = await pick(play, new File([""], "empty.csv"));
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      "There is nothing in this file.",
    );
    const data = new DataTransfer();
    data.items.add(fileOf(clear));
    const drop = { dataTransfer: data, bubbles: true, cancelable: true };
    dialog.getByRole("alert").dispatchEvent(new DragEvent("drop", drop));
    await dialog.findByText("6 rows come in.");
  },
});

/** The server couldn't: the dialog stays, with why, and nothing was made. */
export const CouldntImport = meta.story({
  ...withFile(clear),
  play: async (play) => {
    asked.mockRejectedValue(new TypeError("Failed to fetch"));
    const dialog = await pick(play, fileOf(clear));
    await play.userEvent.click(await dialog.findByRole("button", { name: "Import 6 rows" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("Loom can't be reached.");
    await expect(dialog.getByRole("button", { name: "Import 6 rows" })).toBeEnabled();
  },
});

/** A Database made of a file has a Property for each of its columns, and the file's name. */
export const ANewDatabase = meta.story({
  ...withFile(clear),
  play: async (play) => {
    const dialog = await newFromAFile(play);
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("Jobs 2027");
    await expect(dialog.getByRole("button", { name: "Hours goes to: New: Hours" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Type of Due: Date" })).toBeVisible();
  },
});

export const ANewDatabaseMade = meta.story({
  ...withFile(clear),
  play: async (play) => {
    const dialog = await newFromAFile(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Import 6 rows" }));
    await screen.findByText("They are in a new Database, “Jobs 2027”.");
    await expect(sent().into).toMatchObject({ title: "Jobs 2027", parentId: null });
    await expect(sent().columns[1]).toEqual({ new: { name: "Hours", type: "number" } });
  },
});
export const OnAPhone = meta.story({
  ...withFile(misfitting),
  globals: phone,
  play: async (play) => {
    const dialog = await pick(play, fileOf(misfitting));
    const rows = within(await dialog.findByRole("list", { name: "First rows" }));
    await expect(rows.getAllByRole("listitem")[0]).toHaveTextContent("Sow the broad beans");
    await expect(dialog.getByRole("button", { name: "Import 9 rows" })).toBeVisible();
  },
});
/** In German, with what the file has in its own words, on a phone, where words are widest. */
export const InGermanOnAPhone = meta.story({
  ...withFile(misfitting),
  globals: { ...phone, language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole("heading", { name: databasePage.title });
    askToImport({ databaseId: databasePage.id });
    const dialog = await dialogNamed(/^In „.+“ importieren$/);
    await userEvent.upload(dialog.getByLabelText("Loom-Datei oder CSV-Datei"), fileOf(misfitting));
    await dialog.findByRole("heading", { name: "8 Werte passen nicht" });
    const list = within(dialog.getByRole("list", { name: "Werte, die nicht passen" }));
    await expect(list.getAllByRole("listitem")[0]).toHaveTextContent(
      "Zeile 3 Hours: „a while“. Das ist keine Zahl.",
    );
    await expect(dialog.getByRole("button", { name: "9 Zeilen importieren" })).toBeVisible();
  },
});
