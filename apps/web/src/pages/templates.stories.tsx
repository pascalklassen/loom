import type { Page } from "@loom/contract";
import { pageFormat } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt, cornerMore, seeded } from "../../.storybook/app-at.ts";
import {
  body,
  gardenJobs,
  known,
  phone,
  rowTitles,
  table,
  value,
} from "../../.storybook/database-story.ts";
import {
  kept,
  serverOf,
  textOf,
  titleOf,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { AskedOfPages } from "../chats/asked-of-pages.tsx";
import { PageChanges } from "../chats/page-changes.tsx";
import {
  databasePage,
  jobs,
  optionIn,
  picked,
  templates,
  tenRows,
  tenTasks,
  type SampleRow,
} from "../databases/database-samples.ts";
import {
  checklist,
  docOf,
  heading,
  line,
  samplePage,
  SamplePageServer,
  SamplePageServers,
} from "./page-samples.ts";
import { orpc } from "../rpc/client.ts";
import { useRecent } from "../shell/recent-things.ts";
import { step } from "../shell/trail.ts";
import { pagesQuery } from "./pages-query.ts";

// Templates: beside a Database's New, on a Project's page, on an empty Page, and one
// that is open.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

type UserEvent = { click: (at: Element) => Promise<unknown> };

const { pruning, repair } = templates;
const { size, needs, state } = picked;
const properties = [state, size, needs, jobs.who, jobs.due];
const rows: SampleRow[] = tenRows.slice(0, 4).map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
const steps = docOf(
  heading(1, "Before"),
  checklist(["Sharpen the shears", false], ["Look for nests", false]),
  heading(1, "After"),
  line("Where the cut wood goes."),
);

type Garden = Parameters<typeof gardenJobs>[0];
/** The jobs in the garden with their Templates, of which one has a text. */
function withTemplates(more: Garden = {}) {
  const { beforeEach, ...story } = gardenJobs({
    rows,
    properties,
    templates: [pruning, repair],
    ...more,
  });
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      (loaded.pageServers as SamplePageServers).put(
        pruning.page.id,
        new SamplePageServer(
          more.at?.id === pruning.page.id ? more.at.title : pruning.page.title,
          steps,
        ),
      );
      return beforeEach({ loaded });
    },
  };
}

const main = async (canvas: Canvas) => within(await canvas.findByRole("main"));
const panel = async () => {
  const shown = await body().findByRole("dialog", { name: "Templates" });
  await waitFor(() => expect(shown).toBeVisible());
  return within(shown);
};
const openList = async (canvas: Canvas, userEvent: UserEvent) => {
  const page = await main(canvas);
  await userEvent.click(await page.findByRole("button", { name: "Templates" }));
  return panel();
};
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
const linesOf = (list: Canvas) =>
  within(list.getByRole("list", { name: "Templates" }))
    .getAllByRole("listitem")
    .map((each) => each.textContent);

/** Beside New: each Template with its "…", none, and a new one. They are no rows. */
export const BesideNew = meta.story({
  ...withTemplates(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await expect(rowTitles(canvas)).toHaveLength(4);
    const list = await openList(canvas, userEvent);
    await expect(linesOf(list)).toEqual(["🌳Prune a tree", "Repair something", "Empty"]);
    await expect(list.getByRole("button", { name: "New Template" })).toBeVisible();
  },
});

/** Before there is one, the list says how to start all the same. */
export const BesideNewWithoutAny = meta.story({
  ...withTemplates({ templates: [] }),
  play: async ({ canvas, userEvent }) => {
    const list = await openList(canvas, userEvent);
    await expect(linesOf(list)).toEqual(["Empty"]);
  },
});

