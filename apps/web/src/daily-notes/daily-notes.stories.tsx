import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import {
  caretIn,
  serverOf,
  textOf,
  titleOf,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import { titleIn } from "../../.storybook/database-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { checklist, docOf, line, SamplePageServer } from "../pages/page-samples.ts";
import type { SamplePageServers } from "../pages/page-samples.ts";
import { orpc } from "../rpc/client.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { dailyNotesQuery } from "./daily-notes-query.ts";
import {
  earlier,
  notesDatabase,
  openTodaysNote,
  seedDailyNotes,
  seedNotesInTheTrash,
  today,
} from "./daily-notes-samples.ts";

// "Today" in the frame: the question the first time, the day's note, and what it says
// once their Database is in the Trash. Home with it is in home-page.stories.tsx.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: seeded(seedSidebar),
});

const phone = { viewport: { value: "phone" } };
const itsDay = "Tuesday, 15 December 2026";
const question = "Which Project keeps your daily notes?";
const mainOf = async (canvas: Canvas) => within(await canvas.findByRole("main"));
const sidebarOf = (canvas: Canvas) => within(canvas.getByRole("navigation", { name: "Sidebar" }));
const clientOf = (loaded: Loaded) => loaded.queryClient as QueryClient;

/** The first time: one press on a Project, and today's note is there to write in. */
export const TheQuestion = meta.story({
  ...appAt("/today"),
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByRole("heading", { name: question, level: 1 })).toBeVisible();
    for (const name of ["loom-reimagined", "loom-docs", "dotfiles"]) {
      await expect(main.getByRole("button", { name })).toBeVisible();
    }
    await expect(sidebarOf(canvas).getByRole("link", { name: "Today" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  },
});

export const TheQuestionOnAPhone = meta.story({ ...appAt("/today"), globals: phone });

/** Its answer leads right to today's note, with the caret in its text. */
export const PickingAProject = meta.story({
  ...appAt("/today"),
  play: async ({ canvas, userEvent, loaded }) => {
    const main = await mainOf(canvas);
    await userEvent.click(await main.findByRole("button", { name: "loom-docs" }));
    await expect(await titleOf(canvas)).toHaveValue(itsDay);
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await expect(clientOf(loaded).getQueryData(dailyNotesQuery.queryKey)?.todaysId).toBe(
      today.page.id,
    );
    // It is marked once: at Today, not at its Database in the tree as well.
    const sidebar = sidebarOf(canvas);
    await expect(sidebar.getByRole("link", { name: "Today" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const tree = sidebar.getByRole("list", { name: "Projects" });
    await expect(within(tree).getByRole("link", { name: "Daily notes" })).toBeVisible();
    await expect(tree.querySelector("[aria-current]")).toBeNull();
  },
});

const refuses = fn(async (): Promise<never> => {
  throw new Error("The disk is full.");
});

/** It didn't work: the question stays, and says why. */
export const NotMade = meta.story({
  ...appAt("/today"),
  beforeEach: ({ loaded }) =>
    clientOf(loaded).setMutationDefaults(orpc.dailyNotes.keepIn.mutationKey(), {
      mutationFn: refuses,
    }),
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    await userEvent.click(await main.findByRole("button", { name: "dotfiles" }));
    await expect(await main.findByRole("alert")).toHaveTextContent(
      "Couldn't make the Database: The disk is full.",
    );
    await expect(main.getByRole("button", { name: "dotfiles" })).toBeEnabled();
  },
});

/** Today's note couldn't be made: it says why, and can be tried again. */
const notOpened = {
  ...appAt("/today"),
  beforeEach: [
    seeded((queryClient) => seedDailyNotes(queryClient)),
    ({ loaded }: { loaded: Loaded }) =>
      clientOf(loaded).setMutationDefaults(orpc.dailyNotes.openToday.mutationKey(), {
        mutationFn: refuses,
      }),
  ],
};
export const NotOpened = meta.story({
  ...notOpened,
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByText("The disk is full.")).toBeVisible();
    await expect(main.getByRole("button", { name: "Try again" })).toBeVisible();
  },
});
export const TryingAgain = meta.story({
  ...notOpened,
  play: async ({ canvas, loaded, userEvent }) => {
    const main = await mainOf(canvas);
    const again = await main.findByRole("button", { name: "Try again" });
    clientOf(loaded).setMutationDefaults(orpc.dailyNotes.openToday.mutationKey(), {
      mutationFn: async () => openTodaysNote(clientOf(loaded)),
    });
    await userEvent.click(again);
    await expect(await titleOf(canvas)).toHaveValue(itsDay);
  },
});

/** A new one: its day is its title, and the text waits for the first word. */
export const New = meta.story({
  ...appAt(`/pages/${today.page.id}`),
  beforeEach: seeded((queryClient) => seedDailyNotes(queryClient, [today, ...earlier])),
  play: async ({ canvas }) => {
    await expect(await titleOf(canvas)).toHaveValue(itsDay);
    const properties = await canvas.findByRole("button", { name: /^Day of|^Day: / });
    await expect(properties).toHaveTextContent("Today");
  },
});

const written = docOf(
  line("Rain until noon, so the fence has to wait."),
  checklist(["Call about the boiler", true], ["Hand over the keys", false]),
  line("14:05 Ask the landlord whether the cellar comes with the flat."),
);
const writtenIn = {
  ...appAt(`/pages/${today.page.id}`),
  beforeEach: ({ loaded }: { loaded: Loaded }) => {
    (loaded.pageServers as SamplePageServers).put(
      today.page.id,
      new SamplePageServer(itsDay, written),
    );
    seedDailyNotes(clientOf(loaded), [today, ...earlier]);
  },
};
export const WrittenIn = meta.story({
  ...writtenIn,
  play: async ({ canvas, loaded }) => {
    await expect(await textOf(canvas)).toHaveTextContent("Rain until noon");
    await expect(serverOf(loaded, today.page.id).title).toBe(itsDay);
  },
});
export const WrittenInOnAPhone = meta.story({ ...writtenIn, globals: phone });

/** A quick note comes while the person is in the last line: both are lines of their own, and the caret stays at its words. */
export const AQuickNoteComesMeanwhile = meta.story({
  ...writtenIn,
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    const server = serverOf(loaded, today.page.id);
    const last = within(text).getByText(/^14:05/);
    caretIn(last, last.textContent.length);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(server.text).toMatch(/flat\.\n$/));
    // Its words are still on their way as the note comes.
    server.reachable = false;
    await userEvent.keyboard("Mi");
    server.noteElsewhere("14:07 And the bike cellar");
    await expect(await within(text).findByText("14:07 And the bike cellar")).toBeVisible();
    await userEvent.keyboard("lk");
    server.reachable = true;
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(server.text).toMatch(/Milk\n$/));
    server.noteElsewhere("14:09 Who has the spare key?");
    await userEvent.keyboard("Eggs");
    const lines = ["14:07 And the bike cellar", "Milk", "14:09 Who has the spare key?", "Eggs"];
    await waitFor(() => expect(server.text.split("\n").slice(-4)).toEqual(lines));
    await expect([...text.children].slice(-4).map(({ textContent }) => textContent)).toEqual(lines);
  },
});

