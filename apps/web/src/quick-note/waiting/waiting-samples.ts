// Quick notes that wait on the phone, for the stories, and a Loom to send them to.

import type { QuickNote, QuickNoteAnswer, QuickValue, SentAttachment } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { sent } from "../../attachments/attachment-samples.ts";
import { keepFile } from "../../attachments/kept-files.ts";
import { bed, height, moving, planted, plants, writeQuickNote } from "../quick-note-samples.ts";
import { filesOf, keepNote, type WaitingNote } from "./kept-notes.ts";
import type { LoomIs } from "./loom-there.ts";
import type { NotesServer } from "./notes-server.ts";

/** Takes every note, but for what the story says. */
export class SampleNotesServer implements NotesServer {
  readonly #queryClient: QueryClient;
  is: LoomIs = "awake";
  /** What it was sent, in turn. */
  readonly written: QuickNote[] = [];
  /** What it answers to one, before or in place of taking it. */
  answers: (note: QuickNote) => Promise<QuickNoteAnswer> | QuickNoteAnswer | null = () => null;

  constructor(queryClient: QueryClient) {
    this.#queryClient = queryClient;
  }

  isThere = async (): Promise<LoomIs> => this.is;

  write = async (note: QuickNote): Promise<QuickNoteAnswer> => {
    this.written.push(note);
    return (await this.answers(note)) ?? writeQuickNote(this.#queryClient, note);
  };
}

const waits = (
  last: number,
  at: [day: number, hour: number, minute: number],
  text: string,
  more: { files?: SentAttachment[]; due?: string; values?: QuickValue[] } = {},
): WaitingNote => ({
  note: {
    id: `9c000000-0000-4000-8000-00000000000${last}`,
    writtenAt: new Date(2026, 11, ...at).getTime(),
    text,
    files: more.files ?? [],
    task: more.due ? { databaseId: moving.id, due: more.due } : null,
    ...(more.values ? { row: { databaseId: plants.id, values: more.values } } : {}),
  },
  database: more.due ? moving.title : more.values ? plants.title : null,
  isWritten: false,
});

/** Of last night, with a photo that waits too. */
export const meter = waits(1, [14, 22, 41], "The meter reads 4210\nAnd the one downstairs 388", {
  files: [sent(7, "meter.jpg", { width: 1200, height: 900 })],
});
/** A Task for a day. */
export const keys = waits(2, [15, 7, 5], "Hand over the keys", { due: "2026-12-16" });
export const cellar = waits(3, [15, 7, 20], "Ask the landlord about the bike cellar");

/** A row with a number, a choice and a day. */
export const fern = waits(4, [15, 7, 30], "Fern", {
  values: [
    { property: height.id, name: "Height", words: "12,50" },
    { property: bed.id, name: "Bed", words: "South bed", option: bed.options![1]!.id },
    { property: planted.id, name: "Planted", words: "2026-12-15" },
  ],
});

/** The phone keeps these, as from before the page opened. */
export async function keepWaitingNotes(...notes: WaitingNote[]): Promise<void> {
  for (const waiting of notes) {
    for (const { id, name } of waiting.note.files) {
      await keepFile({ id, name, file: new Blob(["a photo"]) }, filesOf(waiting));
    }
    await keepNote(waiting);
  }
}
