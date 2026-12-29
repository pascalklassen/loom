import type { ProjectAddInput, QuickNote as Note, QuickNoteAnswer } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within, type userEvent as user } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { pasteInto } from "../../.storybook/message-box.ts";
import { titleOf, type Loaded } from "../../.storybook/page-story.ts";
import { pressEsc } from "../../.storybook/press-esc.ts";
import preview from "../../.storybook/preview.tsx";
import { garden as gardenProject, seedSidebar } from "../../.storybook/sidebar-data.ts";
import {
  gardenPhoto,
  sent,
  type SampleAttachmentServer,
} from "../attachments/attachment-samples.ts";
import { quickNoteKey, useComposerStore } from "../chats/composer-store.ts";
import {
  notesDatabase,
  seedDailyNotes,
  seedNotesInTheTrash,
} from "../daily-notes/daily-notes-samples.ts";
import { dailyNotesQuery } from "../daily-notes/daily-notes-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { garden, moving, seedTaskDatabases, writeQuickNote } from "./quick-note-samples.ts";
import { openQuickNote, useQuickNote } from "./quick-note-store.ts";

// The Quick note box over Home, in the frame. The stories' day is Tuesday, 15 December 2026.

type UserEvent = Pick<typeof user, "click">;
const clientOf = (loaded: Loaded) => loaded.queryClient as QueryClient;
/** What the server was sent. */
const write = fn();

const meta = preview.meta({
  ...appAt("/"),
  parameters: { ...appAt("/").parameters, layout: "fullscreen" },
  beforeEach: [
    seeded(seedSidebar),
    seeded((queryClient) => seedDailyNotes(queryClient)),
    seeded((queryClient) => seedTaskDatabases(queryClient)),
    ({ loaded }: { loaded: Loaded }) => {
      const queryClient = clientOf(loaded);
      write.mockReset();
      write.mockImplementation(async (note) => writeQuickNote(queryClient, note));
      queryClient.setMutationDefaults(orpc.quickNote.write.mutationKey(), {
        mutationFn: async (note) => write(note) as Promise<QuickNoteAnswer>,
      });
    },
    () => openQuickNote(),
  ],
});

const phone = { viewport: { value: "phone" } };
const box = async () => within(await screen.findByRole("dialog", { name: "Quick note" }));
const sentNotes = (): Note[] => write.mock.calls.map(([note]) => note as Note);
const words =
  (text: string, files = [] as ReturnType<typeof sent>[]) =>
  () =>
    useComposerStore.setState(({ words: all, chips }) => ({
      words: { ...all, [quickNoteKey]: text },
      chips: {
        ...chips,
        [quickNoteKey]: files.map((file) => ({ kind: "attachment" as const, ...file })),
      },
    }));

/** Nothing to save yet; the field has the focus. */
export const Empty = meta.story({
  play: async () => {
    const at = await box();
    await waitFor(() => expect(at.getByRole("textbox", { name: "Note" })).toHaveFocus());
    await expect(at.getByRole("button", { name: "Save" })).toBeDisabled();
    await expect(at.getByRole("button", { name: "Note", pressed: true })).toBeVisible();
    await expect(at.queryByRole("button", { name: /^Database/ })).toBeNull();
  },
});

/** Without a Database that takes Tasks there is nothing to switch. */
export const WithoutATaskSwitch = meta.story({
  beforeEach: seeded((queryClient) => seedTaskDatabases(queryClient, [])),
  play: async () => {
    const at = await box();
    await expect(at.queryByRole("button", { name: "Task" })).toBeNull();
    await expect(at.queryByRole("button", { name: "Note" })).toBeNull();
  },
});

/** Files are pasted, dropped or picked, and go along. */
export const ANoteWithAPhoto = meta.story({
  play: async ({ userEvent }) => {
    const at = await box();
    const field = await at.findByRole("textbox", { name: "Note" });
    await userEvent.type(field, "The spare key fits the shed:{Enter}https://example.com/keys");
    pasteInto(field, [await gardenPhoto("shed.svg")]);
    await expect(
      within(await at.findByRole("list", { name: "Files" })).getByText("shed.svg"),
    ).toBeVisible();
    await waitFor(() => expect(at.getByRole("button", { name: "Save" })).toBeEnabled());
  },
});

