import type { Page, QuickNoteAnswer } from "@loom/contract";
import { ORPCError } from "@orpc/client";
import { expect, fn, screen, spyOn, waitFor, within } from "storybook/test";
import { seeded } from "../../../.storybook/app-at.ts";
import { pasteInto } from "../../../.storybook/message-box.ts";
import type { Loaded } from "../../../.storybook/page-story.ts";
import preview from "../../../.storybook/preview.tsx";
import { seedSidebar } from "../../../.storybook/sidebar-data.ts";
import { gardenPhoto, type SampleAttachmentServer } from "../../attachments/attachment-samples.ts";
import { letGoOf } from "../../attachments/kept-files.ts";
import { quickNoteKey, useComposerStore } from "../../chats/composer-store.ts";
import { dailyNotesQuery } from "../../daily-notes/daily-notes-query.ts";
import { seedDailyNotes } from "../../daily-notes/daily-notes-samples.ts";
import {
  garden,
  height,
  moving,
  placesOf,
  planted,
  plants,
  seeds,
  seedTaskDatabases,
} from "../quick-note-samples.ts";
import { useQuickNote } from "../quick-note-store.ts";
import { waitingNotes, type WaitingNote } from "../waiting/kept-notes.ts";
import {
  cellar,
  fern,
  keepWaitingNotes,
  keys,
  meter,
  type SampleNotesServer,
} from "../waiting/waiting-samples.ts";
import { keepPlaces } from "./kept-places.ts";
import { useNewPage } from "./new-page.ts";
import { PhoneQuickNote } from "./phone-quick-note.tsx";

// The page behind the Quick note's own icon, on a phone. The stories' day is Tuesday,
// 15 December 2026.

const onOpen = fn<(page: Page) => void>();
const onOpenNew = fn<() => void>();
const loomOf = ({ loaded }: { loaded: Loaded }) => loaded.notes as SampleNotesServer;
const filesOf = ({ loaded }: { loaded: Loaded }) => loaded.attachments as SampleAttachmentServer;

const meta = preview.meta({
  component: PhoneQuickNote,
  args: { onOpen },
  globals: { viewport: { value: "phone" } },
  parameters: { layout: "fullscreen" },
  beforeEach: [
    seeded(seedSidebar),
    seeded((queryClient) => seedDailyNotes(queryClient)),
    seeded((queryClient) => seedTaskDatabases(queryClient)),
    () => void onOpen.mockReset(),
    // The browser keeps its promise, unless the story says otherwise.
    () => {
      const promises = [
        spyOn(navigator.storage, "persisted").mockResolvedValue(true),
        spyOn(navigator.storage, "persist").mockResolvedValue(true),
      ];
      return () => promises.forEach((promise) => promise.mockRestore());
    },
  ],
});

type Asks = Extract<QuickNoteAnswer, { outcome: "asks" }>;

/** The computer sleeps, and these wait on the phone. */
const asleep =
  (...notes: WaitingNote[]) =>
  async (story: { loaded: Loaded }) => {
    loomOf(story).is = "asleep";
    filesOf(story).isGone = true;
    // As Loom said them the last time.
    keepPlaces(placesOf([moving, garden]));
    await keepWaitingNotes(...notes);
  };
/** The computer is awake, and these waited until now. */
const kept =
  (...notes: WaitingNote[]) =>
  () =>
    keepWaitingNotes(...notes);
/** Loom asks about every note first, until it is sent as something else. */
const asks =
  (about: WaitingNote, why: Asks["asks"], misfits?: Asks["misfits"]) =>
  (story: { loaded: Loaded }) => {
    const before = JSON.stringify(about.note);
    loomOf(story).answers = (note) =>
      JSON.stringify(note) === before ? { outcome: "asks", asks: why, misfits } : null;
  };

/** The box alone: nothing else of Loom, and nothing waits. */
export const TheBox = meta.story({
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getByRole("textbox", { name: "Note" })).toHaveFocus());
    await expect(canvas.getByRole("heading", { level: 1, name: "Quick note" })).toBeVisible();
    await expect(canvas.queryByRole("navigation")).toBeNull();
    await expect(canvas.queryByRole("region")).toBeNull();
  },
});

