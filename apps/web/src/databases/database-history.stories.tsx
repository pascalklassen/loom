import type { DatabaseSetup, LeftAlone, OpenedVersion, Page, Property } from "@loom/contract";
import { filtersWhere, propertiesOf } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { body, gardenJobs, known, phone, value } from "../../.storybook/database-story.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { appAt } from "../../.storybook/app-at.ts";
import { sampleSessions } from "../chats/chat-samples.ts";
import { seedHistory, type SampleRestore, type SampleVersion } from "../pages/history-samples.ts";
import { docOf, line, SamplePageServer, type SamplePageServers } from "../pages/page-samples.ts";
import {
  buying,
  databasePage,
  fiveToBuy,
  jobs,
  optionIn,
  people,
  picked,
  plans,
  seedDatabase,
  setupOf,
  takes,
  tenTasks,
  tenThatTake,
  type SampleRow,
} from "./database-samples.ts";

// The history of a Database, which says how its Properties and Views were set up, and of
// a row, which says what that held. The day is Tuesday, 15 December 2026.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const claude = { kind: "session", sessionId: sampleSessions[0]!.id } as const;
const nothing = docOf(line(""));

/** The story at a Page of the garden's Database, with this history of it. */
function withHistory(
  {
    page,
    address = "",
    ...garden
  }: Parameters<typeof gardenJobs>[0] & {
    page: Page;
    address?: string;
  },
  versions: SampleVersion[],
  restore: (queryClient: QueryClient) => SampleRestore = () => ({}),
) {
  const story = gardenJobs({ ...garden, at: page });
  return {
    ...story,
    ...appAt(`/pages/${page.id}${address}`),
    beforeEach: (context: { loaded: Loaded }) => {
      const undo = story.beforeEach(context);
      const queryClient = context.loaded.queryClient as QueryClient;
      const { title, doc } = versions.at(-1)!.content;
      const server = new SamplePageServer(title, doc);
      (context.loaded.pageServers as SamplePageServers).put(page.id, server);
      seedHistory(queryClient, page, server, versions, restore(queryClient));
      return undo;
    },
  };
}

// -- a Database's

const { size, state } = picked;
const small = { ...jobs.hours, name: "Takes" };
const start = setupOf([jobs.who, small]);
const [everything] = start.views;
/** The same with other Properties, and these Views beside its first one. */
const having = (properties: Property[], ...views: Parameters<typeof setupOf>[1] & object) =>
  setupOf(properties, [{ name: "Table", shown: properties.map(({ id }) => id) }, ...views]);
const open = {
  name: "Still to do",
  filters: [{ property: state.id, test: "not", value: "done" } as const],
  shown: [state.id, size.id],
};
const mid = having([jobs.who, small, size, state], open);
const linked: Property = { ...picked.plans, id: "with", name: "With", linksTo: people.id };
const euros: Property = { ...jobs.hours, name: "Costs", look: "euro", decimals: 0 };
const late: DatabaseSetup = having([jobs.who, euros, { ...size, type: "tags" }, state, linked], {
  ...open,
  name: "Open",
  filters: [...open.filters, { property: jobs.who.id, test: "filled" }],
  sorts: [{ property: euros.id, down: true }],
  shown: [state.id, euros.id],
});
const wide: DatabaseSetup = {
  ...late,
  views: late.views.map((each) =>
    each.id === everything!.id ? { ...each, widths: { title: 320 } } : each,
  ),
};
const without: DatabaseSetup = {
  properties: wide.properties.map((each) =>
    each.id === jobs.who.id ? { ...each, deleted: true } : each,
  ),
  views: wide.views.slice(0, 1),
};

