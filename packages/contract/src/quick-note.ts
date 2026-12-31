// Quick notes: what the person puts into Loom in a few seconds, without opening a Page
// first. Each has an id of its own, given where it was written, so that one sent again,
// because its answer was lost, is written once. It also says when it was written: one
// that waited on a phone overnight still goes into the note of its own day.

import { z } from "zod";
import { dateValue } from "./date-value.ts";
import { day, maxTextValue, property, propertyId } from "./database-setup.ts";
import { liveOutput } from "./live.ts";
import { maxMessageAttachments, sentAttachment } from "./message-attachment.ts";
import { page, pageId } from "./page.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";

/** The most characters one takes. */
export const maxQuickNoteWords = 100_000;

/** The most Properties one fills in. */
export const maxQuickValues = 100;

/**
 * What one Property gets, as it was typed or picked. One can wait on a phone while the
 * Database changes, so it is read where the row is made, and by the Property's id; its name
 * is for saying which was meant.
 */
export const quickValue = z.object({
  property: propertyId,
  name: property.shape.name,
  /** "12,50", "2026-12-28", "Yes" for a tick, or what the picked value was called. */
  words: z.string().max(maxTextValue),
  /** The picked value of a Choice or a Status, by its id. */
  option: z.uuid().optional(),
});
export type QuickValue = z.infer<typeof quickValue>;

/** What makes a note a row. What isn't said is as in any new row. */
export const quickRow = z.object({
  databaseId: pageId,
  values: z.array(quickValue).max(maxQuickValues),
});
export type QuickRow = z.infer<typeof quickRow>;

export const quickNote = z
  .object({
    id: z.uuid(),
    /** Milliseconds since the epoch, by the device it was written on. */
    writtenAt: z.int().nonnegative(),
    /** As typed. Of a Task or a row the first line is the title, and the rest its text. */
    text: z.string().max(maxQuickNoteWords),
    /** Attachments, which may still be on their way: they stand in the Page meanwhile. */
    files: z.array(sentAttachment).max(maxMessageAttachments),
    /** Null for a note, which goes to the end of the day's. */
    task: z.object({ databaseId: pageId, due: dateValue.nullable() }).nullable(),
    /** Of one that becomes a row, of any Database. */
    row: quickRow.optional(),
  })
  .refine(({ text, files }) => text.trim() !== "" || files.length > 0, {
    error: "A quick note needs words, or something with it",
    path: ["text"],
  })
  .refine(({ task, row }) => !task || !row, { error: "It is a Task or a row", path: ["row"] });
export type QuickNote = z.infer<typeof quickNote>;

/**
 * What has to be settled before one can be written:
 * - `project`: nobody said yet which Project keeps the daily notes (`dailyNotes.keepIn`);
 * - `daily-notes`: their Database is in the Trash;
 * - `database`: the Task's isn't there any more, or has no Status; or the row's isn't there;
 * - `due-date`: the Task has a day, and its Database has no due date;
 * - `values`: some of what the row was to hold doesn't fit its Database by now.
 */
export const quickNoteAsks = z.enum(["project", "daily-notes", "database", "due-date", "values"]);
export type QuickNoteAsks = z.infer<typeof quickNoteAsks>;

/** A value that no Property can take as it is, and why, in a sentence to show beside it. */
export const quickMisfit = quickValue.extend({ why: z.string() });
export type QuickMisfit = z.infer<typeof quickMisfit>;

/** Nothing was written when it `asks`; the same note can be sent again after that. */
export const quickNoteAnswer = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("written"),
    /** The day's note, the Task or the row; null when that was deleted since. */
    page: page.nullable(),
    /** The day it went to; null for a Task or a row. */
    day: day.nullable(),
  }),
  z.object({
    outcome: z.literal("asks"),
    asks: quickNoteAsks,
    /** Of `values`: which. */
    misfits: z.array(quickMisfit).optional(),
  }),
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

/** A Database that takes rows from Quick note, with what it asks for, in order. */
export const rowDatabase = taskDatabase.omit({ hasDueDate: true }).extend({
  asks: z.array(property),
});
export type RowDatabase = z.infer<typeof rowDatabase>;

/** Where a Task can go, by Project and name, and which of them got the last one. */
export const taskDatabases = z.object({
  databases: z.array(taskDatabase),
  last: pageId.nullable(),
  /** Where a row can go, in the same way. */
  rows: z.object({ databases: z.array(rowDatabase), last: pageId.nullable() }),
});
export type TaskDatabases = z.infer<typeof taskDatabases>;

export const quickNoteContract = defineContract({
  /** Writes one, once: whoever sends it again hears the same. */
  write: procedure({ permission: "operate", callers: ["person"] })
    .input(quickNote)
    .output(quickNoteAnswer),
  /** Where a Task or a row can go, kept live: a box may stay open, or be ready behind other windows. */
  taskDatabases: procedure({ permission: "read", callers: ["person"] }).output(
    liveOutput(taskDatabases, taskDatabases),
  ),
});