/** A press on one starts the row: its title is empty with the caret in it, the values are there once it is kept. */
export const ARowFromOne = meta.story({
  ...withTemplates(),
  play: async ({ canvas, userEvent }) => {
    const list = await openList(canvas, userEvent);
    await userEvent.click(list.getByRole("button", { name: /^🌳?Prune a tree$/u }));
    const title = await canvas.findByRole("textbox", { name: "Title" });
    await waitFor(() => expect(title).toHaveFocus());
    await expect(title).toHaveValue("");
    await userEvent.keyboard("The old pear{Enter}");
    await expect(await value(canvas, "Size of The old pear")).toHaveTextContent("Half a day");
    await expect(await value(canvas, "Needs of The old pear")).toHaveTextContent("Ladder");
    await expect(await value(canvas, "Who of The old pear")).toHaveTextContent("Robin");
  },
});

/** The one marked for every new row says so; New alone starts from it, and "Empty" from none. */
export const ForEveryNewRow = meta.story({
  ...withTemplates(),
  play: async ({ canvas, userEvent, loaded }) => {
    const list = await openList(canvas, userEvent);
    await userEvent.click(list.getByRole("button", { name: "More for Repair something" }));
    await userEvent.click(await item("Use for every new row"));
    await waitFor(() =>
      expect(linesOf(list)).toEqual([
        "🌳Prune a tree",
        "Repair somethingFor every new row",
        "Empty",
      ]),
    );
    await expect(known(loaded).setup.everyTemplate).toBe(repair.page.id);
  },
});

/** Where the View asks for something else than the Template has, the View wins. */
export const WhereTheViewAsksForMore = meta.story({
  ...withTemplates({
    every: pruning,
    views: [
      {
        name: "A weekend",
        filters: [
          { property: size.id, test: "is", value: optionIn(size, "A weekend").id },
          { property: needs.id, test: "is", value: optionIn(needs, "Van").id },
        ],
      },
    ],
  }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const page = await main(canvas);
    await userEvent.click(page.getByRole("button", { name: "New row" }));
    await waitFor(() => expect(page.getByRole("textbox", { name: "Title" })).toHaveFocus());
    await userEvent.keyboard("The hedge{Enter}");
    await expect(await value(canvas, "Size of The hedge")).toHaveTextContent("A weekend");
    await expect(await value(canvas, "Needs of The hedge")).toHaveTextContent("Ladder Van");
    await expect(await value(canvas, "Who of The hedge")).toHaveTextContent("Robin");
  },
});

/** A card starts in the column it was asked for in, whatever the Template says of that. */
export const TheColumnWins = meta.story({
  ...withTemplates({
    every: pruning,
    views: [{ name: "By size", layout: "board", by: size.id }],
  }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "New in A weekend" }));
    await waitFor(() => expect(canvas.getByRole("textbox", { name: "Title" })).toHaveFocus());
    await userEvent.keyboard("The hedge{Enter}");
    const column = within(canvas.getByRole("list", { name: /^A weekend/ }));
    await expect(await column.findByRole("link", { name: /The hedge/ })).toBeVisible();
    await expect(known(loaded).rows.at(-1)!.values).toMatchObject({
      [size.id]: optionIn(size, "A weekend").id,
      [needs.id]: [optionIn(needs, "Ladder").id],
    });
  },
});

/** One opens like a Page, with a line on top that says what it is. It has no Status by itself. */
export const Open = meta.story({
  ...withTemplates({ at: pruning.page, every: pruning }),
  play: async ({ canvas, userEvent }) => {
    await expect(
      await canvas.findByText(
        "Template for Jobs in the garden, used for every new row. Pages already made from it stay as they are.",
      ),
    ).toBeVisible();
    await expect(await titleOf(canvas)).toHaveValue("Prune a tree");
    await expect(await textOf(canvas)).toHaveTextContent("Look for nests");
    await expect(await value(canvas, "State of Prune a tree")).toHaveTextContent("Empty");
    await expect(canvas.queryByRole("button", { name: "Start Workspace" })).toBeNull();
    // It is in no list of Pages.
    await expect(useRecent.getState().keys).not.toContain(step.page(pruning.page.id));
    const tree = within(canvas.getByRole("list", { name: "Projects" }));
    await expect(tree.queryByRole("link", { name: "Prune a tree" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "More for Prune a tree" }));
    await expect(await item("Use for every new row Now")).toBeVisible();
    await expect(body().queryByRole("menuitem", { name: "Save as Template" })).toBeNull();
    // The menu lies over the end of the line on top.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body().queryByRole("menu")).toBeNull());
  },
});

