// Pages: what the person writes in Loom, each in one place. The server owns a
// Page's text: a window sends it the steps the person's typing made, against
// the version it has, and the server puts them in order, keeps them and passes
// them on. What a text is made of is `@loom/pages`, not said here: a document
// and its steps go over the wire as the editor's own JSON.

import { z } from "zod";
import {
  databaseSetup,
  loomTemplate,
  property,
  propertyId,
  rowValues,
  setupEdit,
  storedValue,
} from "./database-setup.ts";
import { liveListOutput } from "./live-list.ts";
import { liveOutput } from "./live.ts";
import { pageIcon } from "./page-icon.ts";
import { maxPageTitle } from "./page-limits.ts";
import { pageStyle, styleEdit, stylePart } from "./page-style.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";
import { leftAlone } from "./turn-undo.ts";
import { workspaceId } from "./workspace.ts";

export const pageId = z.uuid();

/**
 * Where a Page is: directly in a Project, in one of its Workspaces, or in another
 * Page, whose Project and Workspace are then its own too.
 */
export const pagePlace = z.object({
  projectId,
  workspaceId: workspaceId.nullable(),
  parentId: pageId.nullable(),
});
export type PagePlace = z.infer<typeof pagePlace>;

/** Its place, and where it stands among the Pages there: a lower one is further up. */
export const pageSpot = pagePlace.extend({ position: z.number() });
export type PageSpot = z.infer<typeof pageSpot>;

/** At most so many letters of a block are its words. */
export const mostWordsOfPart = 80;
/** What a block says, for the links to it: its first line, cut where that is long. */
const wordsOfPart = z.string().max(mostWordsOfPart);
/** Where a block stands in its Page's text, and what it says there: enough to find it by. */
export const partPlace = z.object({ at: z.int().nonnegative(), words: wordsOfPart });
export type PartPlace = z.infer<typeof partPlace>;
/** A block that a link was copied to, by an id that the text knows nothing of. */
export const pagePart = z.object({
  id: pageId,
  /** What it says now, or what it said last. */
  words: wordsOfPart,
  /** It isn't in the text any more. It is found again once a block says the same, as after an Undo. */
  gone: z.literal(true).optional(),
});
export type PagePart = z.infer<typeof pagePart>;

/** A Page as lists show it, without its text. */
export const page = pageSpot.extend({
  id: pageId,
  /** As typed; empty until the person gives one (`pageTitle` says what to show). */
  title: z.string(),
  /** Null until the person picks one: lists show a plain sign. */
  icon: pageIcon.nullable(),
  /** Whether it is a Database: the Pages directly in it are its rows (`rowsIn`). */
  database: z.boolean(),
  /**
   * Whether it is a Custom block: it shows what the code in its text draws
   * (`blockCode` in `@loom/pages`). Absent for any other Page.
   */
  block: z.literal(true).optional(),
  /**
   * Whether it takes all the width there is, not a column's. It is how the Page is
   * shown, no part of what it says, so no Version has it.
   */
  wide: z.boolean(),
  /**
   * Whether the person locked it: its title, icon, look and text stay as they are until they
   * unlock it. What it holds as a row, its place and its history are theirs all the same, and
   * so is deleting it. A Session changes none of it and doesn't delete it. No Version has it,
   * nor does a copy. Absent for any other Page.
   */
  locked: z.literal(true).optional(),
  /** How it looks, where that isn't as the Theme has it. */
  style: pageStyle.optional(),
  /**
   * The Template it is, by its own id, or the one it is in: the nearest, where one is in
   * another. Absent for any other Page, and only those stand in lists (`outsideTemplates`).
   */
  template: pageId.optional(),
  /**
   * The Pages it links to, each once, in its text or in what it holds as a row. One
   * of them may be in the Trash, or gone for good.
   */
  linksTo: z.array(pageId),
  /** The blocks in its text that a link was copied to. Absent where there are none. */
  parts: z.array(pagePart).optional(),
  /** Milliseconds since the epoch. */
  createdAt: z.int().nonnegative(),
  /** When what it says last changed, not its place; a list hears of typing at most once a minute. */
  updatedAt: z.int().nonnegative(),
});
export type Page = z.infer<typeof page>;

/** What a Page is called everywhere but in its own title field. */
export function pageTitle({ title }: Pick<Page, "title">): string {
  return title.trim() || "Untitled";
}

