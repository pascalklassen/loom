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
import { quickNoteKey, useComposerStore } from "../chats/composer-store.ts";
import { attachmentsOf } from "../chats/context-chips.ts";
import { focusedNow } from "../workspaces/workspace-commands.ts";

/** Where a Task can go, as far as the box has to know. */
export interface TaskPlaces {
  databases: readonly Omit<TaskDatabase, "projectId">[];
  /** The one that got the last. */
  last: string | null;
}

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

function keep(): void {
  if (isTaking) return;
  const { isTask, databaseId, due, tried } = useQuickNote.getState();
  const { text, files } = writtenNow();
  const now = JSON.stringify({ words: text, files, isTask, databaseId, due, tried });
  if (now === known) return;
  try {
    localStorage.setItem(storageName, now);
    known = now;
  } catch {
    // No room is left there: it stays in this window.
  }
}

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
  isTaking = true;
  useQuickNote.setState(rest);
  useComposerStore.setState((state) => ({
    words: { ...state.words, [quickNoteKey]: words },
    chips: {
      ...state.chips,
      [quickNoteKey]: files.map((file) => ({ kind: "attachment", ...file })),
    },
  }));
  isTaking = false;
}

takeKept();
useQuickNote.subscribe(keep);
useComposerStore.subscribe((now, before) => {
  const changed = (["words", "chips"] as const).some(
    (part) => now[part][quickNoteKey] !== before[part][quickNoteKey],
  );
  if (!changed || isTaking) return;
  if (!hasSomething(writtenNow())) useQuickNote.setState({ tried: null });
  keep();
});
addEventListener("storage", ({ key }) => {
  if (key === storageName) takeKept();
});