/** What each new row fills in is put into the title from a menu, at the caret, or typed. */
export const ValuesInItsTitle = meta.story({
  ...withTemplates({ at: pruning.page }),
  play: async ({ canvas, userEvent }) => {
    const title = await titleOf(canvas);
    await waitFor(() => expect(title).toHaveValue("Prune a tree"));
    title.focus();
    title.setSelectionRange(5, 5);
    await userEvent.click(await canvas.findByRole("button", { name: "Value in title" }));
    await userEvent.click(await item("Size"));
    await expect(title).toHaveValue("Prune {Size} a tree");
    await waitFor(() => expect(title).toHaveFocus());
    await expect(title.selectionStart).toBe("Prune {Size}".length);
    await expect(
      await canvas.findByText("Each new row fills in what stands in { }."),
    ).toBeVisible();
    title.setSelectionRange(title.value.length, title.value.length);
    await userEvent.click(canvas.getByRole("button", { name: "Value in title" }));
    await userEvent.click(await item(`Month of ${jobs.due.name}`));
    await expect(title).toHaveValue(`Prune {Size} a tree {TEXT([${jobs.due.name}],"mmmm yyyy")}`);
    await waitFor(() => expect(body().queryByRole("menu")).toBeNull());
  },
});

const named = { ...pruning, page: { ...pruning.page, title: "Prune {Size}, {Height} in {Month}" } };
/** A name that no Property has stays in the title, and that is said here. */
export const LostInItsTitle = meta.story({
  ...withTemplates({ at: named.page, templates: [named, repair] }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("{Height} stays as it is. There's no Property called “Height”."),
    ).toBeVisible();
    await expect(canvas.getByText(/^\{Month\} stays as it is/)).toBeVisible();
    await expect(canvas.getByText("Each new row fills in what stands in { }.")).toBeVisible();
  },
});