/** It goes with its id and the time it was written, and its file is there. */
export const SavingANoteWithAPhoto = meta.story({
  play: async ({ userEvent, loaded }) => {
    const at = await box();
    const field = await at.findByRole("textbox", { name: "Note" });
    pasteInto(field, [await gardenPhoto("shed.svg")]);
    await at.findByText("shed.svg");
    await userEvent.type(field, "The spare key{Control>}{Enter}{/Control}");
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to today");
    const [note] = sentNotes();
    await expect(note).toMatchObject({
      text: "The spare key",
      files: [{ name: "shed.svg" }],
      task: null,
    });
    await expect(Math.abs(Date.now() - note!.writtenAt)).toBeLessThan(10_000);
    await expect(at.queryByText("shed.svg")).toBeNull();
    const { arrived } = loaded.attachments as SampleAttachmentServer;
    await waitFor(() => expect([...arrived.keys()]).toEqual([note!.files[0]!.id]));
  },
});

/** It is empty again and stays, with the way to what was saved. The next one is another. */
export const Saved = meta.story({
  play: async ({ userEvent }) => {
    const at = await box();
    const field = await at.findByRole("textbox", { name: "Note" });
    await userEvent.type(field, "Ask the landlord about the bike cellar");
    await userEvent.click(at.getByRole("button", { name: "Save" }));
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to today");
    await expect(at.getByRole("button", { name: "Open" })).toBeVisible();
    await expect(field).toHaveValue("");
    await waitFor(() => expect(field).toHaveFocus());
  },
});

export const AnotherAfterIt = meta.story({
  play: async ({ userEvent }) => {
    const at = await box();
    const field = await at.findByRole("textbox", { name: "Note" });
    for (const text of ["One", "Two"]) {
      await userEvent.type(field, `${text}{Control>}{Enter}{/Control}`);
      await waitFor(() => expect(field).toHaveValue(""));
    }
    const [one, two] = sentNotes();
    await expect([one!.text, two!.text]).toEqual(["One", "Two"]);
    await expect(two!.id).not.toBe(one!.id);
    await userEvent.type(field, "T");
    await expect(at.queryByRole("status")).toBeNull();
  },
});

/** Open leads to the day's note. */
export const OpeningIt = meta.story({
  play: async ({ canvas, userEvent }) => {
    const at = await box();
    await userEvent.type(await at.findByRole("textbox"), "One{Control>}{Enter}{/Control}");
    await userEvent.click(await at.findByRole("button", { name: "Open" }));
    await expect(await titleOf(canvas)).toHaveValue("Tuesday, 15 December 2026");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  },
});

/** The first line is its title. It goes where the last one went, on a day that was picked. */
export const ATaskWithADate = meta.story({
  play: async ({ userEvent }) => {
    const at = await box();
    await userEvent.click(await at.findByRole("button", { name: "Task" }));
    await userEvent.type(at.getByRole("textbox", { name: "Task" }), "Hand over the keys");
    await expect(at.getByRole("button", { name: "Database: Moving › Tasks" })).toBeVisible();
    await userEvent.click(at.getByRole("button", { name: "Due date: No date" }));
    const panel = within(await screen.findByRole("dialog", { name: "Due date" }));
    for (const day of ["Today", "Tomorrow", "No date"]) {
      await expect(panel.getByRole("button", { name: day })).toBeVisible();
    }
    await expect(panel.getByRole("button", { name: "Monday, 21 December 2026" })).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Tomorrow" }));
    await expect(await at.findByRole("button", { name: "Due date: Tomorrow" })).toBeVisible();
  },
});

export const SavingATask = meta.story({
  play: async ({ userEvent }) => {
    const at = await box();
    await userEvent.click(await at.findByRole("button", { name: "Task" }));
    useQuickNote.setState({ due: "2026-12-16" });
    const field = at.getByRole("textbox", { name: "Task" });
    await userEvent.type(field, "Hand over the keys{Enter}All four{Control>}{Enter}{/Control}");
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to Tasks");
    // The day was that one's alone; the next is a Task as well.
    await expect(at.getByRole("button", { name: "Due date: No date" })).toBeVisible();
    // Another Database takes the next one; it has no due date.
    await userEvent.click(at.getByRole("button", { name: /^Database/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Jobs before winter/ }));
    await waitFor(() => expect(at.queryByRole("button", { name: /^Due date/ })).toBeNull());
    await userEvent.type(field, "Rake the leaves{Control>}{Enter}{/Control}");
    await expect(await at.findByText("Saved to Jobs before winter")).toBeVisible();
    await expect(sentNotes().map(({ text, task }) => ({ text, task }))).toEqual([
      {
        text: "Hand over the keys\nAll four",
        task: { databaseId: moving.id, due: "2026-12-16" },
      },
      { text: "Rake the leaves", task: { databaseId: garden.id, due: null } },
    ]);
  },
});