/** Who made a change to a Page: the person, a Session, or Loom itself. */
export const pageAuthor = z.discriminatedUnion("kind", [
  /** On which Device; absent for the desktop window. */
  z.object({ kind: z.literal("person"), deviceId: z.string().optional() }),
  z.object({ kind: z.literal("session"), sessionId: z.string() }),
  z.object({ kind: z.literal("loom") }),
]);
export type PageAuthor = z.infer<typeof pageAuthor>;

/** The editor's document as JSON (`PageDoc` in `@loom/pages`). */
export const pageDoc = z.looseObject({ type: z.string() });
/** One step of the editor's, as JSON. */
export const pageStep = z.looseObject({ stepType: z.string() });

/** What a Page says, whole: what a Version keeps, as JSON. */
export const pageContent = z.object({
  title: z.string(),
  /** Absent in what was kept before a Page could have one: it had none. */
  icon: pageIcon.nullable().optional(),
  /** Absent where it looks as the Theme has it. */
  style: pageStyle.optional(),
  doc: pageDoc,
  /** What a row holds, by Property. Absent when that is nothing, as in what was kept before Databases. */
  values: rowValues.optional(),
  /** A Database's; absent for any other Page. */
  setup: databaseSetup.optional(),
});
export type PageContent = z.infer<typeof pageContent>;

/** Names one open copy of a Page, so its window knows its own changes when they come back. */
const pageClient = z.string().min(1).max(100);
/**
 * The how manieth change its copy sends, counted from 1. One sent again, because
 * its answer was lost, has the same number, and is made once.
 */
const nthChange = z.int().positive().optional();

/** What one change did. */
export const pageEdit = z.discriminatedUnion("type", [
  /** The Page was made, as this. Its value for the Property `settled` nobody gave: a Task gets a status. */
  z.object({
    type: z.literal("made"),
    content: pageContent.optional(),
    settled: propertyId.optional(),
  }),
  /** Its text, which was at `version` and is `steps.length` further now. */
  z.object({
    type: z.literal("steps"),
    version: z.int().nonnegative(),
    steps: z.array(pageStep).min(1),
  }),
  z.object({ type: z.literal("title"), title: z.string(), before: z.string() }),
  z.object({
    type: z.literal("icon"),
    icon: pageIcon.nullable(),
    before: pageIcon.nullable(),
  }),
  /** One part of how it looks. */
  styleEdit,
  /** What is inside it went along, without a change of its own. */
  z.object({ type: z.literal("moved"), to: pageSpot, before: pageSpot }),
  /** A row's value for one Property; null when it is empty. */
  z.object({
    type: z.literal("value"),
    property: propertyId,
    value: storedValue.nullable(),
    before: storedValue.nullable(),
    /** Nobody gave it: it followed from what the Property can hold (`settled`, `@loom/databases`). */
    settled: z.literal(true).optional(),
  }),
  /** One setting of a Database's. */
  setupEdit,
]);
export type PageEdit = z.infer<typeof pageEdit>;

/** One change to a Page, as the server keeps it and passes it on. */
export const pageChange = z.object({
  /** Later changes have higher ones. */
  id: z.int().positive(),
  at: z.int().nonnegative(),
  by: pageAuthor,
  /** The copy it was made in; null for one made on the server. */
  client: pageClient.nullable(),
  edit: pageEdit,
});
export type PageChange = z.infer<typeof pageChange>;

/**
 * When Loom last went back to a backup. Changes and versions are counted from the
 * backup on again then, so the same number names another text than before.
 */
export const pageRestoredAt = z.int().nullable();

/** A Page's text and title as of its change `changeId`. */
export const pageSnapshot = z.object({
  changeId: z.int().nonnegative(),
  title: z.string(),
  /** The version of the format the document is in (`pageFormat` in `@loom/pages`). */
  format: z.int().positive(),
  doc: pageDoc,
  /** How many steps the document has taken. */
  version: z.int().nonnegative(),
  restoredAt: pageRestoredAt,
});
export type PageSnapshot = z.infer<typeof pageSnapshot>;

/** The most Pages whose glances or openings are asked for at once. */
export const maxGlances = 100;
/** What a card shows of a Page: its cover, or else the first picture in its text, and its first words. */
export const pageGlance = z.object({
  id: pageId,
  picture: z.object({ id: z.string(), name: z.string() }).nullable(),
  words: z.string(),
});
export type PageGlance = z.infer<typeof pageGlance>;

/** What a feed shows of a Page: the blocks it begins with. */
export const pageOpening = z.object({
  id: pageId,
  /** Null for a Page that says nothing. */
  doc: pageDoc.nullable(),
  /** Whether the Page has more than that. */
  goesOn: z.boolean(),
});
export type PageOpening = z.infer<typeof pageOpening>;