/** What links to a Page is counted without the Templates that do. */
export const LinkingToAPage = meta.story({
  ...withTemplates({
    linked: true,
    templates: [{ ...pruning, page: { ...pruning.page, linksTo: [databasePage.id] } }],
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Linked from 1 Page")).toBeVisible();
  },
});

const minutesId = "9d000000-0000-4000-8000-000000000009";
const [, fence] = rows;
/** A row saved as one: the copy opens, without the Status and the date. */
export const SavedFromARow = meta.story({
  ...withTemplates({ at: fence!.page }),
  play: async ({ canvas, userEvent }) => {
    await expect(await value(canvas, "State of Mend the fence")).toHaveTextContent("Under way");
    await userEvent.click(canvas.getByRole("button", { name: "More for Mend the fence" }));
    await userEvent.click(await item("Save as Template"));
    await expect(
      await canvas.findByText(
        "Template for Jobs in the garden. Pages already made from it stay as they are.",
      ),
    ).toBeVisible();
    const said = await body().findByText("Saved as a Template for Jobs in the garden.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(await value(canvas, "State of Mend the fence")).toHaveTextContent("Empty");
    await expect(await value(canvas, "Due of Mend the fence")).toHaveTextContent("Empty");
    await expect(await value(canvas, "Size of Mend the fence")).toHaveTextContent("A weekend");
  },
});

/** A row without a text offers its Database's, and none of the Project's. */
export const OnAnEmptyRow = meta.story({
  ...withTemplates({
    at: fence!.page,
    others: [samplePage(minutesId, "Minutes", 1, { template: minutesId })],
  }),
  play: async ({ canvas, userEvent }) => {
    const offered = within(await canvas.findByRole("group", { name: "Start from a Template" }));
    await expect(offered.queryByRole("button", { name: "Minutes" })).toBeNull();
    await userEvent.click(offered.getByRole("button", { name: /^🌳?Prune a tree$/u }));
    await expect(await textOf(canvas)).toHaveTextContent("Look for nests");
    // What the row has stays.
    await expect(await titleOf(canvas)).toHaveValue("Mend the fence");
    await expect(await value(canvas, "Size of Mend the fence")).toHaveTextContent("A weekend");
  },
});

// -- a Project's

const id = (last: number) => `9d000000-0000-4000-8000-00000000000${last}`;
const projectTemplate = (number: number, title: string, icon: string | null) =>
  samplePage(id(number), title, number, { icon, template: id(number) });
const release = projectTemplate(1, "Release checklist", "🚀");
const decision = projectTemplate(2, "Decision", null);
const visit = projectTemplate(3, "Notes of a visit to a garden that is far from here", "🌷");
const blank = samplePage(id(8), "", 0);

/** The app at an address, where the Project has these Templates. */
const inTheProject = (address: string, its = [release, decision]) => ({
  ...appAt(address),
  beforeEach: ({ loaded }: { loaded: Loaded }) => {
    (loaded.pageServers as SamplePageServers).put(
      release.id,
      new SamplePageServer(release.title, steps),
    );
    return seeded((queryClient: QueryClient) => {
      const undo = seedSidebar(queryClient);
      queryClient.setQueryData(pagesQuery.queryKey, [
        samplePage(id(7), "Reading list", 9000),
        ...its,
        blank,
      ]);
      return undo;
    })({ loaded });
  },
});

/** On its page, under the Pages, of which they are none. */
export const OfAProject = meta.story({
  ...inTheProject("/projects/loom"),
  play: async ({ canvas }) => {
    const page = await main(canvas);
    await waitFor(() => expect(linesOf(page)).toEqual(["🚀Release checklist", "Decision"]));
    const list = page.getByRole("list", { name: "Templates" });
    list.scrollIntoView({ block: "center" });
    await expect(page.getByRole("button", { name: "New Template" })).toBeVisible();
    const pages = within(page.getByRole("list", { name: "Pages" })).getAllByRole("link");
    await expect(pages.map((each) => each.textContent)).toEqual(["Untitled", "Reading list"]);
  },
});

/** A press makes a Page with its text, an empty title and the caret in that. */
export const APageFromOne = meta.story({
  ...inTheProject("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const list = within(await (await main(canvas)).findByRole("list", { name: "Templates" }));
    await userEvent.click(list.getByRole("button", { name: /^🚀?Release checklist$/u }));
    const title = await titleOf(canvas);
    await waitFor(() => expect(title).toHaveFocus());
    await expect(title).toHaveValue("");
    await expect(await textOf(canvas)).toHaveTextContent("Look for nests");
    await expect(canvas.queryByText(/^Template for/)).toBeNull();
  },
});

/** Before there is one, the Project's "…" makes it, as its page has no list then. */
export const TheFirstOne = meta.story({
  ...inTheProject("/projects/loom", []),
  play: async ({ canvas, userEvent }) => {
    const page = await main(canvas);
    await expect(await page.findByRole("list", { name: "Pages" })).toBeVisible();
    await expect(page.queryByRole("heading", { name: "Templates" })).toBeNull();
    await userEvent.click(await cornerMore(canvas));
    await userEvent.click(await item("New Template"));
    await expect(await canvas.findByText(/^Template for loom-reimagined\./)).toBeVisible();
  },
});

/** A new one opens as an empty Page. It isn't offered Templates itself. */
export const ANewOne = meta.story({
  ...inTheProject("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const page = await main(canvas);
    await userEvent.click(await page.findByRole("button", { name: "New Template" }));
    await expect(
      await canvas.findByText(
        "Template for loom-reimagined. Pages already made from it stay as they are.",
      ),
    ).toBeVisible();
    const title = await titleOf(canvas);
    await waitFor(() => expect(title).toHaveFocus());
    await expect(canvas.queryByText("Start from")).toBeNull();
  },
});

/** An empty Page offers two Templates over the other ways to start. */
export const OnAnEmptyPage = meta.story({
  ...inTheProject(`/pages/${blank.id}`),
  play: async ({ canvas }) => {
    const offered = within(await canvas.findByRole("group", { name: "Start from a Template" }));
    await expect(
      offered.getAllByRole("button").map((each: HTMLElement) => each.textContent),
    ).toEqual(["🚀Release checklist", "Decision"]);
    await expect(canvas.getByRole("button", { name: "Make it a Database" })).toBeVisible();
  },
});

/** A third is in "More". */
export const MoreOnAnEmptyPage = meta.story({
  ...inTheProject(`/pages/${blank.id}`, [release, decision, visit]),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "More Templates" }));
    await waitFor(async () => expect(await item(visit.title)).toBeVisible());
  },
});