/** With the computer awake it is there in a moment, and nobody hears that it waited. */
export const Saved = meta.story({
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Note" });
    await userEvent.type(field, "Ask the landlord");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(field).toHaveValue(""));
    await expect(await canvas.findByText("Saved to today")).toBeVisible();
    await expect(canvas.queryByText(/^Waiting on/)).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Open" }));
    await expect(onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Tuesday, 15 December 2026" }),
    );
    // The next words take the place of what was said of the last.
    await userEvent.type(field, "Milk");
    await expect(canvas.queryByText("Saved to today")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(await canvas.findByText("Saved to today")).toBeVisible();
  },
});

/** While it sleeps the box is free again at once, and a Task keeps the day that was picked. */
export const SavedWhileAsleep = meta.story({
  beforeEach: asleep(),
  play: async (story) => {
    const { canvas, userEvent } = story;
    await userEvent.click(await canvas.findByRole("button", { name: "Task" }));
    const field = canvas.getByRole("textbox", { name: "Task" });
    await userEvent.type(field, "Hand over the keys");
    pasteInto(field, [await gardenPhoto("keys.svg")]);
    await canvas.findByText("keys.svg");
    await userEvent.click(canvas.getByRole("button", { name: "Due date: No date" }));
    await userEvent.click(await screen.findByRole("button", { name: "Tomorrow" }));
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(field).toHaveValue(""));
    const waiting = within(await canvas.findByRole("region", { name: "Waiting on this phone: 1" }));
    await expect(waiting.getByRole("listitem")).toHaveTextContent("Hand over the keys");
    await expect(waiting.getByRole("listitem")).toHaveTextContent("for Tasks · 1 photo");
    await expect(loomOf(story).written).toEqual([]);
  },
});

/** From last night and this morning, one with a photo. */
export const TwoWaiting = meta.story({
  beforeEach: asleep(meter, keys),
  play: async ({ canvas }) => {
    const waiting = within(await canvas.findByRole("region", { name: "Waiting on this phone: 2" }));
    const [first, second] = waiting.getAllByRole("listitem");
    await expect(first).toHaveTextContent("The meter reads 4210Yesterday, ");
    await expect(first).toHaveTextContent("1 photo");
    await expect(second).toHaveTextContent("for Tasks");
    await expect(
      waiting.getByText(/^They are sent the next time Quick note or Loom is open/),
    ).toBeVisible();
  },
});

/** The computer woke up. */
export const BeingSent = meta.story({
  beforeEach: [
    kept(meter, keys),
    (story) => {
      // It answers once the story is over, so that the next one gets its turn to send.
      const { promise, resolve } = Promise.withResolvers<QuickNoteAnswer>();
      loomOf(story).answers = () => promise;
      return () => resolve({ outcome: "asks", asks: "database" });
    },
  ],
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("region", { name: "Sending from this phone: 2" }),
    ).toBeVisible();
  },
});

/** Each once, as it was saved, in the order they were written. */
export const Sent = meta.story({
  beforeEach: kept(keys, meter, cellar),
  play: async (story) => {
    const { canvas } = story;
    await expect(await canvas.findByText("3 saved to Loom")).toBeVisible();
    await waitFor(() => expect(canvas.queryByRole("region")).toBeNull());
    await expect(loomOf(story).written).toEqual([meter.note, keys.note, cellar.note]);
    await waitFor(() => expect(filesOf(story).arrived.size).toBe(1));
  },
});

/** Its words are in Loom, and its photo isn't yet. */
export const APhotoOnItsWay = meta.story({
  beforeEach: [
    kept(meter),
    (story) => {
      filesOf(story).isGone = true;
    },
  ],
  play: async ({ canvas }) => {
    const waiting = await canvas.findByRole("region", { name: "Waiting on this phone: 1" });
    await waitFor(() => expect(waiting).toHaveTextContent("still on the way to its Page"));
    await expect(waiting).toHaveTextContent("The rest is sent the next time");
    await expect(canvas.getByText("Saved to yesterday")).toBeVisible();
  },
});