export const pageWriteInput = z.object({
  pageId,
  client: pageClient,
  nth: nthChange,
  /** The version the steps were made against. */
  version: z.int().nonnegative(),
  /** That of the snapshot the version goes on from. */
  restoredAt: pageRestoredAt.optional(),
  steps: z.array(pageStep).min(1),
});

const typedTitle = z
  .string()
  .max(maxPageTitle)
  .regex(/^[^\n\r]*$/, { error: "A title is one line" });

export const pageUpdateInput = z.object({
  pageId,
  client: pageClient,
  nth: nthChange,
  title: typedTitle,
});

/** A place for a new Page, and its title when it has one already. */
export const pageCreateInput = pagePlace.extend({
  title: typedTitle.optional(),
  /**
   * Makes it a Database: with one table and no Properties, or from one of Loom's own
   * Templates, which gives it its icon too, and its title where there is none here.
   */
  database: z.union([z.literal(true), loomTemplate]).optional(),
  /** Makes it a Template, for the rows of the Database or the Pages of the Project it is directly in. */
  template: z.literal(true).optional(),
  /**
   * The Template it starts as a copy of. A row without one starts from its Database's
   * `everyTemplate`; with null it is empty all the same.
   */
  from: pageId.nullable().optional(),
  /** For a row: what it holds from the start, whatever a Template says; null for nothing. */
  values: z.record(propertyId, storedValue.nullable()).optional(),
  /** The Page there that it goes right under; on top of what is there where that has gone. */
  under: pageId.optional(),
  /** It opens to be written, and goes again if nothing is (`discard`). */
  draft: z.literal(true).optional(),
});

/** Just beside another Page, among its like. */
export const besidePage = z.object({ beside: pageId, edge: z.enum(["before", "after"]) });
export type BesidePage = z.infer<typeof besidePage>;
/** Where a move leads: into a place, on top of what is there, or just beside another Page. */
export const pageTarget = z.union([z.object({ in: pagePlace }), besidePage]);
export type PageTarget = z.infer<typeof pageTarget>;

/** Blocks that go from one Page's text to another's, both at once. */
export const pageSendBlocksInput = z.object({
  pageId,
  /** The version `steps` were made against, and that of the snapshot it goes on from. */
  version: z.int().nonnegative(),
  restoredAt: pageRestoredAt.optional(),
  /** Take them out of the text, and may leave a link to where they go. */
  steps: z.array(pageStep).min(1),
  /** They alone, as a text of their own. */
  blocks: pageDoc,
  /** To the end of this Page, or into a new one inside the Page they are from. */
  to: z.union([z.object({ pageId }), z.object({ newPage: pageId, title: typedTitle })]),
});

export type PageSendBlocks = z.infer<typeof pageSendBlocksInput>;

/** A Page that was moved, where it is now. */
export const movedPage = page.extend({
  /** Of a row: the Properties it held something for that its new place hasn't, by name. It has the values again once it is back. */
  left: z.array(z.string()),
  /** The single changes that did it (`database.takeBack`). */
  changes: z.array(z.int().positive()),
});
export type MovedPage = z.infer<typeof movedPage>;

/** The most Pages one act moves or deletes. */
export const mostInOneAct = 1000;
const severalPages = z.array(pageId).min(1).max(mostInOneAct);

/** Why a Version was made, where who made it doesn't say enough. */
export const versionReason = z.discriminatedUnion("type", [
  /** The person went back to the Version of `at`. */
  z.object({ type: z.literal("restored"), at: z.int().nonnegative() }),
  /**
   * Loom did something, in the words the history shows: "Moved to Done". The Workspace
   * is the one it did that for.
   */
  z.object({ type: z.literal("did"), what: z.string(), workspaceId: z.string().optional() }),
  /** The person typed on it too, while the Session's turn went on. */
  z.object({ type: z.literal("together") }),
  /** The person took back what the Session's turn had changed, or had it done `again`. */
  z.object({ type: z.literal("undid"), sessionId: z.string(), again: z.boolean() }),
]);
export type VersionReason = z.infer<typeof versionReason>;

const versionId = z.int().positive();

/** A Page as it stood once: after a sitting of the person's, a Session's turn, or one thing Loom did. */
export const pageVersion = z.object({
  /** Later Versions have higher ones. */
  id: versionId,
  /** When its last change was made. */
  at: z.int().nonnegative(),
  by: pageAuthor,
  reason: versionReason.nullable(),
  /** Of a Database: what it changed in the setup, in words, a line for each thing. */
  did: z.array(z.string()).optional(),
});
export type PageVersion = z.infer<typeof pageVersion>;

