// Quick notes: what the person puts into Loom in a few seconds, without opening a Page
// first. Each has an id of its own, given where it was written, so that one sent again,
// because its answer was lost, is written once. It also says when it was written: one
// that waited on a phone overnight still goes into the note of its own day.

import { z } from "zod";
import { day } from "./database-setup.ts";
import { liveOutput } from "./live.ts";
import { maxMessageAttachments, sentAttachment } from "./message-attachment.ts";
import { page, pageId } from "./page.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";

/** The most characters one takes. */
export const maxQuickNoteWords = 100_000;

export const quickNote = z
  .object({
    id: z.uuid(),
    /** Milliseconds since the epoch, by the device it was written on. */
    writtenAt: z.int().nonnegative(),
    /** As typed. Of a Task the first line is the title, and the rest its text. */
    text: z.string().max(maxQuickNoteWords),
    /** Attachments, which may still be on their way: they stand in the Page meanwhile. */
    files: z.array(sentAttachment).max(maxMessageAttachments),
    /** Null for a note, which goes to the end of the day's. */
    task: z.object({ databaseId: pageId, due: day.nullable() }).nullable(),
  })
  .refine(({ text, files }) => text.trim() !== "" || files.length > 0, {
    error: "A quick note needs words, or something with it",
    path: ["text"],
  });
export type QuickNote = z.infer<typeof quickNote>;

/**
 * What has to be settled before one can be written:
 * - `project`: nobody said yet which Project keeps the daily notes (`dailyNotes.keepIn`);
 * - `daily-notes`: their Database is in the Trash;
 * - `database`: the Task's isn't there any more, or has no Status;
 * - `due-date`: the Task has a day, and its Database has no due date.
 */
export const quickNoteAsks = z.enum(["project", "daily-notes", "database", "due-date"]);
export type QuickNoteAsks = z.infer<typeof quickNoteAsks>;

/** Nothing was written when it `asks`; the same note can be sent again after that. */
export const quickNoteAnswer = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("written"),
    /** The day's note, or the Task; null when that was deleted since. */
    page: page.nullable(),
    /** The day it went to; null for a Task. */
    day: day.nullable(),
  }),
  z.object({ outcome: z.literal("asks"), asks: quickNoteAsks }),
]);
export type QuickNoteAnswer = z.infer<typeof quickNoteAnswer>;

/** A Database with a Status, which takes Tasks. */
export const taskDatabase = z.object({
  id: pageId,
  title: z.string(),
  projectId,
  projectName: z.string(),
  /** Whether its Tasks have a due date. */
  hasDueDate: z.boolean(),
});
export type TaskDatabase = z.infer<typeof taskDatabase>;

/** Where a Task can go, by Project and name, and which of them got the last one. */
export const taskDatabases = z.object({
  databases: z.array(taskDatabase),
  last: pageId.nullable(),
});
export type TaskDatabases = z.infer<typeof taskDatabases>;

export const quickNoteContract = defineContract({
  /** Writes one, once: whoever sends it again hears the same. */
  write: procedure({ permission: "operate", callers: ["person"] })
    .input(quickNote)
    .output(quickNoteAnswer),
  /** Where a Task can go, kept live: a box may stay open, or be ready behind other windows. */
  taskDatabases: procedure({ permission: "read", callers: ["person"] }).output(
    liveOutput(taskDatabases, taskDatabases),
  ),
});