/** The phone has no room to keep a photo: that is said before anybody relies on it. */
export const NoRoomForAPhoto = meta.story({
  beforeEach: [
    asleep(),
    () => {
      const put = IDBObjectStore.prototype.put;
      const full = spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
        this: IDBObjectStore,
        value,
      ) {
        if (this.name === "files-to-send") throw new DOMException("No room", "QuotaExceededError");
        return put.call(this, value);
      });
      return () => full.mockRestore();
    },
  ],
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Note" });
    await userEvent.type(field, "The gate");
    pasteInto(field, [await gardenPhoto("gate.svg")]);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "This device has no room to keep gate.svg. Leave Quick note open until Loom has it.",
    );
    await expect(localStorage.getItem("loom.quick-note")).not.toContain("gate.svg");
  },
});

/** A photo that can't wait there says nothing of the next note, which can. */
export const RoomAgain = meta.story({
  beforeEach: [
    ...NoRoomForAPhoto.input.beforeEach,
    (story) => {
      loomOf(story).answers = () => Promise.reject(new TypeError("Failed to fetch"));
    },
  ],
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Note" });
    await userEvent.type(field, "The gate");
    pasteInto(field, [await gardenPhoto("gate.svg")]);
    await canvas.findByText("gate.svg");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(await canvas.findByText("Nothing can wait on this phone")).toBeVisible();
    await userEvent.click(await canvas.findByRole("button", { name: /^Remove gate\.svg/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(
      await canvas.findByRole("region", { name: "Waiting on this phone: 1" }),
    ).toBeVisible();
    await waitFor(() => expect(canvas.queryByText("Nothing can wait on this phone")).toBeNull());
  },
});

/** The browser threw the photo away before Loom had it. The words don't go without a word about that. */
export const ItsPhotoIsGone = meta.story({
  beforeEach: [
    kept(meter),
    async (story) => {
      await letGoOf(meter.note.files[0]!.id);
      filesOf(story).stands.set(meter.note.files[0]!.id, "unsent");
    },
  ],
  play: async (story) => {
    const waiting = within(
      await story.canvas.findByRole("region", { name: "Waiting on this phone: 1" }),
    );
    await expect(
      await waiting.findByText("meter.jpg is gone from this phone, and Loom doesn't have it."),
    ).toBeVisible();
    await expect(loomOf(story).written).toEqual([]);
  },
});
export const SentWithoutIt = meta.story({
  beforeEach: ItsPhotoIsGone.input.beforeEach,
  play: async (story) => {
    const { canvas, userEvent } = story;
    await userEvent.click(await canvas.findByRole("button", { name: /^Send it without/ }));
    await expect(await canvas.findByText("Saved to yesterday")).toBeVisible();
    await expect(loomOf(story).written).toEqual([{ ...meter.note, files: [] }]);
  },
});

/** The Database of a Task is gone by now: Loom asks, and the box stays free to write in. */
export const NeedsAPlace = meta.story({
  beforeEach: [kept(keys), asks(keys, "database")],
  play: async ({ canvas }) => {
    const question = within(
      await canvas.findByRole("region", { name: "Where does “Hand over the keys” go?" }),
    );
    await expect(question.getByText("“Tasks” takes no Tasks anymore.")).toBeVisible();
    // It was for a day, which this one has no place for.
    await expect(question.getByRole("button", { name: /Jobs before winter/ })).toHaveTextContent(
      "without its due date",
    );
    await expect(question.queryByRole("button", { name: /Moving/ })).toBeNull();
    await expect(canvas.getByRole("textbox", { name: "Note" })).toHaveFocus();
  },
});

export const PickingItsPlace = meta.story({
  beforeEach: NeedsAPlace.input.beforeEach,
  play: async (story) => {
    const { canvas, userEvent } = story;
    await userEvent.click(await canvas.findByRole("button", { name: /Jobs before winter/ }));
    await expect(await canvas.findByText("Saved to Jobs before winter")).toBeVisible();
    await expect(canvas.queryByRole("region")).toBeNull();
    // It is the same note, of the same time.
    await expect(loomOf(story).written.at(-1)).toEqual({
      ...keys.note,
      task: { databaseId: garden.id, due: null },
    });
  },
});

/** Put off, it waits on, and says how to answer. */
export const LaterThen = meta.story({
  beforeEach: NeedsAPlace.input.beforeEach,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Later" }));
    const waiting = within(await canvas.findByRole("region", { name: "Waiting on this phone: 1" }));
    await userEvent.click(waiting.getByRole("button", { name: "Pick its place" }));
    await userEvent.click(await canvas.findByRole("button", { name: /^The note of its day/ }));
    await expect(await canvas.findByText("Saved to today")).toBeVisible();
  },
});
export const PutOff = meta.story({
  beforeEach: NeedsAPlace.input.beforeEach,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Later" }));
    await expect(await canvas.findByRole("button", { name: "Pick its place" })).toBeVisible();
  },
});

