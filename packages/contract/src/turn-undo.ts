// Undo of what a Session's turn changed in Pages: for all of them, or for one.
// It takes back only what the agent did. What someone changed since stays, and
// is named for as long as the Undo stands
// (docs/adr/0008-pages-live-in-looms-database.md).

import { z } from "zod";
import { wordedParts } from "./page-style.ts";

/** Something of a turn's that an Undo or a Redo left as it is, because it was changed since. */
export const leftAlone = z.discriminatedUnion("what", [
  /**
   * A passage, by what it says now; empty for the whole text, when that can't be
   * compared any more, or the Page is a Database by now and has none.
   */
  z.object({ what: z.literal("text"), words: z.string() }),
  z.object({ what: z.literal("title") }),
  z.object({ what: z.literal("icon") }),
  /** The picture or the colours across its top. */
  z.object({ what: z.literal("cover") }),
  /** Another part of how it looks. */
  z.object({ what: z.literal("style"), part: z.enum(wordedParts) }),
  /** Where the Page is; also when the place it would go back to is gone. */
  z.object({ what: z.literal("place") }),
  /** A row's value, by its Property's name. */
  z.object({ what: z.literal("value"), property: z.string() }),
  /** What a row held before a value was deleted, by its Property's name and its title: it was filled in since. */
  z.object({ what: z.literal("held"), property: z.string(), row: z.string() }),
  /** A Property's name, by what it is called now. */
  z.object({ what: z.literal("name"), property: z.string() }),
  /** A Property, which would have gone or come back: someone filled it in or renamed it, or it is gone for good. */
  z.object({ what: z.literal("property"), property: z.string() }),
  /** A Property's type, by the Property's name. */
  z.object({ what: z.literal("type"), property: z.string() }),
  /** How a Number looks, by the Property's name. */
  z.object({ what: z.literal("look"), property: z.string() }),
  /** A Formula's line, by the Property's name: what it reads isn't there as it was. */
  z.object({ what: z.literal("formula"), property: z.string() }),
  /** What a Button sets, by the Property's name. */
  z.object({ what: z.literal("sets"), property: z.string() }),
  /** The reminders of a Date, by the Property's name. */
  z.object({ what: z.literal("remind"), property: z.string() }),
  /** When Loom puts today into a Date, by the Property's name. */
  z.object({ what: z.literal("today-when"), property: z.string() }),
  /** What a Status, a Choice or a Checkbox sets by itself, by the Property's name. */
  z.object({ what: z.literal("rules"), property: z.string() }),
  /** What Claude fills in for each row, by the Property's name. */
  z.object({ what: z.literal("fill"), property: z.string() }),
  /** Whether a Property is hidden on a row's page, by its name. */
  z.object({ what: z.literal("hidden"), property: z.string() }),
  /** What a Pages Property may link to, by the Property's name. */
  z.object({ what: z.literal("limit"), property: z.string() }),
  /** One of the values a Property can have, by its name and the Property's: it is used, or was changed. */
  z.object({ what: z.literal("option"), property: z.string(), option: z.string() }),
  /**
   * The name of a value, Property or View that is back: another one has it by now, so
   * it is called `now`. Of a value also its Property's name.
   */
  z.object({
    what: z.literal("renamed"),
    name: z.string(),
    now: z.string(),
    property: z.string().optional(),
  }),
  /** A View, or one of its settings, by its name. */
  z.object({ what: z.literal("view"), view: z.string() }),
  /** Which Date of a Database's is the due date. */
  z.object({ what: z.literal("due-date") }),
  /** That the Page is a Database: it has Properties by now. */
  z.object({ what: z.literal("database") }),
  /** Which Template every new row of a Database starts from. */
  z.object({ what: z.literal("every-template") }),
  /** Which Properties Quick note asks for. */
  z.object({ what: z.literal("quick-entry") }),
  /** How its rows wait for each other. */
  z.object({ what: z.literal("waits") }),
  /** When a Template of a Database's makes rows by itself. */
  z.object({ what: z.literal("repeat") }),
  /** The Page itself, which would have gone into the Trash: someone wrote in it. */
  z.object({ what: z.literal("page") }),
  /** The same for one that nobody wrote in, but that holds a Page which stays. */
  z.object({ what: z.literal("holds") }),
  /** All of the Page: it was deleted since, so nothing in it is changed. */
  z.object({ what: z.literal("trash") }),
]);
export type LeftAlone = z.infer<typeof leftAlone>;

/** Where the Undo of one Page of a turn stands. */
export const undonePage = z.object({
  /** The Page's. */
  id: z.uuid(),
  /** Its title as it was then. */
  title: z.string(),
  /** False once it was done again. */
  undone: z.boolean(),
  /** What the last Undo or Redo left alone. */
  left: z.array(leftAlone),
});
export type UndonePage = z.infer<typeof undonePage>;

/** Loom's name for a turn (`turn-started`). */
export const turnId = z.uuid();