/** The first time: one press on a Project, and what was written is saved. */
const firstTime = [
  seeded((queryClient) =>
    queryClient.setQueryData(dailyNotesQuery.queryKey, { databaseId: null, todaysId: null }),
  ),
  words("Ask the landlord about the bike cellar"),
];
const asksFirst = async ({ userEvent }: { userEvent: UserEvent }) => {
  const at = await box();
  await userEvent.click(await at.findByRole("button", { name: "Save" }));
  const question = await at.findByRole("region", { name: "Which Project keeps your daily notes?" });
  await expect(within(question).getByRole("button", { name: "loom-docs" })).toBeVisible();
  await expect(at.getByRole("textbox", { name: "Note" })).toHaveValue(
    "Ask the landlord about the bike cellar",
  );
  return at;
};
export const TheFirstQuestion = meta.story({
  beforeEach: firstTime,
  play: async (story) => void (await asksFirst(story)),
});
export const AnsweringIt = meta.story({
  beforeEach: firstTime,
  play: async (story) => {
    const at = await asksFirst(story);
    await story.userEvent.click(at.getByRole("button", { name: "loom-docs" }));
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to today");
    // The same note, which nobody wrote before.
    const [asked, saved] = sentNotes();
    await expect(saved).toEqual(asked);
    await expect(at.queryByRole("region")).toBeNull();
  },
});

/** Without a Project the question makes the first one, which then keeps them. */
const withoutAProject = [
  ...firstTime,
  seeded((queryClient: QueryClient) => {
    queryClient.setQueryData(projectsQuery.queryKey, []);
    queryClient.setMutationDefaults(orpc.project.add.mutationKey(), {
      mutationFn: async (input: ProjectAddInput) => ({
        ...gardenProject,
        id: "moving",
        name: input.name!,
      }),
    });
  }),
];
export const TheFirstQuestionWithoutAProject = meta.story({
  beforeEach: withoutAProject,
  play: async ({ userEvent }) => {
    const at = await box();
    await userEvent.click(await at.findByRole("button", { name: "Save" }));
    const question = await at.findByRole("region", {
      name: "Which Project keeps your daily notes?",
    });
    const name = within(question).getByRole("textbox", {
      name: "What is your first Project called?",
    });
    await expect(name).toBeVisible();
    await expect(within(question).getByRole("button", { name: "Create Project" })).toBeDisabled();
  },
});
export const TheFirstQuestionWithoutAProjectOnAPhone = meta.story({
  ...TheFirstQuestionWithoutAProject.input,
  globals: phone,
});
export const MakingTheFirstProject = meta.story({
  beforeEach: withoutAProject,
  play: async (story) => {
    await TheFirstQuestionWithoutAProject.input.play!(story);
    const at = await box();
    await story.userEvent.type(
      at.getByRole("textbox", { name: "What is your first Project called?" }),
      "Moving{Enter}",
    );
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to today");
    const [database] = clientOf(story.loaded)
      .getQueryData(pagesQuery.queryKey)!
      .filter(({ title }) => title === notesDatabase.title);
    await expect(sentNotes()).toHaveLength(2);
    await expect(
      clientOf(story.loaded)
        .getQueryData(projectsQuery.queryKey)!
        .map(({ name }) => name),
    ).toEqual(["Moving"]);
    await expect(database).toBeDefined();
  },
});
export const TheFirstProjectNotMade = meta.story({
  beforeEach: [
    ...withoutAProject,
    seeded((queryClient) =>
      queryClient.setMutationDefaults(orpc.project.add.mutationKey(), {
        mutationFn: () => Promise.reject(new TypeError("Failed to fetch")),
      }),
    ),
  ],
  play: async (story) => {
    await TheFirstQuestionWithoutAProject.input.play!(story);
    const at = await box();
    const name = at.getByRole("textbox", { name: "What is your first Project called?" });
    await story.userEvent.type(name, "Moving{Enter}");
    await expect(await at.findByRole("alert")).toHaveTextContent(
      "Couldn't create the Project: Loom can't be reached.",
    );
    await expect(name).toHaveValue("Moving");
  },
});