/** Its Database has no due date any more. */
export const ItsDueDateIsGone = meta.story({
  beforeEach: [kept(keys), asks(keys, "due-date")],
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(
        "“Tasks” has no due date anymore, and this was due Wednesday, 16 December 2026.",
      ),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Put it elsewhere" })).toBeVisible();
  },
});
export const LeavingTheDateOut = meta.story({
  beforeEach: ItsDueDateIsGone.input.beforeEach,
  play: async (story) => {
    const { canvas, userEvent } = story;
    await userEvent.click(await canvas.findByRole("button", { name: "Leave the date out" }));
    await expect(await canvas.findByText("Saved to Tasks")).toBeVisible();
    await expect(loomOf(story).written.at(-1)!.task).toEqual({ databaseId: moving.id, due: null });
  },
});

/** A row waits too, and the phone knows meanwhile what its Database asks for. */
export const ARowWhileAsleep = meta.story({
  beforeEach: asleep(),
  play: async (story) => {
    const { canvas, userEvent } = story;
    await userEvent.click(await canvas.findByRole("button", { name: "Row" }));
    const field = canvas.getByRole("textbox", { name: "Row" });
    await userEvent.type(field, "Fern");
    await userEvent.type(canvas.getByRole("textbox", { name: "Height" }), "12,50");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(field).toHaveValue(""));
    const waiting = within(await canvas.findByRole("region", { name: "Waiting on this phone: 1" }));
    await expect(waiting.getByRole("listitem")).toHaveTextContent("for Plants");
    await expect((await waitingNotes())[0]!.note.row).toEqual({
      databaseId: plants.id,
      values: [
        { property: height.id, name: "Height", words: "12,50" },
        { property: planted.id, name: "Planted", words: "2026-12-15" },
      ],
    });
    await expect(canvas.getByRole("button", { name: "Row" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
});

const changed: Asks["misfits"] = [
  { ...fern.note.row!.values[0]!, why: "It isn't in this Database anymore." },
  { ...fern.note.row!.values[1]!, why: "There is no such value." },
];
/** Its Database was changed while it waited: nothing that was typed goes without a word. */
export const NotAllOfItFits = meta.story({
  beforeEach: [kept(fern), asks(fern, "values", changed)],
  play: async ({ canvas }) => {
    const question = within(await canvas.findByRole("region", { name: "Not all of “Fern” fits" }));
    await expect(question.getByText("Height “12,50”")).toBeVisible();
    await expect(question.getByText("There is no such value.")).toBeVisible();
    await expect(question.getByRole("button", { name: "Put them into its text" })).toBeVisible();
  },
});
export const PutIntoItsText = meta.story({
  beforeEach: NotAllOfItFits.input.beforeEach,
  play: async (story) => {
    const { canvas, userEvent } = story;
    await userEvent.click(await canvas.findByRole("button", { name: "Put them into its text" }));
    await expect(await canvas.findByText("Saved to Plants")).toBeVisible();
    await expect(loomOf(story).written.at(-1)).toEqual({
      ...fern.note,
      text: "Fern\nHeight: 12,50\nBed: South bed",
      row: { databaseId: plants.id, values: fern.note.row!.values.slice(2) },
    });
  },
});
/** Back in the box it is a row again, with all that was filled in. */
export const ARowBackInTheBox = meta.story({
  beforeEach: NotAllOfItFits.input.beforeEach,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Back in the box" }));
    await expect(await canvas.findByRole("textbox", { name: "Row" })).toHaveValue("Fern");
    await expect(canvas.getByRole("textbox", { name: "Height" })).toHaveValue("12,50");
    await expect(canvas.getByRole("button", { name: "Bed: South bed" })).toBeVisible();
    await waitFor(() => expect(canvas.queryByRole("region")).toBeNull());
  },
});

/** Its Database is gone. */
export const ARowNeedsAPlace = meta.story({
  beforeEach: [kept(fern), asks(fern, "database")],
  play: async ({ canvas }) => {
    const question = await canvas.findByRole("region", { name: "Where does “Fern” go?" });
    await expect(question).toHaveTextContent(
      "“Plants” isn't there anymore. What you filled in goes along in the text.",
    );
    await expect(within(question).queryByRole("button", { name: /Plants/ })).toBeNull();
  },
});
export const ARowElsewhere = meta.story({
  beforeEach: ARowNeedsAPlace.input.beforeEach,
  play: async (story) => {
    const { canvas, userEvent } = story;
    await userEvent.click(await canvas.findByRole("button", { name: /Seeds to order/ }));
    await expect(await canvas.findByText("Saved to Seeds to order")).toBeVisible();
    await expect(loomOf(story).written.at(-1)).toMatchObject({
      text: "Fern\nHeight: 12,50\nBed: South bed\nPlanted: 2026-12-15",
      row: { databaseId: seeds.id, values: [] },
    });
  },
});

/** Signed out, a row stays one with what is filled in, though the phone may not say where it goes. */
export const SignedOutWithARow = meta.story({
  beforeEach: (story) => {
    loomOf(story).is = "signed-out";
    keepPlaces(placesOf([moving]));
    useComposerStore.getState().setWords(quickNoteKey, "Fern");
    useQuickNote.setState({
      as: "row",
      values: { [height.id]: { property: height.id, name: "Height", words: "12,50" } },
    });
  },
  play: async (story) => {
    const { canvas, userEvent } = story;
    await expect(await canvas.findByText(/^It stays a row/)).toBeVisible();
    await expect(canvas.queryByRole("textbox", { name: "Height" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    const waiting = await canvas.findByRole("region", { name: "Waiting on this phone: 1" });
    await expect(waiting).toHaveTextContent("a row");
    await expect((await waitingNotes())[0]!.note.row).toEqual({
      databaseId: plants.id,
      values: [
        { property: height.id, name: "Height", words: "12,50" },
        { property: planted.id, name: "Planted", words: "2026-12-15" },
      ],
    });
  },
});

/** Nobody has said yet where the daily notes are kept: one answer settles both. */
export const TheFirstQuestion = meta.story({
  beforeEach: [
    kept(meter, cellar),
    seeded((queryClient) =>
      queryClient.setQueryData(dailyNotesQuery.queryKey, { databaseId: null, todaysId: null }),
    ),
  ],
  play: async ({ canvas }) => {
    const question = await canvas.findByRole("region", {
      name: "Which Project keeps your daily notes?",
    });
    await expect(within(question).getByRole("button", { name: "loom-docs" })).toBeVisible();
    await expect(
      await canvas.findByRole("region", { name: "Waiting on this phone: 2" }),
    ).toBeVisible();
    await expect(canvas.getByRole("textbox", { name: "Note" })).toHaveFocus();
  },
});
export const AnsweringIt = meta.story({
  beforeEach: TheFirstQuestion.input.beforeEach,
  play: async (story) => {
    const { canvas, userEvent } = story;
    await userEvent.click(await canvas.findByRole("button", { name: "loom-docs" }));
    await expect(await canvas.findByText("2 saved to Loom")).toBeVisible();
    await waitFor(() => expect(canvas.queryByRole("region")).toBeNull());
  },
});

/** The phone was removed in Settings, or not used for 30 days. The names of Databases are gone from it. */
export const SignedOut = meta.story({
  beforeEach: [
    kept(cellar),
    (story) => {
      loomOf(story).is = "signed-out";
    },
  ],
  play: async (story) => {
    const { canvas } = story;
    await expect(await canvas.findByText("This phone is signed out")).toBeVisible();
    await expect(
      await canvas.findByRole("region", { name: "Waiting on this phone: 1" }),
    ).toBeVisible();
    await waitFor(() => expect(canvas.queryByRole("button", { name: "Task" })).toBeNull());
    await expect(localStorage.getItem("loom.quick-note.places")).toBeNull();
    // Nor do they come back once Loom is stopped after that, with the page still open.
    loomOf(story).is = "asleep";
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(canvas.queryByText("This phone is signed out")).toBeNull());
    await expect(localStorage.getItem("loom.quick-note.places")).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Task" })).toBeNull();
    loomOf(story).is = "signed-out";
    window.dispatchEvent(new Event("online"));
    await expect(await canvas.findByText("This phone is signed out")).toBeVisible();
  },
});

/**
 * What was begun as a Task stays one, for the Database it would have gone to, though the
 * phone may not name that any more. Signed in again, it goes there.
 */
export const SignedOutWithATask = meta.story({
  beforeEach: (story) => {
    loomOf(story).is = "signed-out";
    keepPlaces(placesOf([moving, garden]));
    useComposerStore.getState().setWords(quickNoteKey, "Hand over the keys");
    useQuickNote.setState({ as: "task", due: "2026-12-16" });
  },
  play: async (story) => {
    const { canvas, userEvent } = story;
    await expect(await canvas.findByText("This phone is signed out")).toBeVisible();
    await expect(await canvas.findByText(/^It stays a Task\./)).toBeVisible();
    const field = canvas.getByRole("textbox", { name: "Task" });
    await expect(canvas.getByRole("button", { name: "Task" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(canvas.getByRole("button", { name: "Due date: Tomorrow" })).toBeVisible();
    await expect(canvas.queryByText(/Moving/)).toBeNull();
    await expect(JSON.stringify({ ...localStorage })).not.toContain("Moving");

    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(field).toHaveValue(""));
    const waiting = await canvas.findByRole("region", { name: "Waiting on this phone: 1" });
    await expect(waiting).toHaveTextContent("a Task");
    const task = { databaseId: moving.id, due: "2026-12-16" };
    await expect((await waitingNotes())[0]!.note.task).toEqual(task);

    loomOf(story).is = "awake";
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(loomOf(story).written).toMatchObject([{ task }]));
    await expect(await canvas.findByText("Saved to its Database")).toBeVisible();
  },
});

/** Before Save, as it stays a Task: the way it looks. */
export const SignedOutWritingATask = meta.story({
  beforeEach: SignedOutWithATask.input.beforeEach,
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText(/^It stays a Task\./)).toBeVisible();
    // It can still become a note, and a Task again.
    await userEvent.click(canvas.getByRole("button", { name: "Note" }));
    await expect(canvas.queryByText(/^It stays a Task\./)).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Task" }));
    await expect(canvas.getByText(/^It stays a Task\./)).toBeVisible();
  },
});

/** A phone that never heard where a Task can go says that this becomes a note. */
export const SignedOutWithoutAPlace = meta.story({
  beforeEach: (story) => {
    loomOf(story).is = "signed-out";
    useComposerStore.getState().setWords(quickNoteKey, "Hand over the keys");
    useQuickNote.setState({ as: "task" });
  },
  play: async (story) => {
    const { canvas } = story;
    await expect(await canvas.findByText(/^This phone doesn't know now/)).toBeVisible();
    await expect(canvas.getByRole("textbox", { name: "Note" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Task" })).toBeNull();
  },
});
/** Each opening of an empty box begins with a note. */
export const OpenedAfterATask = meta.story({
  beforeEach: () => useQuickNote.setState({ as: "task" }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Note" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
});

/** A private window: that is said before anything is written, and what can't be sent stays in the box. */
export const NothingCanWait = meta.story({
  beforeEach: [
    asleep(),
    (story) => {
      loomOf(story).answers = () => Promise.reject(new TypeError("Failed to fetch"));
      const nothing = spyOn(indexedDB, "open").mockImplementation(() => {
        throw new DOMException("A mutation operation was attempted", "InvalidStateError");
      });
      return () => nothing.mockRestore();
    },
  ],
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("Nothing can wait on this phone")).toBeVisible();
    const field = canvas.getByRole("textbox", { name: "Note" });
    await userEvent.type(field, "Ask the landlord");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "Couldn't save it: Loom can't be reached.",
    );
    await expect(field).toHaveValue("Ask the landlord");
  },
});

/** The browser doesn't promise to keep them, so it is said while they wait. */
export const TheBrowserMayRemoveThem = meta.story({
  beforeEach: [
    asleep(meter, cellar),
    () => {
      spyOn(navigator.storage, "persisted").mockResolvedValue(false);
    },
  ],
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("This browser may remove them if the phone runs out of room."),
    ).toBeVisible();
  },
});

/** Loom was updated while this page was in use: the new one doesn't take its place by itself. */
export const ANewVersion = meta.story({
  beforeEach: () => {
    useComposerStore.getState().setWords(quickNoteKey, "Ask the landlord");
    useNewPage.setState({ waitsFor: "person", open: onOpenNew });
    onOpenNew.mockReset();
  },
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("A new version of Quick note is here")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Open it now" }));
    await expect(onOpenNew).toHaveBeenCalled();
  },
});
/** Without room for its photo, that would be lost with this page. */
export const ANewVersionThatWaits = meta.story({
  beforeEach: [
    ...NoRoomForAPhoto.input.beforeEach,
    () => useNewPage.setState({ waitsFor: "kept", open: onOpenNew }),
  ],
  play: async (story) => {
    const { canvas } = story;
    await NoRoomForAPhoto.input.play(story);
    await expect(await canvas.findByText(/Leave this page open until it is\.$/)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Open it now" })).toBeNull();
  },
});

/** A newer Loom doesn't take it as this page sends it: it stays, and its words can go on. */
export const NotTaken = meta.story({
  beforeEach: [
    kept(cellar),
    (story) => {
      loomOf(story).answers = () =>
        Promise.reject(new ORPCError("BAD_REQUEST", { message: "Input validation failed" }));
    },
  ],
  play: async ({ canvas }) => {
    const waiting = within(await canvas.findByRole("region", { name: "Waiting on this phone: 1" }));
    await expect(await waiting.findByText(/^Loom didn't take it as it is\./)).toBeVisible();
    await expect(waiting.getByRole("button", { name: /^Try again/ })).toBeVisible();
  },
});
export const BackInTheBox = meta.story({
  beforeEach: NotTaken.input.beforeEach,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /back in the box$/ }));
    const field = canvas.getByRole("textbox", { name: "Note" });
    await waitFor(() => expect(field).toHaveValue(cellar.note.text));
    await waitFor(() => expect(canvas.queryByRole("region")).toBeNull());
  },
});
/** A Task comes back as one on a phone that was signed out meanwhile, too. */
export const ATaskBackInTheBox = meta.story({
  beforeEach: [kept(keys), ...NotTaken.input.beforeEach.slice(1)],
  play: async (story) => {
    const { canvas, userEvent } = story;
    const back = await canvas.findByRole("button", { name: /back in the box$/ });
    loomOf(story).is = "signed-out";
    window.dispatchEvent(new Event("online"));
    await expect(await canvas.findByText("This phone is signed out")).toBeVisible();
    await userEvent.click(back);
    const field = await canvas.findByRole("textbox", { name: "Task" });
    await waitFor(() => expect(field).toHaveValue(keys.note.text));
    await expect(canvas.getByRole("button", { name: "Due date: Tomorrow" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    // It is the same note still.
    await waitFor(async () => expect((await waitingNotes())[0]?.note).toEqual(keys.note));
  },
});

/** Two wait in German: what they are, and when they go. */
export const TwoWaitingInGerman = meta.story({
  beforeEach: asleep(meter, keys),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    const waiting = within(
      await canvas.findByRole("region", { name: "Wartet auf diesem Handy: 2" }),
    );
    await expect(waiting.getAllByRole("listitem")[1]).toHaveTextContent("für Tasks");
    await expect(waiting.getByText(/^Gesendet werden sie, sobald/)).toBeVisible();
  },
});

export const SignedOutInGerman = meta.story({
  beforeEach: (story) => {
    loomOf(story).is = "signed-out";
  },
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Dieses Handy ist abgemeldet")).toBeVisible();
    await expect(canvas.getByPlaceholderText("Schreib etwas auf")).toBeVisible();
  },
});