const { title } = databasePage;
const said = (setup: DatabaseSetup) => ({ title, doc: nothing, setup });
const setups: SampleVersion[] = [
  { at: at(9, 18, 40), content: said(start) },
  { at: at(11, 9, 5), by: claude, content: said(mid) },
  { at: at(14, 16, 10), content: said(late) },
  { at: at(14, 21, 30), content: said(wide) },
  { at: at(15, 8, 15), content: said(without) },
];
/** Size takes several since, so each row's one is in a list. */
const rowsSince = tenTasks.map(({ page, values: { [size.id]: one, ...others } }) => ({
  page,
  values: one ? { ...others, [size.id]: [one as string] } : others,
}));
const atSetups = (address = "", restore?: (queryClient: QueryClient) => SampleRestore) =>
  withHistory(
    {
      page: databasePage,
      address,
      rows: rowsSince,
      properties: without.properties,
      views: [{ name: "Table" }],
      others: [people],
    },
    setups,
    restore,
  );
const oldVersion = (canvas: Canvas) => canvas.findByRole("region", { name: "An old Version" });
/** The words of each row of a table, those that went or came by their marks. */
const rowsIn = (version: HTMLElement, name: string) =>
  within(within(version).getByRole("table", { name }))
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      [...row.children].map((each) => (each as HTMLElement).innerText.replaceAll(/\s+/g, " ")),
    );
const changed = (version: HTMLElement, tag: "ins" | "del") =>
  [...version.querySelectorAll(tag)].map((each) => each.textContent);
const restoreIt = async (version: HTMLElement) =>
  within(version).findByRole("button", { name: "Restore this Version" });
const linesIn = (list: HTMLElement) =>
  within(list)
    .getAllByRole("button", { name: /You|Claude/ })
    .map((each) => each.innerText.split("\n").slice(1));

/** Each Version says what it changed, by whom: the first of it when that is a lot. */
export const AHistoryOfSetups = meta.story({
  ...atSetups("?history=all"),
  play: async ({ canvas }) => {
    const list = await canvas.findByRole("complementary", { name: "History" });
    await waitFor(() =>
      expect(linesIn(list)).toEqual([
        ["You, as it is now", "Deleted Who", "Deleted the View “Open”"],
        ["You", "Changed how wide the columns of “Table” are"],
        ["You", "Renamed Takes to Costs", "Changed how Costs looks", "and 6 more changes"],
        ["Claude", "Added Size", "Added State", "Added the View “Still to do”"],
        ["You"],
      ]),
    );
  },
});

/** The same on a phone, where the list covers the rows. */
export const AHistoryOfSetupsOnAPhone = meta.story({
  ...atSetups("?history=all"),
  globals: phone,
  play: async ({ canvas }) => {
    const list = await canvas.findByRole("complementary", { name: "History" });
    await waitFor(() => expect(list).toHaveTextContent("and 6 more changes"));
    await expect(list.scrollWidth).toBe(list.clientWidth);
  },
});

/** How it was set up: what changed in words, then every Property and View, with what came and went. */
export const ASetupThen = meta.story({
  ...atSetups("?history=3"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    const list = await within(version).findByRole("list", { name: "What changed" });
    await expect(list.innerText.split("\n")).toEqual([
      "Renamed Takes to Costs",
      "Changed how Costs looks",
      "Changed Size to Tags",
      "Added With",
      "Renamed the View “Still to do” to “Open”",
      "Changed the filter of “Open”",
      "Changed the sorting of “Open”",
      "Changed which Properties “Open” shows",
    ]);
    await expect(rowsIn(version, "Properties then")).toEqual([
      ["Who", "Text", ""],
      ["TakesCosts", "Number", "Euro, no decimals"],
      ["Size", "ChoiceTags", "Small, Half a day, A weekend"],
      [
        "State",
        "Status",
        "To do: Not started, Waiting for parts; In progress: Under way; Done: Done, Given up",
      ],
      ["With", "Pages", "Pages from People"],
    ]);
    await expect(changed(version, "ins")).toEqual(
      expect.arrayContaining(["Costs", "Tags", "With", "Euro, no decimals"]),
    );
    await expect(version).toHaveTextContent("They stay as they are today.");
  },
});

