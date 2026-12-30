// What a quick note that waits is called, and what there is to say about it.

import type { QuickNote } from "@loom/contract";
import { capitalized } from "../../words.ts";
import { dayInWords, timeInWords } from "../../day-words.ts";
import type { WaitingNote } from "./kept-notes.ts";

/** Its first line, or what came with it. */
export function nameOfNote({ text, files }: QuickNote): string {
  const [line] = text.trim().split("\n");
  return line?.trim() || files.map(({ name }) => name).join(", ");
}

/** "2 photos", "1 file"; null without any. */
export function filesInWords({ files }: Pick<QuickNote, "files">): string | null {
  if (files.length === 0) return null;
  const isPhotos = files.every(({ width }) => width !== undefined);
  return `${files.length} ${isPhotos ? "photo" : "file"}${files.length === 1 ? "" : "s"}`;
}

/** "Yesterday, 22:41 · for Tasks · 1 photo" */
export function aboutNote({ note, database }: WaitingNote, now: number): string {
  const when = `${capitalized(dayInWords(note.writtenAt, now))}, ${timeInWords(note.writtenAt)}`;
  const goesTo = database ? `for ${database}` : note.task ? "a Task" : note.row && "a row";
  return [when, goesTo, filesInWords(note)].filter(Boolean).join(" · ");
}
