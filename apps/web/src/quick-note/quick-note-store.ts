// The quick note being written, and whether its box shows. The words and files are the
// message boxes' (chats/composer-store.ts), under a key of their own; here is what they
// become. All of it is kept on this device until it is saved, so closing the box, or
// Loom, loses nothing, and every window shows the same one.

import {
  day,
  pageId,
  quickNote,
  sentAttachment,
  type Day,
  type Page,
  type QuickNote,
  type QuickNoteAsks,
  type TaskDatabase,
} from "@loom/contract";
import { z } from "zod";
import { create } from "zustand";
import { forQuickNote } from "../attachments/kept-files.ts";
import { holdFor, isKept, letGoFor, useSending } from "../attachments/sending.ts";
import { quickNoteKey, useComposerStore } from "../chats/composer-store.ts";
import { attachmentsOf } from "../chats/context-chips.ts";
import { focusedNow } from "../workspaces/workspace-commands.ts";

/** Where a Task can go, as far as the box has to know. */
export interface TaskPlaces {
  databases: readonly Omit<TaskDatabase, "projectId">[];
  /** The one that got the last. */
  last: string | null;
  /**
   * This device can't tell now which there are: a phone that is signed out, or never heard
   * of any. One that was picked is known by its id alone.
   */
  areUnknown?: true;
}

/** The Database a Task goes to: the one picked, or else the one that got the last. */
export const taskGoesTo = ({ databases, last }: TaskPlaces, picked: string | null) =>
  [picked, last].flatMap((id) => databases.find((each) => each.id === id) ?? [])[0] ?? databases[0];

/** What came of the last Save. */
export type Outcome =
  | {
      kind: "saved";
      /** The day's note, or the Task; null when that is gone already. */
      page: Page | null;
      /** The day it went to; null for a Task. */
      day: Day | null;
      /** The Database a Task went to. */
      database: string | null;
    }
  /** This device keeps it, and sends it by itself. */
  | { kind: "waits" }
  /** Something has to be settled first. */
  | { kind: "asks"; asks: QuickNoteAsks; database: string | null }
  | { kind: "failed"; why: string };

const kept = z.object({
  words: z.string(),
  files: z.array(sentAttachment),
  isTask: z.boolean(),
  databaseId: pageId.nullable(),
  due: day.nullable(),
  tried: quickNote.nullable(),
});

interface QuickNoteState extends Omit<z.infer<typeof kept>, "words" | "files"> {
  /** Whether it becomes a Task. */
  isTask: boolean;
  /** The Database picked for the Task; null for the one that got the last. */
  databaseId: string | null;
  due: Day | null;
  /**
   * The note as it was last sent. Its answer may have been lost, so the same words are
   * sent again as the same note. Other words are another one, and so is whatever is
   * written once the box was emptied.
   */
  tried: QuickNote | null;
  saving: boolean;
  outcome: Outcome | null;
  /** Whether the shell shows its dialog. */
  open: boolean;
  /** What had the focus as that was asked for. */
  opener: HTMLElement | null;
}

const untouched = { isTask: false, databaseId: null, due: null, tried: null };

export const useQuickNote = create<QuickNoteState>()(() => ({
  ...untouched,
  saving: false,
  outcome: null,
  open: false,
  opener: null,
}));

/** What is written now. */
export function writtenNow(): { text: string; files: QuickNote["files"] } {
  const { words, chips } = useComposerStore.getState();
  return { text: words[quickNoteKey] ?? "", files: attachmentsOf(chips[quickNoteKey] ?? []) };
}

export const hasSomething = ({ text, files }: Pick<QuickNote, "text" | "files">): boolean =>
  text.trim() !== "" || files.length > 0;

/** Opens it with what was left in it. */
export function openQuickNote(): void {
  useQuickNote.setState({ open: true, opener: focusedNow() });
  startAnew();
}

/** What a box opens with: an empty one is a note, and says nothing of the last one unless it `says` so. */
export function startAnew({ says = false } = {}): void {
  const { saving, outcome } = useQuickNote.getState();
  useQuickNote.setState({
    ...(hasSomething(writtenNow()) ? {} : { isTask: false, due: null, tried: null }),
    ...(!says && !saving && outcome?.kind === "saved" ? { outcome: null } : {}),
  });
}