/** The same on a phone. */
export const ASetupThenOnAPhone = meta.story({
  ...atSetups("?history=3"),
  globals: phone,
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByRole("table", { name: "Views then" });
    await expect(version.scrollWidth).toBe(version.clientWidth);
  },
});

/** What went stands where it was, struck through. */
export const APropertyAndAViewGone = meta.story({
  ...atSetups("?history=5"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByRole("table", { name: "Views then" });
    await expect(changed(version, "del")).toEqual(expect.arrayContaining(["Who", "Text", "Open"]));
    await expect(changed(version, "ins")).toEqual([]);
  },
});

const boarded: DatabaseSetup = {
  ...late,
  views: late.views.map((each) =>
    each.name === "Open" ? { ...each, layout: "board", by: state.id } : each,
  ),
};
/** A View that became a board says so, and which values are its columns. */
export const ABoardThen = meta.story({
  ...withHistory(
    {
      page: databasePage,
      address: "?history=2",
      rows: tenTasks,
      properties: late.properties,
      views: boarded.views,
      others: [people],
    },
    [
      { at: at(14, 16, 10), content: said(late) },
      { at: at(14, 21, 30), content: said(boarded) },
    ],
  ),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    const list = await within(version).findByRole("list", { name: "What changed" });
    await expect(list.innerText.split("\n")).toEqual([
      "Made “Open” a board",
      "“Open” takes its columns from State",
    ]);
    const views = within(version).getByRole("table", { name: "Views then" });
    await expect(views).toHaveTextContent("Board by State");
    await expect(within(views).getAllByText("Layout")).toHaveLength(1);
  },
});

const { price, amount, total, dear } = buying;
const cost: Property = { ...price, name: "Costs" };
const halved: Property = { ...total, formula: `${total.formula!}/2` };
/** A Formula says its line by the names of then, and counts in a View as what it gives. */
export const AFormulaThen = meta.story({
  ...withHistory(
    { page: databasePage, address: "?history=2", rows: fiveToBuy, properties: [cost, amount] },
    [
      { at: at(14, 9), content: said(setupOf([price, amount, total])) },
      {
        at: at(15, 9),
        by: claude,
        content: said(
          having([cost, amount, halved, dear], {
            name: "Dear ones",
            filters: [{ property: dear.id, test: "ticked" }],
            sorts: [{ property: total.id, down: true }],
          }),
        ),
      },
    ],
  ),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    const list = await within(version).findByRole("list", { name: "What changed" });
    await expect(list).toHaveTextContent("Changed the Formula of Total");
    await expect(rowsIn(version, "Properties then").slice(2)).toEqual([
      ["Total", "Formula", "[PriceCosts]*[Amount]/2, Euro"],
      ["Dear", "Formula", "[Total]>30"],
    ]);
    await expect(within(version).getByRole("table", { name: "Views then" })).toHaveTextContent(
      "Dear is checked",
    );
  },
});

/** On a phone the long words over it wrap, and Close stays beside them. */
export const AFormulaThenOnAPhone = meta.story({
  ...AFormulaThen.input,
  globals: phone,
  play: async ({ canvas }) => {
    const version = within(await oldVersion(canvas));
    const close = version.getByRole("button", { name: "Back to now" });
    const words = await version.findByText(/, as it is now/);
    await expect(close.getBoundingClientRect().left).toBeGreaterThan(
      words.getBoundingClientRect().right,
    );
  },
});