/** Their Database was deleted: it comes back and the note goes in, or another Project keeps them. */
export const DailyNotesInTheTrash = meta.story({
  beforeEach: [seeded(seedNotesInTheTrash), words("Ask the landlord")],
  play: async ({ userEvent }) => {
    const at = await box();
    write.mockResolvedValueOnce({ outcome: "asks", asks: "daily-notes" });
    await userEvent.click(await at.findByRole("button", { name: "Save" }));
    const says = await at.findByRole("region", { name: "Your daily notes are in the Trash" });
    await expect(within(says).getByRole("button", { name: "Pick another Project" })).toBeVisible();
    await expect(
      within(says).getByRole("button", { name: `Restore “${notesDatabase.title}”` }),
    ).toBeVisible();
    // Restoring them saves it, so that is the one main action now.
    await expect(at.getByRole("button", { name: "Save" })).toHaveAttribute(
      "data-variant",
      "outline",
    );
  },
});

/** A Task needs no daily notes: the question goes, and is there again with Note. */
export const ATaskInstead = meta.story({
  ...DailyNotesInTheTrash.input,
  play: async (story) => {
    await DailyNotesInTheTrash.input.play!(story);
    const at = await box();
    await story.userEvent.click(at.getByRole("button", { name: "Task" }));
    await expect(at.queryByRole("region")).toBeNull();
    await story.userEvent.click(at.getByRole("button", { name: "Note" }));
    await expect(at.getByRole("region")).toBeVisible();
    await story.userEvent.click(at.getByRole("button", { name: "Task" }));
    await story.userEvent.click(at.getByRole("button", { name: "Save" }));
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to Tasks");
  },
});

export const RestoringThem = meta.story({
  ...DailyNotesInTheTrash.input,
  play: async (story) => {
    await DailyNotesInTheTrash.input.play!(story);
    const at = await box();
    await story.userEvent.click(at.getByRole("button", { name: /^Restore/ }));
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to today");
  },
});

/** Another Project instead: the question of the first time, with a way back to the first one. */
export const PickingAnotherProject = meta.story({
  ...DailyNotesInTheTrash.input,
  play: async (story) => {
    await DailyNotesInTheTrash.input.play!(story);
    const { userEvent } = story;
    const at = await box();
    await userEvent.click(at.getByRole("button", { name: "Pick another Project" }));
    await userEvent.click(await at.findByRole("button", { name: "Cancel" }));
    const says = at.getByRole("heading", { name: "Your daily notes are in the Trash" });
    await waitFor(() => expect(says).toHaveFocus());
    await userEvent.click(at.getByRole("button", { name: "Pick another Project" }));
    await expect(
      at.getByRole("heading", { name: "Which Project keeps your daily notes?" }),
    ).toBeVisible();
    await expect(at.getByText("Your notes so far stay in the Trash.")).toBeVisible();
    await expect(at.getByRole("button", { name: "Cancel" })).toBeVisible();
  },
});
export const PickingAnotherProjectOnAPhone = meta.story({
  ...PickingAnotherProject.input,
  globals: phone,
});

/** Its words stay, and go again as the same note: its answer may have been lost. */
export const NotSaved = meta.story({
  beforeEach: words("Ask the landlord about the bike cellar"),
  play: async ({ userEvent }) => {
    const at = await box();
    write.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    write.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const save = await at.findByRole("button", { name: "Save" });
    await userEvent.click(save);
    await expect(await at.findByRole("alert")).toHaveTextContent(
      /^Couldn't save it: Loom can't be reached\.$/,
    );
    const field = at.getByRole("textbox", { name: "Note" });
    await expect(field).toHaveValue("Ask the landlord about the bike cellar");
    await userEvent.click(save);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    const [first, again] = sentNotes();
    await expect(again).toEqual(first);
  },
});

/** Other words are another note, whatever became of the first. */
export const WrittenOnAfterThat = meta.story({
  beforeEach: words("One"),
  play: async (story) => {
    const { userEvent } = story;
    const at = await box();
    write.mockRejectedValueOnce(new Error("The disk is full."));
    await userEvent.click(await at.findByRole("button", { name: "Save" }));
    await expect(await at.findByRole("alert")).toHaveTextContent("The disk is full.");
    await userEvent.type(at.getByRole("textbox"), " more{Control>}{Enter}{/Control}");
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to today");
    const [first, other] = sentNotes();
    await expect(other!.text).toBe("One more");
    await expect(other!.id).not.toBe(first!.id);
  },
});