/** What a Version says, and what the Version before it said. */
export const openedVersion = pageVersion.extend({
  /** The version of the format both documents are in. */
  format: z.int().positive(),
  content: pageContent,
  /** Null for a Page's first Version. */
  before: pageContent.nullable(),
  /**
   * Of a row: the Properties its Database had when this Version was made, in order and
   * as they were then. Its `values` go by them; one that isn't among them belonged to a
   * Property that nobody can name any more.
   */
  properties: z.array(property).optional(),
  /** The same for the Version before it. */
  propertiesBefore: z.array(property).optional(),
});
export type OpenedVersion = z.infer<typeof openedVersion>;

/** A Property that a restore gives an earlier type or earlier values, and what that would take from its rows. */
export const restoreAsks = z.object({
  propertyId,
  property: z.string(),
  type: property.shape.type,
  /** How many rows hold a value now. */
  values: z.int().nonnegative(),
  misfits: z.int().positive(),
  /** Two that differ, as they are shown; one when all are the same. */
  examples: z.array(z.string()).min(1).max(2),
});
export type RestoreAsks = z.infer<typeof restoreAsks>;

/** How long every Version and every single change is kept. */
export const keptWholeDays = 30;

/**
 * From when on every Version and every single change is kept: the start of a
 * day, so that a day is thinned out as a whole. Of an earlier day only the last
 * Version is left.
 */
export function keptWholeSince(now: number): number {
  const today = new Date(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - keptWholeDays).getTime();
}