/** Restored from there, the Formula is the old one again, and gives what it gave. */
export const AFormulaRestored = meta.story({
  ...withHistory(
    {
      page: databasePage,
      address: "?history=1",
      rows: fiveToBuy,
      properties: [price, amount, halved],
    },
    [
      { at: at(14, 9), content: said(setupOf([price, amount, total])) },
      { at: at(15, 9), by: claude, content: said(setupOf([price, amount, halved])) },
    ],
    (queryClient) => ({
      after: ({ setup }) => seedDatabase(queryClient, databasePage.id, setup!, fiveToBuy),
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    const version = await oldVersion(canvas);
    await within(version).findByRole("table", { name: "Properties then" });
    await expect(rowsIn(version, "Properties then")[2]).toEqual([
      "Total",
      "Formula",
      "[Price]*[Amount], Euro",
    ]);
    await userEvent.click(await restoreIt(version));
    await body().findByText(/^Restored the Version of .*09:00\.$/);
    // Beside the history the table stays one.
    await expect(await canvas.findByRole("row", { name: /Gravel/ })).toHaveTextContent("168,00 €");
  },
});

/** The first Version: nothing was before it, so nothing is marked. */
export const TheFirstSetup = meta.story({
  ...atSetups("?history=1"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByRole("table", { name: "Views then" });
    await expect(within(version).queryByRole("list", { name: "What changed" })).toBeNull();
    await expect([...changed(version, "ins"), ...changed(version, "del")]).toEqual([]);
  },
});

/** A width is no line of the list, unless it is all there was; opened, a Version has it too. */
export const AWidthBesideOthers = meta.story({
  ...withHistory(
    { page: databasePage, address: "?history=2", rows: tenTasks, properties: wide.properties },
    [setups[1]!, { at: at(15, 8, 15), content: said(wide) }],
  ),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    const list = await within(version).findByRole("list", { name: "What changed" });
    await expect(list).toHaveTextContent("Renamed Takes to Costs");
    await expect(list).toHaveTextContent("Changed how wide the columns of “Table” are");
  },
});

/** One before it had any. */
export const BeforeItHadProperties = meta.story({
  ...withHistory(
    { page: databasePage, address: "?history=1", rows: tenTasks, properties: start.properties },
    [{ at: at(8, 17, 5), content: said(setupOf([])) }, setups[0]!],
  ),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByText("It had no Properties yet.");
  },
});

/** One that Loom made itself. */
export const ASetupByLoom = meta.story({
  ...withHistory(
    { page: databasePage, address: "?history=all", rows: tenTasks, properties: mid.properties },
    [setups[0]!, { at: at(15, 7, 30), by: { kind: "loom" }, content: said(mid) }],
  ),
  play: async ({ canvas }) => {
    const list = await canvas.findByRole("complementary", { name: "History" });
    const loom = await within(list).findByRole("button", { name: /Loom/ });
    await expect(loom).toHaveTextContent("Added State");
    await expect(within(list).queryByRole("link")).toBeNull();
  },
});

/** Restored: the Database is set up like that again, and a line says so and offers Undo. */
export const ARestoredSetup = meta.story({
  ...atSetups("?history=2", (queryClient) => ({
    after: ({ setup }) => seedDatabase(queryClient, databasePage.id, setup!, rowsSince),
  })),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await restoreIt(await oldVersion(canvas)));
    await body().findByText("Restored the Version of Fri, 11 Dec, 09:05.");
    await waitFor(() => expect(body().getByRole("button", { name: "Undo" })).toBeVisible());
    await expect(canvas.queryByRole("region", { name: "An old Version" })).toBeNull();
    await expect(propertiesOf(known(loaded).setup).map(({ name }) => name)).toEqual([
      "Who",
      "Takes",
      "Size",
      "State",
    ]);
    await expect(await canvas.findByRole("tab", { name: "Still to do" })).toBeVisible();
  },
});

const { who } = jobs;
/** What there is of that Version once Who is gone for good. */
const withoutWho: DatabaseSetup = {
  properties: without.properties.filter(({ id }) => id !== who.id),
  views: late.views.map((each) => ({
    ...each,
    filters: filtersWhere(each.filters, ({ property }) => property !== who.id),
    shown: each.shown.filter((id) => id !== who.id),
  })),
};