/** Once the box was emptied, the same words are another note, of their own time. */
export const TheSameWordsAnotherDay = meta.story({
  beforeEach: words("Milk"),
  play: async ({ userEvent }) => {
    const at = await box();
    write.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await userEvent.click(await at.findByRole("button", { name: "Save" }));
    await at.findByRole("alert");
    const field = at.getByRole("textbox", { name: "Note" });
    await userEvent.clear(field);
    await userEvent.type(field, "Milk{Control>}{Enter}{/Control}");
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to today");
    const [yesterdays, todays] = sentNotes();
    await expect(todays!.text).toBe("Milk");
    await expect(todays!.id).not.toBe(yesterdays!.id);
    await expect(todays!.writtenAt).toBeGreaterThan(yesterdays!.writtenAt);
  },
});

/** The Task's Database is gone since the box opened. */
export const ItsDatabaseIsGone = meta.story({
  beforeEach: [words("Hand over the keys"), () => useQuickNote.setState({ isTask: true })],
  play: async ({ userEvent }) => {
    const at = await box();
    write.mockResolvedValueOnce({ outcome: "asks", asks: "database" });
    await userEvent.click(await at.findByRole("button", { name: "Save" }));
    await expect(await at.findByRole("alert")).toHaveTextContent(
      "“Tasks” takes no Tasks any more. Pick where it goes, and save it again.",
    );
    await expect(at.getByRole("textbox")).toHaveValue("Hand over the keys");
    await expect(
      at.getByRole("button", { name: "Database: Garden › Jobs before winter" }),
    ).toBeVisible();
  },
});

/** It has no due date any more: the day can be left out, and nothing goes without a word. */
export const ItsDueDateIsGone = meta.story({
  beforeEach: [
    words("Hand over the keys"),
    () => useQuickNote.setState({ isTask: true, due: "2026-12-16" }),
  ],
  play: async ({ userEvent }) => {
    const at = await box();
    write.mockResolvedValueOnce({ outcome: "asks", asks: "due-date" });
    const save = await at.findByRole("button", { name: "Save" });
    await userEvent.click(save);
    await expect(await at.findByRole("alert")).toHaveTextContent(
      "“Tasks” has no due date any more. Save it again to leave the date out.",
    );
    await expect(at.queryByRole("button", { name: /^Due date/ })).toBeNull();
    await userEvent.click(save);
    await expect(await at.findByRole("status")).toHaveTextContent("Saved to Tasks");
    await expect(sentNotes().at(-1)!.task).toEqual({ databaseId: moving.id, due: null });
  },
});

/** It couldn't be saved after the box was closed: that is said over the page, with the way back to it. */
export const NotSavedOnceClosed = meta.story({
  beforeEach: words("Ask the landlord"),
  play: async ({ userEvent }) => {
    const at = await box();
    const answer = Promise.withResolvers<QuickNoteAnswer>();
    write.mockReturnValueOnce(answer.promise);
    await userEvent.click(await at.findByRole("button", { name: "Save" }));
    await pressEsc();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    answer.reject(new TypeError("Failed to fetch"));
    const says = await screen.findByText("Your quick note isn't saved yet");
    await waitFor(() => expect(says).toBeVisible());
    await userEvent.click(screen.getByRole("button", { name: "Open it" }));
    await expect((await box()).getByRole("textbox")).toHaveValue("Ask the landlord");
  },
});

/** While it is saved its words can't change, and a file that comes then is the next one's. */
export const AFileAddedMeanwhile = meta.story({
  beforeEach: words("One"),
  play: async ({ userEvent, loaded }) => {
    const at = await box();
    const answer = Promise.withResolvers<void>();
    write.mockImplementationOnce(async (note) => {
      await answer.promise;
      return writeQuickNote(clientOf(loaded), note);
    });
    await userEvent.click(await at.findByRole("button", { name: "Save" }));
    await userEvent.type(at.getByRole("textbox"), " more");
    await expect(at.getByRole("textbox")).toHaveValue("One");
    const data = new DataTransfer();
    data.items.add(await gardenPhoto("shed.svg"));
    const drop = { dataTransfer: data, bubbles: true, cancelable: true };
    at.getByRole("textbox").dispatchEvent(new DragEvent("drop", drop));
    await at.findByText("shed.svg");
    answer.resolve();
    await waitFor(() => expect(at.getByRole("textbox")).toHaveValue(""));
    await expect(at.getByText("shed.svg")).toBeVisible();
    await expect(at.getByRole("button", { name: "Save" })).toBeEnabled();
  },
});