/** While the server is at it, no other can be picked, and after a moment it says that it goes on. */
export const Starting = meta.story({
  ...inTheProject(`/pages/${blank.id}`),
  play: async ({ canvas, userEvent, loaded }) => {
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.page.startFrom.mutationKey(), {
      mutationFn: () => new Promise(() => undefined),
    });
    const button = await canvas.findByRole("button", { name: /^🚀?Release checklist$/u });
    await userEvent.click(button);
    await expect(canvas.getByRole("button", { name: "Decision" })).toBeDisabled();
    await waitFor(() => expect(button.querySelector(".animate-spin")).toBeVisible());
  },
});

/** Picked, its text is there, and the caret where there is still something to write: the title. */
export const StartedFromOne = meta.story({
  ...inTheProject(`/pages/${blank.id}`),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^🚀?Release checklist$/u }));
    const text = await textOf(canvas);
    await expect(text).toHaveTextContent("Look for nests");
    // The person asked for it here, so it isn't tinted as what someone else wrote is.
    await expect(text.querySelector("[data-arrived]")).toBeNull();
    await waitFor(async () => expect(await titleOf(canvas)).toHaveFocus());
    await expect(canvas.queryByText("Start from")).toBeNull();
    const said = await body().findByText("Started from the Template “Release checklist”");
    await waitFor(() => expect(said).toBeVisible());
    await userEvent.keyboard("Release 0.9");
    await waitFor(() => expect(serverOf(loaded, blank.id).title).toBe("Release 0.9"));
    await kept(loaded, blank.id, serverOf(loaded, release.id).text);
  },
});

/** A Project's goes to another Project or into a Database, and nowhere else. */
export const MovedElsewhere = meta.story({
  ...inTheProject(`/pages/${release.id}`, [
    release,
    decision,
    samplePage(id(6), "Bugs", 5000, { database: true }),
  ]),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: "More for Release checklist" }),
    );
    await userEvent.click(await item(/^Move to…/));
    const dialog = within(await body().findByRole("dialog"));
    await expect(await dialog.findByRole("option", { name: /^loom-docs/ })).toBeVisible();
    await expect(dialog.getByRole("option", { name: /^Bugs/ })).toBeVisible();
    await expect(dialog.queryByRole("option", { name: /Reading list/ })).toBeNull();
    await expect(dialog.queryByRole("option", { name: /Decision/ })).toBeNull();
  },
});

// -- by Claude