/** Some of it can't be again: a line names that. */
export const NotAllOfItIsBack = meta.story({
  ...atSetups("?history=3", (queryClient) => ({
    left: [{ what: "property", property: "Who" }],
    becomes: said(withoutWho),
    after: ({ setup }) => seedDatabase(queryClient, databasePage.id, setup!, rowsSince),
  })),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await restoreIt(await oldVersion(canvas)));
    await body().findByText("Not brought back: the Property Who.");
  },
});

/** From before it was a Database, which it stays for what is in it. */
export const ItStaysADatabase = meta.story({
  ...withHistory(
    { page: databasePage, address: "?history=1", rows: tenTasks, properties: start.properties },
    [
      { at: at(8, 17, 5), content: { title: "Jobs", doc: docOf(line("Fence, compost, shed.")) } },
      setups[0]!,
    ],
    () => ({
      left: [{ what: "database" }, { what: "text", words: "" }],
      becomes: { ...said(start), title: "Jobs" },
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await restoreIt(await oldVersion(canvas)));
    await body().findByText(
      "It stays a Database, since it has Properties. Not brought back: its text.",
    );
    await expect(await canvas.findByRole("tab", { name: "Table" })).toBeVisible();
  },
});

const wasNumber: Property = { ...takes, type: "number" };
/** The same with a status that came later. */
const review = "0a000000-0000-4000-8000-000000001399";
const reviewed: Property = {
  ...state,
  options: [
    ...state.options!,
    { id: review, position: 5, name: "In review", part: "doing", deleted: false },
  ],
};
/** Each with its state too, the last of them with the one that came later. */
const tasksThatTake: SampleRow[] = tenThatTake.map(({ page, values: others }, index) => ({
  page,
  values: {
    ...others,
    [state.id]: index === 9 ? review : tenTasks[index]!.values[state.id]!,
  },
}));
const values = {
  propertyId: takes.id,
  property: "Takes",
  type: "number",
  values: 9,
  misfits: 2,
  examples: ["a morning", "two hours"],
} as const;
const asking = (several = false) => {
  const now = [jobs.who, takes, ...(several ? [reviewed] : [])];
  const before = [jobs.who, wasNumber, ...(several ? [state] : [])];
  const rows = several ? tasksThatTake : tenThatTake;
  return withHistory(
    { page: databasePage, address: "?history=1", rows, properties: now },
    [
      { at: at(9, 18, 40), content: said(setupOf(before)) },
      { at: at(14, 16, 10), content: said(setupOf(now)) },
    ],
    (queryClient) => ({
      asks: [
        { ...values, examples: [...values.examples] },
        ...(several
          ? [
              {
                propertyId: state.id,
                property: "State",
                type: "status" as const,
                values: 10,
                misfits: 1,
                examples: ["In review"],
              },
            ]
          : []),
      ],
      after: ({ setup }) =>
        seedDatabase(
          queryClient,
          databasePage.id,
          setup!,
          rows.map(({ page, values: { [takes.id]: held, ...others } }) => ({
            page,
            values: Number(held) ? { ...others, [takes.id]: Number(held) } : others,
          })),
        ),
    }),
  );
};
const startOf = (each: Element) => {
  const { left } = each.getBoundingClientRect();
  return left + Number.parseFloat(getComputedStyle(each).paddingLeft);
};
const endOf = (each: Element) => {
  const { right } = each.getBoundingClientRect();
  return right - Number.parseFloat(getComputedStyle(each).paddingRight);
};
/** Under the bar, its words start where the bar's do, and its buttons end where the bar's end. */
async function expectInLine(version: HTMLElement, question: HTMLElement) {
  const bar = question.parentElement!.previousElementSibling!;
  const words = question.firstElementChild!;
  await expect(startOf(words)).toBe(startOf(bar.querySelector("p")!));
  await expect(endOf(question)).toBe(endOf(bar));
  // All of it is in sight, though what stood on the Page goes on under the history.
  await expect(bar.getBoundingClientRect().right).toBeLessThanOrEqual(
    version.getBoundingClientRect().left + version.clientWidth,
  );
}

/** Values that don't fit are asked for first; Cancel leaves all as it is. */
export const ValuesThatDontFit = meta.story({
  ...asking(),
  play: async ({ canvas, userEvent, loaded }) => {
    const version = await oldVersion(canvas);
    const button = await restoreIt(version);
    const ask = async () => {
      await userEvent.click(button);
      const question = await canvas.findByRole("group", { name: "Restore this Version?" });
      await waitFor(() => expect(question).toHaveFocus());
      return question;
    };
    const question = await ask();
    await expect(question).toHaveTextContent(
      "2 of 9 values of Takes don't fit, such as “a morning” or “two hours”. Those will be empty.",
    );
    await expect(question).toHaveTextContent(
      "The Property as it is now goes to the Trash with all its values.",
    );
    await expectInLine(version, question);
    await userEvent.click(within(question).getByRole("button", { name: "Cancel" }));
    await expect(button).toHaveFocus();
    await expect(canvas.queryByRole("group", { name: "Restore this Version?" })).toBeNull();
    await expect(known(loaded).setup.properties[1]!.type).toBe("text");
    await ask();
  },
});

/** Then it is done all the same. */
export const RestoredAnyway = meta.story({
  ...asking(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await restoreIt(await oldVersion(canvas)));
    await userEvent.click(await canvas.findByRole("button", { name: "Restore anyway" }));
    await body().findByText("Restored the Version of Wed, 9 Dec, 18:40.");
    await expect(known(loaded).setup.properties[1]!.type).toBe("number");
    await expect(canvas.queryByRole("group", { name: "Restore this Version?" })).toBeNull();
  },
});