/** Search has it too, from any page. */
export const FromSearch = meta.story({
  beforeEach: () => useQuickNote.setState({ open: false }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Search/ }));
    await userEvent.type(await screen.findByRole("combobox"), "quick note");
    await userEvent.click(await screen.findByRole("option", { name: /^Quick note/ }));
    await waitFor(async () => expect((await box()).getByRole("textbox")).toHaveFocus());
  },
});

/** What another window keeps of the note both of them have; `heard` once this one was told. */
function writtenElsewhere(text: string, heard = true): void {
  const key = "loom.quick-note";
  const kept = JSON.parse(localStorage.getItem(key)!) as object;
  localStorage.setItem(key, JSON.stringify({ ...kept, words: text }));
  if (heard) dispatchEvent(new StorageEvent("storage", { key }));
}

/** What another window writes, or saves, shows in this one. */
export const WrittenInAnotherWindow = meta.story({
  play: async () => {
    const field = (await box()).getByRole("textbox");
    writtenElsewhere("From there");
    await waitFor(() => expect(field).toHaveValue("From there"));
  },
});

/** What is written there while this one saves is no part of what was sent, and stays. */
export const WrittenThereWhileItIsSaved = meta.story({
  beforeEach: words("Milk"),
  play: async ({ userEvent, loaded }) => {
    const at = await box();
    const saves = async (meanwhile: () => void) => {
      const answer = Promise.withResolvers<void>();
      write.mockImplementationOnce(async (note) => {
        await answer.promise;
        return writeQuickNote(clientOf(loaded), note);
      });
      await userEvent.click(await at.findByRole("button", { name: "Save" }));
      meanwhile();
      answer.resolve();
      await waitFor(() => expect(useQuickNote.getState().saving).toBe(false));
    };
    const field = at.getByRole("textbox", { name: "Note" });
    await saves(() => writtenElsewhere("Milk\nThe spare key"));
    await expect(field).toHaveValue("The spare key");
    // Its answer may be here before this window has heard of those words.
    await saves(() => writtenElsewhere("The spare key is with Ana", false));
    await expect(field).toHaveValue("is with Ana");
    // Words that were changed in the middle all stay.
    await saves(() => writtenElsewhere("is it with Ana?"));
    await expect(field).toHaveValue("is it with Ana?");
    await expect(sentNotes().map(({ text }) => text)).toEqual([
      "Milk",
      "The spare key",
      "is with Ana",
    ]);
  },
});

/** Esc closes it; what was written is there the next time. */
export const ClosingItKeepsTheWords = meta.story({
  play: async ({ canvas, userEvent }) => {
    const at = await box();
    await userEvent.type(await at.findByRole("textbox"), "Half a thou");
    await pressEsc();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(await canvas.findByRole("button", { name: "Quick note" }));
    const field = (await box()).getByRole("textbox", { name: "Note" });
    await expect(field).toHaveValue("Half a thou");
    await userEvent.keyboard("ght");
    await expect(field).toHaveValue("Half a thought");
    await pressEsc();
    await waitFor(() => expect(canvas.getByRole("button", { name: "Quick note" })).toHaveFocus());
  },
});

/** On a phone it stands at the top, over the keyboard, and a tap anywhere in it writes. */
export const OnAPhone = meta.story({
  globals: phone,
  beforeEach: [
    words("Hand over the keys\nAll four, and the one for the shed", [
      sent(1, "keys-on-the-table.jpg", { width: 1600, height: 1200 }),
    ]),
    () => useQuickNote.setState({ isTask: true, due: "2026-12-16" }),
  ],
  play: async ({ userEvent }) => {
    const at = await box();
    const field = await at.findByRole("textbox", { name: "Task" });
    field.blur();
    await userEvent.click(at.getByRole("group", { name: "Save it as" }).parentElement!);
    await expect(field).toHaveFocus();
  },
});
export const EmptyOnAPhone = meta.story({ globals: phone });
export const TheFirstQuestionOnAPhone = meta.story({
  ...TheFirstQuestion.input,
  globals: phone,
});