const address = (page: Page) => `/pages/${page.id}`;
/** What Claude made with Templates, as its chat shows it. */
export const MadeByClaude = meta.story({
  parameters: { layout: "padded" },
  beforeEach: withTemplates().beforeEach,
  render: () => (
    <div className="flex max-w-xl flex-col gap-4">
      {[{ from: pruning.page.title }, { template: true as const }].map((how, at) => (
        <PageChanges
          key={at}
          id={at === 0 ? rows[0]!.page.id : repair.page.id}
          title={at === 0 ? rows[0]!.page.title : repair.page.title}
          changes={[
            {
              type: "created",
              in: "loom-reimagined › Jobs in the garden",
              text: [],
              format: pageFormat,
              cut: false,
              ...how,
            },
          ]}
        />
      ))}
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^From the Template/)).toHaveTextContent(
      "From the Template “Prune a tree”",
    );
    await expect(canvas.getByText("A Template")).toBeVisible();
  },
});

/** What it asks before it does, where a rule of the person's own has it ask. */
export const AskedByClaude = meta.story({
  parameters: { layout: "padded" },
  beforeEach: withTemplates().beforeEach,
  render: () => (
    <div className="flex max-w-xl flex-col gap-4">
      <AskedOfPages
        tool="create"
        input={{
          pages: [
            { title: "The old pear", from: address(pruning.page) },
            { title: "Plant a tree", template: true },
            { title: "Rake the leaves", from: null },
          ],
        }}
      />
      <AskedOfPages
        tool="change_database"
        input={{ database: address(databasePage), newRowsFrom: address(repair.page) }}
      />
    </div>
  ),
  play: async ({ canvas }) => {
    for (const words of [
      "From the Template “Prune a tree”",
      "A Template",
      "From no Template",
      "Every new row: from the Template “Repair something”",
    ]) {
      await expect(await canvas.findByText(words)).toBeVisible();
    }
  },
});

// -- on a phone

/** The list is a sheet at the bottom edge. */
export const BesideNewOnAPhone = meta.story({
  ...withTemplates({ every: pruning }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const list = await openList(canvas, userEvent);
    await expect(linesOf(list)[0]).toBe("🌳Prune a treeFor every new row");
  },
});

export const OpenOnAPhone = meta.story({
  ...withTemplates({ at: pruning.page }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^Template for Jobs in the garden/)).toBeVisible();
    await expect(await textOf(canvas)).toHaveTextContent("Look for nests");
  },
});

export const LostInItsTitleOnAPhone = meta.story({
  ...withTemplates({ at: named.page, templates: [named, repair] }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Value in title" })).toBeVisible();
  },
});

export const OfAProjectOnAPhone = meta.story({
  ...inTheProject("/projects/loom", [release, visit]),
  globals: phone,
  play: async ({ canvas }) => {
    const list = await canvas.findByRole("list", { name: "Templates" });
    list.scrollIntoView({ block: "center" });
    await expect(within(list).getByText(visit.title)).toBeVisible();
  },
});

export const OnAnEmptyPageOnAPhone = meta.story({
  ...inTheProject(`/pages/${blank.id}`, [{ ...visit, position: 0 }, release, decision]),
  globals: phone,
  play: async ({ canvas }) => {
    // A long name is cut where the Page ends.
    const long = await canvas.findByRole("button", { name: new RegExp(visit.title) });
    const page = canvas.getByRole("main");
    await expect(long.getBoundingClientRect().right).toBeLessThan(
      page.getBoundingClientRect().right,
    );
    await expect(page.scrollWidth).toBe(page.clientWidth);
    await expect(await canvas.findByRole("button", { name: "More Templates" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Make it a Database" })).toBeVisible();
  },
});

/** The line on top of one in German, on a phone. */
export const OpenInGerman = meta.story({
  ...withTemplates({ at: pruning.page, every: pruning }),
  globals: { language: "de-DE", ...phone },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(
        "Vorlage für Jobs in the garden, gilt für jede neue Zeile. Seiten, die schon daraus entstanden sind, bleiben, wie sie sind.",
      ),
    ).toBeVisible();
  },
});

/** An empty Page in German: a Template to start from, or a Database. */
export const OnAnEmptyPageInGerman = meta.story({
  ...inTheProject(`/pages/${blank.id}`),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("group", { name: "Mit einer Vorlage anfangen" }),
    ).toBeVisible();
  },
});