/** Several Properties, on a phone. */
export const ValuesThatDontFitOnAPhone = meta.story({
  ...asking(true),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const version = await oldVersion(canvas);
    await userEvent.click(await restoreIt(version));
    const question = await canvas.findByRole("group", { name: "Restore this Version?" });
    await expect(question).toHaveTextContent(
      "1 of 10 values of State doesn't fit: “In review”. That Task gets another status.",
    );
    await expectInLine(version, question);
  },
});

// -- a row's

const [, fence] = tenTasks as [SampleRow, SampleRow];
const body1 = docOf(line("Two posts lean towards the lane."));
const rowSaid = (held: Record<string, unknown>) => ({
  title: fence.page.title,
  doc: body1,
  values: held as NonNullable<OpenedVersion["content"]["values"]>,
});
const wood: Property = { ...jobs.where, name: "Wood" };
const needs: Property = { ...picked.needs, name: "To bring" };
const then: Property[] = [size, needs, state, picked.plans, jobs.due, wood];
const tag = (name: string) => optionIn(needs, name).id;
const held = {
  [size.id]: optionIn(size, "Half a day").id,
  [needs.id]: [tag("Van")],
  [state.id]: optionIn(state, "Not started").id,
  [picked.plans.id]: [plans.beds.id],
};
const rowHistory: SampleVersion[] = [
  { at: at(9, 18, 40), content: rowSaid(held), properties: then },
  {
    at: at(11, 9, 5),
    by: claude,
    content: rowSaid({
      ...held,
      [size.id]: optionIn(size, "A weekend").id,
      [needs.id]: [tag("Two people"), tag("Van")],
      [state.id]: optionIn(state, "Under way").id,
      [jobs.due.id]: "2026-12-19",
      [wood.id]: "Oak",
      [picked.plans.id]: undefined,
    }),
    properties: then,
  },
  { at: at(15, 8, 15), content: rowSaid(fence.values), properties: [size, picked.needs, state] },
];
const atRow = (
  address: string,
  versions = rowHistory,
  restore?: (queryClient: QueryClient) => SampleRestore,
) =>
  withHistory(
    {
      page: fence.page,
      address,
      rows: tenTasks,
      properties: [size, picked.needs, state],
      others: Object.values(plans),
    },
    versions,
    restore,
  );