/** Their Database, the newest first. New opens today's note there, and makes no other. */
export const TheirDatabase = meta.story({
  ...appAt(`/pages/${notesDatabase.id}`),
  beforeEach: seeded((queryClient) => seedDailyNotes(queryClient, [today, ...earlier])),
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    await waitFor(() =>
      expect(main.getAllByRole("rowheader").map(titleIn)).toEqual([
        itsDay,
        ...earlier.map(({ page }) => page.title),
      ]),
    );
    await userEvent.click(main.getByRole("button", { name: "New row" }));
    // The Database stays until the note can be drawn.
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(itsDay));
  },
});

/** Their Database was deleted: Today says so, with the way back. */
export const TheDatabaseInTheTrash = meta.story({
  ...appAt("/today"),
  beforeEach: seeded(seedNotesInTheTrash),
  play: async ({ canvas }) => {
    const main = await mainOf(canvas);
    await expect(await main.findByRole("heading", { name: "Daily notes", level: 1 })).toBeVisible();
    await expect(main.getByText(/In the Trash since .*, with 4 rows\./)).toBeVisible();
    await expect(main.getByRole("button", { name: "Restore" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Pick another Project" })).toBeVisible();
  },
});
export const TheDatabaseInTheTrashOnAPhone = meta.story({
  ...appAt("/today"),
  beforeEach: seeded(seedNotesInTheTrash),
  globals: phone,
});

/** Once it is back, today's note opens. */
export const RestoringTheDatabase = meta.story({
  ...appAt("/today"),
  beforeEach: seeded(seedNotesInTheTrash),
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    await userEvent.click(await main.findByRole("button", { name: "Restore" }));
    await expect(await titleOf(canvas)).toHaveValue(itsDay);
  },
});

/** Another Project instead: the question again, with a way back to the first one. */
export const PickingAnotherProject = meta.story({
  ...appAt("/today"),
  beforeEach: seeded(seedNotesInTheTrash),
  play: async ({ canvas, userEvent }) => {
    const main = await mainOf(canvas);
    const another = { name: "Pick another Project" };
    await userEvent.click(await main.findByRole("button", another));
    await userEvent.click(main.getByRole("button", { name: "Cancel" }));
    await userEvent.click(main.getByRole("button", another));
    await expect(main.getByRole("heading", { name: question })).toBeVisible();
    await expect(main.getByText("Your notes so far stay in the Trash.")).toBeVisible();
  },
});

/** Without a Project there is nowhere to keep them, and Home asks for the first one. */
export const WithoutAProject = meta.story({
  ...appAt("/today"),
  beforeEach: seeded((queryClient) => queryClient.setQueryData(projectsQuery.queryKey, [])),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "What is your first Project called?" }),
    ).toBeVisible();
  },
});

export const TheQuestionInGerman = meta.story({
  ...appAt("/today"),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "In welches Projekt kommen deine Tagesnotizen?" }),
    ).toBeVisible();
  },
});