export const pageContract = defineContract({
  /** Every Page but those in the Trash, kept live, without its text. */
  list: procedure({ permission: "read", callers: ["person"] }).output(liveListOutput(page)),
  /** Makes an empty Page, on top of what is there: a row where that is a Database. */
  create: procedure({ permission: "operate", callers: ["person"] })
    .input(pageCreateInput)
    .output(page),
  /**
   * Makes a Template that is a copy of it, with everything inside it, and answers with
   * that: a row's for its Database, any other Page's for its Project. A row's Status and
   * dates stay behind, and so do the rows of a Database that is copied.
   */
  saveAsTemplate: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(page),
  /**
   * Makes a copy of it right after it, with everything inside it, and answers with that: a
   * row has all its values, and a Database its rows.
   */
  duplicate: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(page),
  /**
   * Fills a Page that says nothing yet with a copy of what is in a Template. Its title,
   * and the values it has as a row, stay.
   */
  startFrom: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId, template: pageId }))
    .output(z.object({ changes: z.array(z.int().positive()) })),
  /**
   * Has a block of its text go by an id, for links to it, or gives the one it has. The block
   * is told as `partPlace` has it; one that isn't there any more is a conflict.
   */
  namePart: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId, place: partPlace }))
    .output(z.object({ part: pageId })),
  /** Where the block of a link is now; null when it is gone, or when no Page has such a part. */
  part: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageId, part: pageId }))
    .output(partPlace.nullable()),
  /** One Page's text and title, then each change to it as it is made. */
  subscribe: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(liveOutput(pageSnapshot, pageChange)),
  /** A glance at each of these. One in the Trash, or that this Loom can't read, is left out. */
  glances: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageIds: z.array(pageId).max(maxGlances) }))
    .output(z.array(pageGlance)),
  /** The code of a Custom block; null for one without any, and for any other Page. */
  blockCode: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(z.string().nullable()),
  /** The Views a Custom block draws, of Databases that aren't in the Trash; those in a Page's text left out. */
  drawsViews: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(z.array(z.object({ databaseId: pageId, viewId: z.uuid() }))),
  /** The opening of each of these. One in the Trash, or that this Loom can't read, is left out. */
  openings: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageIds: z.array(pageId).max(maxGlances) }))
    .output(z.array(pageOpening)),
  /**
   * All it says as Markdown, for the clipboard: as an export writes it, with what a row
   * holds and the rows of Views. Links and pictures lead to Loom at `origin`, where the
   * window that asks has it.
   */
  markdown: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageId, origin: z.url({ protocol: /^https?$/ }) }))
    .output(z.object({ markdown: z.string() })),
  /**
   * Adds steps to the text, all of them or none: not `accepted` when others
   * came first, or Loom went back to a backup since. The caller then takes those (`changesSince`), and sends its own
   * again on top. Sent twice, steps are added once: the version has moved on, and
   * those with a number of their own (`nth`) are `accepted` again.
   */
  write: procedure({ permission: "operate", callers: ["person"] })
    .input(pageWriteInput)
    .output(z.object({ accepted: z.boolean() })),
  /**
   * Takes blocks out of a Page's text and puts them into another's: both, or neither. Not
   * `accepted`, as with `write`, when others came first.
   */
  sendBlocks: procedure({ permission: "operate", callers: ["person"] })
    .input(pageSendBlocksInput)
    .output(
      z.object({
        accepted: z.boolean(),
        /** The single changes that did it (`database.takeBack`). */
        changes: z.array(z.int().positive()),
      }),
    ),
  /** The changes to the text since `version`, or null when they can't be had: take the whole Page. */
  changesSince: procedure({ permission: "read", callers: ["person"] })
    .input(
      z.object({
        pageId,
        version: z.int().nonnegative(),
        restoredAt: pageRestoredAt.optional(),
      }),
    )
    .output(z.array(pageChange).nullable()),
  /** Changes the title. Answers with the change's id. */
  update: procedure({ permission: "operate", callers: ["person"] })
    .input(pageUpdateInput)
    .output(z.object({ changeId: z.int().positive() })),
  /** Gives it another icon, or takes it away. */
  setIcon: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        pageId,
        icon: pageIcon.nullable(),
        client: pageClient.optional(),
        nth: nthChange,
      }),
    )
    .output(page),
  /** Gives it another look in one part, or takes that away. */
  setStyle: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId, change: stylePart }))
    .output(page),
  /** Shows it in all the width there is, or in a column again, on every device. */
  setWide: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId, wide: z.boolean() }))
    .output(page),
  /** Locks it, or unlocks it again, on every device. A Database can't be locked. */
  setLocked: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId, locked: z.boolean() }))
    .output(page),
  /**
   * Ends an open copy whose window can't go on with it: nothing more is taken from
   * it, however late it arrives. Answers how many of its changes were, so that
   * another copy sends the others and no more. Asked again, it answers the same.
   */
  endCopy: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId, client: pageClient }))
    .output(z.object({ taken: z.int().nonnegative() })),
  /**
   * Moves it, with everything inside it. Not into itself, nor into a closed Workspace.
   * Into another Database a row takes the values of each Property that has the same
   * name and type there.
   */
  move: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId, to: pageTarget }))
    .output(movedPage),
  /**
   * Moves several Pages into one place, all or none, on top of what is there and in this
   * order. `left` has the names of the Properties that one or more of them held something for.
   */
  moveSeveral: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageIds: severalPages, to: z.object({ in: pagePlace }) }))
    .output(movedPage.pick({ left: true, changes: true })),
  /** Puts it into the Trash, with everything inside it (`trash.restore` takes it out). */
  remove: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(z.object({ id: pageId })),
  /**
   * Lets go of a Page that was made as a `draft`, for good and without a trace, if it still
   * says what it did then and nothing leads to it. Any other Page stays, and so does one
   * from before Loom was started again.
   */
  discard: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(z.object({ discarded: z.boolean() })),
  /**
   * The same with several, all or none. Many rows of one Database are one entry there;
   * answers with the entries, for `database.takeBack` to `restore`.
   */
  removeSeveral: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageIds: severalPages }))
    .output(z.object({ entries: z.array(z.string()) })),
  /** The Pages that a synced block stands in, but for those in the Trash. */
  withSynced: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ id: z.uuid() }))
    .output(z.array(pageId)),
  /** A Page's Versions, the newest first. The newest is the Page as it is now. */
  versions: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(z.array(pageVersion)),
  /** What one Version says. */
  version: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageId, versionId }))
    .output(openedVersion),
  /**
   * Makes the Page say what a Version said, as a Version of its own; what it said
   * until then is the one before. Does nothing when it says that already. A Database is
   * set up as it was, and its rows follow as when that is done by hand: while more values
   * of a Property don't fit than `emptying` says for it, nothing changes and `asks` says
   * how many. A row holds again what it held, where its Property is still there.
   */
  restore: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        pageId,
        versionId,
        emptying: z.record(propertyId, z.int().nonnegative()).default({}),
      }),
    )
    .output(
      z.object({
        restored: z.boolean(),
        asks: z.array(restoreAsks),
        /** What couldn't be brought back. */
        left: z.array(leftAlone),
        /** The single changes that did it (`database.takeBack`). */
        changes: z.array(z.int().positive()),
      }),
    ),
});