const linesOf = (list: HTMLElement) =>
  [...list.children].map((each) => (each as HTMLElement).innerText.split("\n").join(": "));

/** Its first Version marks nothing, and says of a Property that nobody filled in that it was empty. */
export const EmptyInARowsVersion = meta.story({
  ...atRow("?history=1"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByText("To bring");
    await expect(linesOf(version.querySelector("dl")!).slice(-2)).toEqual([
      "Due: Empty",
      "Wood: Empty",
    ]);
  },
});

/** What it held, by the names the Properties had then, with what that Version changed. */
export const ARowsVersion = meta.story({
  ...atRow("?history=2"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByText("To bring");
    const list = version.querySelector("dl")!;
    await expect(linesOf(list)).toEqual([
      "Size: Half a dayA weekend",
      "To bring: Two people, Van",
      "State: Not startedUnder way",
      "Plans: Plan of the beds",
      "Due: 19 Dec 2026",
      "Wood: Oak",
    ]);
    await expect(within(version).getByRole("document", { name: "Text" })).toBeVisible();
  },
});

/** What a Formula gave then is kept nowhere, so it isn't there. */
export const ARowsVersionWithoutFormulas = meta.story({
  ...withHistory(
    {
      page: fiveToBuy[4]!.page,
      address: "?history=1",
      rows: fiveToBuy,
      properties: [price, amount, total, dear],
    },
    [30, 42].map((paid, index) => ({
      at: at(14 + index, 9),
      content: {
        title: "Gravel",
        doc: body1,
        values: { [price.id]: paid, [amount.id]: 4 },
      },
      properties: [price, amount, total, dear],
    })),
  ),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByText("Amount");
    await expect(linesOf(version.querySelector("dl")!)).toEqual([
      "Price: 30,00\u00a0€",
      "Amount: 4",
    ]);
  },
});

/** The same on a phone. */
export const ARowsVersionOnAPhone = meta.story({
  ...atRow("?history=2"),
  globals: phone,
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByText("To bring");
    await expect(version.scrollWidth).toBe(version.clientWidth);
  },
});

const withoutAPlace: LeftAlone[] = [
  { what: "value", property: "Due" },
  { what: "value", property: "Wood" },
];
/** Restored, a line names what has no place any more. */
export const ARowRestored = meta.story({
  ...atRow("?history=2", rowHistory, (queryClient) => ({
    left: withoutAPlace,
    after: ({ values: old = {} }) => {
      const today = [size, picked.needs, state];
      const back = today.map(({ id }) => [id, old[id]!] as const);
      seedDatabase(
        queryClient,
        databasePage.id,
        setupOf(today),
        tenTasks.map((row) => (row === fence ? { ...row, values: Object.fromEntries(back) } : row)),
      );
    },
  })),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await restoreIt(await oldVersion(canvas)));
    await body().findByText("Restored the Version of Fri, 11 Dec, 09:05.");
    await body().findByText("Not brought back: Due and Wood.");
    // Today it needs dry weather too.
    await waitFor(async () =>
      expect(await value(canvas, "Needs of Mend the fence")).toHaveTextContent(
        /^Two people\s*Van$/,
      ),
    );
  },
});

/** None of it has a place any more. */
export const NothingToRestore = meta.story({
  ...atRow("?history=2", rowHistory, () => ({ nothing: true, left: withoutAPlace })),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await restoreIt(await oldVersion(canvas)));
    await body().findByText("There was nothing to restore");
    await body().findByText("Not brought back: Due and Wood.");
    await expect(body().queryByRole("button", { name: "Undo" })).toBeNull();
  },
});

/** Its Database was deleted for good, so nobody knows any more what these were. */
export const ValuesWithoutAName = meta.story({
  ...atRow("?history=1", [{ ...rowHistory[0]!, properties: [] }, rowHistory[2]!]),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByText("4 values of Properties that are gone for good.");
    await expect(version.querySelector("dl")).toBeNull();
  },
});