// ---------------------------------------------------------------- kept on this device

const storageName = "loom.quick-note";
/** While another window's is taken in, a part at a time: half of it mustn't go back there. */
let isTaking = false;
/** What was kept there when this window last kept or took it. */
let known: string | null = null;

/** Whether the last change of it found room there. */
let hasRoom = true;

/** What the files of the note being written are kept as, until it is saved. */
const draftsPlace = forQuickNote("draft");
/** Those that this device keeps for it. */
const keptFiles = new Set<string>();

/** Whether a reload has one again: kept here, or with Loom. Without that its chip would be all that is left. */
const isSafe = ({ id }: { id: string }) => keptFiles.has(id) || !useSending.getState().files[id];

function keep(): void {
  if (isTaking) return;
  const { isTask, databaseId, due, tried } = useQuickNote.getState();
  const { text, files } = writtenNow();
  const draft = { words: text, files: files.filter(isSafe), isTask, databaseId, due, tried };
  const now = JSON.stringify(draft);
  hasRoom = true;
  if (now === known) return;
  try {
    localStorage.setItem(storageName, now);
    known = now;
  } catch {
    // No room is left there: it stays in this window.
    hasRoom = false;
  }
}

/** Whether a reload has all of what is written again. */
export const isDraftKept = (): boolean => hasRoom && writtenNow().files.every(isSafe);

/** Takes in what another window kept since, also before this one is told of it. */
export function takeKept(): void {
  const there = localStorage.getItem(storageName);
  if (there === known) return;
  known = there;
  let draft: z.infer<typeof kept>;
  try {
    draft = kept.parse(JSON.parse(there ?? "null"));
  } catch {
    return;
  }
  const { words, files, ...rest } = draft;
  // One that is kept nowhere yet stands only in this window.
  const ids = new Set(files.map(({ id }) => id));
  const onlyHere = writtenNow().files.filter((file) => !isSafe(file) && !ids.has(file.id));
  keptFiles.clear();
  for (const id of ids) keptFiles.add(id);
  isTaking = true;
  useQuickNote.setState(rest);
  useComposerStore.setState((state) => ({
    words: { ...state.words, [quickNoteKey]: words },
    chips: {
      ...state.chips,
      [quickNoteKey]: [...files, ...onlyHere].map((file) => ({ kind: "attachment", ...file })),
    },
  }));
  isTaking = false;
}

const isAmong = (files: QuickNote["files"], id: string) => files.some((file) => file.id === id);

/** Keeps the files that came to the note here, and lets go of those that went from it. */
function keepFiles(before: QuickNote["files"], now: QuickNote["files"]): void {
  for (const { id } of before) {
    if (isAmong(now, id)) continue;
    keptFiles.delete(id);
    letGoFor(id, draftsPlace);
  }
  for (const { id, name } of now) {
    if (isAmong(before, id)) continue;
    holdFor(id, name, draftsPlace);
    void isKept(id).then((is) => {
      // It may be gone from the note again. What there is no room for, the box says.
      if (!is || !isAmong(writtenNow().files, id)) return;
      keptFiles.add(id);
      keep();
    });
  }
}

takeKept();
useQuickNote.subscribe(keep);
useComposerStore.subscribe((now, before) => {
  const changed = (["words", "chips"] as const).some(
    (part) => now[part][quickNoteKey] !== before[part][quickNoteKey],
  );
  if (!changed || isTaking) return;
  const filesOf = ({ chips }: typeof now) => attachmentsOf(chips[quickNoteKey] ?? []);
  if (now.chips !== before.chips) keepFiles(filesOf(before), filesOf(now));
  if (!hasSomething(writtenNow())) useQuickNote.setState({ tried: null });
  keep();
});
useSending.subscribe(({ files }, before) => {
  // Loom has one now that this device had no room for.
  if (files === before.files) return;
  if (writtenNow().files.some(({ id }) => before.files[id] && !files[id])) keep();
});
addEventListener("storage", ({ key }) => {
  if (key === storageName) takeKept();
});
