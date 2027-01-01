// Databases: Pages whose rows, the Pages directly in them, share Properties.
// Making, moving and deleting a Database or a row is the Page's (page.ts); here
// is what it holds besides: its setup and its rows' values
// (database-setup.ts). Names and what a value has to be are checked by the
// server, by the same rules a window has at hand (`@loom/databases`).

import { z } from "zod";
import {
  buttonSet,
  columnWidth,
  databaseSetup,
  day,
  fill,
  formulaLine,
  maxOptionName,
  maxPropertyName,
  maxSets,
  maxViewName,
  option,
  optionColour,
  property,
  propertyId,
  propertyType,
  repeat,
  rowValues,
  statusPart,
  storedValue,
  titleColumn,
  totalKind,
  totalLabel,
  view,
  viewId,
  waits,
  viewLayout,
  viewSettings,
  reminders,
  rules,
  todayWhen,
} from "./database-setup.ts";
import { dateValue } from "./date-value.ts";
import { csvHeader, csvImport, csvPicks } from "./csv-import.ts";
import { liveListOutput } from "./live-list.ts";
import { liveOutput } from "./live.ts";
import { maxPageTitle } from "./page-limits.ts";
import { besidePage, page, pageCreateInput, pageId, pageRestoredAt } from "./page.ts";
import { defineContract, procedure } from "./procedure.ts";
import { leftAlone } from "./turn-undo.ts";

/** What one row holds, all of it. */
export const valuesOfRow = z.object({ page: pageId, values: rowValues });
export type ValuesOfRow = z.infer<typeof valuesOfRow>;

/**
 * A Database's setup, and what its rows hold. Which Pages are its rows, their
 * titles, icons and order are in `page.list`: a row without values here has
 * none, and values of a Page that isn't a row (it may be in the Trash) count for nothing.
 */
export const databaseSnapshot = z.object({ setup: databaseSetup, rows: z.array(valuesOfRow) });
export type DatabaseSnapshot = z.infer<typeof databaseSnapshot>;

/** All that one act changed: the whole setup, when any of it did, and each row whose values did. */
export const databaseDelta = databaseSnapshot.partial();
export type DatabaseDelta = z.infer<typeof databaseDelta>;

/** What Claude is filling in for the rows of a Database (docs/adr/0024), all of it each time. */
export const fillsNow = z.object({
  /** The rows it is at right now. */
  rows: z.array(pageId),
  /** How many wait for it, those included. */
  waiting: z.int().nonnegative(),
  /** How many it couldn't fill in, and why the last of them. They wait until someone asks again. */
  failed: z.object({ rows: z.int().positive(), why: z.string() }).nullable(),
});
export type FillsNow = z.infer<typeof fillsNow>;

/**
 * What there is in a Database, for the Formulas of any other that name it: any Database can
 * link to any. `name` is its title, also while it is in the Trash.
 */
export const databaseListed = z.object({
  id: pageId,
  name: z.string(),
  properties: databaseSetup.shape.properties,
  titleName: databaseSetup.shape.titleName,
});
export type DatabaseListed = z.infer<typeof databaseListed>;

/** A Task, as far as the list of open ones goes by it. What it is called and where it is are in `page.list`. */
export const listedTask = z.object({
  /** Its row. */
  page: pageId,
  databaseId: pageId,
  status: option.shape.id,
  /** When it is due, as its Date has it; null without a day, and in a Database without a due date. */
  due: dateValue.nullable(),
});
export type ListedTask = z.infer<typeof listedTask>;

/** The open Tasks of every Database, in no order: what isn't in the Trash, a closed Workspace, or done. */
export const openTasks = z.object({
  /** The Status of each Database that has one: what its Tasks can be, and what counts as done. */
  statuses: z.array(z.object({ databaseId: pageId, status: property })),
  tasks: z.array(listedTask),
});
export type OpenTasks = z.infer<typeof openTasks>;

/**
 * What changed: all of `statuses` when any of it did, each Task that is another now, and
 * the Pages that are gone from the list. One that was just done comes among `tasks` with
 * its new status, so that whoever has it on the screen can leave it there.
 */
export const openTasksDelta = z.object({
  statuses: openTasks.shape.statuses.optional(),
  tasks: z.array(listedTask),
  gone: z.array(pageId),
});
export type OpenTasksDelta = z.infer<typeof openTasksDelta>;

/** How many rows one call sets values in. */
export const rowsAtOnce = 1000;

const oneLine = /^[^\n\r]*$/;
const propertyName = z
  .string()
  .max(maxPropertyName)
  .regex(oneLine, { error: "A name is one line" });
const optionName = z.string().max(maxOptionName).regex(oneLine, { error: "A name is one line" });
const viewName = z.string().max(maxViewName).regex(oneLine, { error: "A name is one line" });
/** What a Property would lose as another type: how many of its values don't fit there. */
export const propertyFit = z.object({
  /** How many rows hold a value now. */
  values: z.int().nonnegative(),
  misfits: z.int().positive(),
  /** Two that differ, as they are shown; one when all are the same. */
  examples: z.array(z.string()).min(1).max(2),
});
export type PropertyFit = z.infer<typeof propertyFit>;

/** A Property that has another type now, and the one it had. */
export const typeBefore = z.object({
  databaseId: pageId,
  property: property.pick({ id: true, name: true, type: true }),
  was: propertyType,
});
export type TypeBefore = z.infer<typeof typeBefore>;

/** What a Button is to set. */
const sets = z.array(buttonSet).max(maxSets);

/** An option of a Property's. */
const oneOption = z.object({ databaseId: pageId, propertyId, optionId: option.shape.id });

/** What of a View's settings changes: each that is given, whole. */
export const viewPatch = z.object({
  match: viewSettings.shape.match.unwrap().optional(),
  filters: viewSettings.shape.filters.unwrap().optional(),
  sorts: viewSettings.shape.sorts.unwrap().optional(),
  shown: viewSettings.shape.shown.optional(),
  widths: viewSettings.shape.widths.unwrap().optional(),
  wrapped: viewSettings.shape.wrapped.unwrap().optional(),
  layout: viewLayout.optional(),
  by: viewSettings.shape.by.unwrap().optional(),
  folded: viewSettings.shape.folded.unwrap().optional(),
  on: viewSettings.shape.on.unwrap().optional(),
  groups: viewSettings.shape.groups.unwrap().optional(),
  under: viewSettings.shape.under.unwrap().optional(),
  chart: viewSettings.shape.chart.unwrap().optional(),
  gallery: viewSettings.shape.gallery.unwrap().optional(),
  calendar: viewSettings.shape.calendar.unwrap().optional(),
  timeline: viewSettings.shape.timeline.unwrap().optional(),
  tiles: viewSettings.shape.tiles.unwrap().optional(),
  block: viewSettings.shape.block.unwrap().optional(),
  totals: viewSettings.shape.totals.unwrap().optional(),
  colours: viewSettings.shape.colours.unwrap().optional(),
  opens: viewSettings.shape.opens.unwrap().optional(),
});
export type ViewPatch = z.infer<typeof viewPatch>;

/** One column of a View, and what of it changes. The others stay as they are by then. */
export const viewColumn = z.object({
  id: z.union([propertyId, z.literal(titleColumn)]),
  /** One that comes to be shown goes last, unless `before` says where. */
  shown: z.boolean().optional(),
  /** Puts it in front of another one, or with null last. One that isn't shown stays so. */
  before: propertyId.nullable().optional(),
  /** With null it fits what is in it. */
  width: columnWidth.nullable().optional(),
  wrapped: z.boolean().optional(),
  /** What is worked out over its values; with null nothing is. */
  total: totalKind.nullable().optional(),
  /** What that total is called, where it has one; with null Loom names it. */
  label: totalLabel.nullable().optional(),
});
export type ViewColumn = z.infer<typeof viewColumn>;

/** The single changes an act made, for `takeBack`. None where everything was so already. */
const changes = z.array(z.int().positive());
const did = z.object({ changes });

/** The rows that moved on because they wait for those that were changed (docs/adr/0022). */
const along = z.array(pageId).optional();

export const databaseContract = defineContract({
  /** One Database's setup and values, kept live: one delta for each act. */
  subscribe: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ databaseId: pageId }))
    .output(liveOutput(databaseSnapshot, databaseDelta)),
  /** Every Database, those in the Trash too, with its Properties and without its rows, kept live. */
  list: procedure({ permission: "read", callers: ["person"] }).output(
    liveListOutput(databaseListed),
  ),
  /**
   * Makes a Page without text a Database, with one table. What is inside it are
   * its rows from then on. Taking it back works for as long as it has no
   * Properties.
   */
  make: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(did),
  /** Has every new row start from this Template of the Database's, or with null from nothing. */
  setEveryTemplate: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, template: pageId.nullable() }))
    .output(did),
  /** Has Quick note ask for these Properties, in this order, or with null for the first ones. */
  setQuickEntry: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, properties: z.array(propertyId).max(100).nullable() }))
    .output(did),
  /** Has a Template of the Database's make rows by itself, or with null no more. */
  setRepeat: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, template: pageId, repeat: repeat.nullable() }))
    .output(did),
  /**
   * Makes a Template from a row that repeats like this. The row stands for its first day.
   * `changes` are those that made it repeat; to take back all, the Template is deleted too.
   */
  repeatRow: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ pageId, repeat }))
    .output(did.extend({ template: page })),
  /** The Template that made a row by itself, and for which day; null for any other Page. */
  madeBy: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ pageId }))
    .output(z.object({ template: pageId, day }).nullable()),
  /**
   * Adds a Property after the others: called after its type without a name. It
   * shows in `view`, last, and in no View without one. A Status comes with a
   * value for each part, and every row has the first one from then on. A Formula
   * needs its line, and only one that works is taken. `linksTo` and `single` are for Pages.
   */
  addProperty: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        databaseId: pageId,
        name: propertyName.optional(),
        type: propertyType,
        formula: formulaLine.optional(),
        sets: sets.optional(),
        linksTo: pageId.optional(),
        single: z.boolean().optional(),
        /**
         * Shows the other side of a link: the Property of another Database, or of this one,
         * that links to this one alone. It is called after that Database without a name.
         */
        mirrors: propertyId.optional(),
        view: viewId.optional(),
      }),
    )
    .output(did.extend({ property })),
  /**
   * Changes what is given. `linksTo` and `single` are for Pages, and are refused
   * while a row has a link that doesn't fit; null lets it link to any Page again.
   * `sprints` is the Date there that has its rows count as sprints, null for none.
   * `look`, `decimals` and `bar` are a Number's or a Formula's; null for a plain one, all
   * decimals or no bar. `prefix` is what an ID has before its number, null for nothing. `formula` is a Formula's line as it is kept, with ids for names: one
   * that doesn't work is refused. `sets` is all that a Button sets, and `remind` are all the
   * reminders of a Date. `todayWhen` says when Loom puts today into one, null for never.
   * `rules` are all that a Status, a Choice or a Checkbox sets as it becomes a value.
   * `fill` has Claude fill it in for each row, null for no more. `hidden` folds it away on a row's own page.
   */
  changeProperty: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        databaseId: pageId,
        propertyId,
        name: propertyName.optional(),
        linksTo: pageId.nullable().optional(),
        single: z.boolean().optional(),
        sprints: propertyId.nullable().optional(),
        look: property.shape.look.unwrap().nullable().optional(),
        decimals: property.shape.decimals.unwrap().nullable().optional(),
        bar: property.shape.bar.unwrap().nullable().optional(),
        prefix: property.shape.prefix.unwrap().nullable().optional(),
        formula: formulaLine.optional(),
        sets: sets.optional(),
        remind: reminders.optional(),
        todayWhen: todayWhen.nullable().optional(),
        rules: rules.optional(),
        fill: fill.nullable().optional(),
        hidden: z.boolean().optional(),
      }),
    )
    .output(did),
  /**
   * Marks a Date as the one that says when the Database's Tasks are due, in place of any
   * other; with null none is.
   */
  setDueDate: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, propertyId: propertyId.nullable() }))
    .output(did),
  /**
   * Gives a Database of Tasks sprints of so many weeks, the first one from this day: another
   * Database beside it, whose Template makes each next one, a Property that says in which
   * one a Task is, and a View of the current one, `view`.
   */
  addSprints: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, weeks: z.int().min(1).max(8), from: day }))
    .output(did.extend({ sprints: page, view: viewId })),
  /** Has rows wait for others of the Database, and says whether they move on; null for no more. */
  setWaits: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, waits: waits.nullable() }))
    .output(did),
  /** Gives the column of the rows' titles another name, which is no Property's. */
  renameTitle: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, name: propertyName }))
    .output(did),
  /** The open Tasks of every Database, kept live. */
  openTasks: procedure({ permission: "read", callers: ["person"] }).output(
    liveOutput(openTasks, openTasksDelta),
  ),
  /**
   * Gives a Property another type. Its values become that where they fit, and a Choice,
   * Tags or a Status gets a value for each different one. While more values don't fit
   * than `emptying` says, nothing changes and `asks` says how many. Those that don't are
   * empty then, and a copy of the Property as it was goes into the Trash, `kept`.
   */
  changeType: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        databaseId: pageId,
        propertyId,
        type: propertyType,
        emptying: z.int().nonnegative().default(0),
      }),
    )
    .output(did.extend({ asks: propertyFit.nullable(), kept: propertyId.nullable() })),
  /**
   * For a Formula that doesn't work since one of the Properties it reads, itself or through
   * another Formula, has another type: which one, and the type (`was`) it worked with. Null when
   * that isn't why, or isn't known any more (single changes are kept for 30 days).
   */
  typeBefore: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ databaseId: pageId, propertyId }))
    .output(typeBefore.nullable()),
  /**
   * Gives a Property back a type it had, set up as it was. Rows hold again what they held,
   * but for values that were given since: those become that type as in `changeType`, which
   * asks and answers the same way.
   */
  giveTypeBack: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        databaseId: pageId,
        propertyId,
        type: propertyType,
        emptying: z.int().nonnegative().default(0),
      }),
    )
    .output(did.extend({ asks: propertyFit.nullable(), kept: propertyId.nullable() })),
  /** What Claude is filling in for the rows of a Database, kept live. */
  fills: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ databaseId: pageId }))
    .output(liveOutput(fillsNow, fillsNow)),
  /**
   * Has Claude fill in a Property now, for every row where it is empty, and again where it
   * wrote the value itself from something that is another by now. Answers with how many
   * rows it looks at.
   */
  fillRows: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, propertyId }))
    .output(z.object({ rows: z.int().nonnegative() })),
  /** Has Claude leave the rows that wait as they are. */
  stopFilling: procedure({ permission: "operate", callers: ["person"] }).input(
    z.object({ databaseId: pageId }),
  ),
  /** Puts a Property into the Trash with its values (`trash.restore` takes it out). */
  removeProperty: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, propertyId }))
    .output(did),
  /**
   * Adds a value to a Choice, Tags or a Status, after the others; one of a Status
   * needs its `part`. The one that has this name already is given back instead.
   * With `row` that row has it at once, Tags beside those it has.
   */
  addOption: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        databaseId: pageId,
        propertyId,
        name: optionName,
        part: statusPart.optional(),
        row: pageId.optional(),
      }),
    )
    .output(did.extend({ option, along })),
  /**
   * Changes what is given. `before` puts it in front of another one, or with null
   * last; of a Status within its part, which `part` changes. `colour` is for those of a
   * Choice or Tags, null for none.
   */
  changeOption: procedure({ permission: "operate", callers: ["person"] })
    .input(
      oneOption.extend({
        name: optionName.optional(),
        part: statusPart.optional(),
        colour: optionColour.nullable().optional(),
        before: option.shape.id.nullable().optional(),
      }),
    )
    .output(did),
  /**
   * Deletes a value: `rows` rows had it. They lose it; those of a Status have `to`
   * instead, the first one left in its part. The last one of a part stays.
   */
  removeOption: procedure({ permission: "operate", callers: ["person"] })
    .input(oneOption)
    .output(did.extend({ rows: z.int().nonnegative(), to: option.shape.id.nullable() })),
  /**
   * Adds a View after the others that shows every Property, a table unless `layout`
   * says otherwise: "Table", or "Table 2" where that is taken, without a name. A board
   * takes its columns from the Status, or else from the first Choice, and a calendar its
   * days from the due date, or else from the first Date, if there is any.
   */
  addView: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        databaseId: pageId,
        name: viewName.optional(),
        layout: viewLayout.optional(),
      }),
    )
    .output(did.extend({ view })),
  /**
   * Changes what is given of a View. `before` puts it in front of another one, or
   * with null last. A window changes columns by `column`, one at a time, so that two
   * that change different ones both count.
   */
  changeView: procedure({ permission: "operate", callers: ["person"] })
    .input(
      viewPatch.extend({
        databaseId: pageId,
        viewId,
        name: viewName.optional(),
        before: viewId.nullable().optional(),
        column: viewColumn.optional(),
      }),
    )
    .output(did),
  /** Deletes a View, and nothing else. A Database keeps at least one. */
  removeView: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ databaseId: pageId, viewId }))
    .output(did),
  /**
   * Gives rows values, all or none. Null empties one; what isn't named stays. With
   * `to` a row also goes beside another one of its Database, in the same act: a card
   * that is dropped in another column of a board.
   */
  setValues: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        rows: z
          .array(
            z.object({
              page: pageId,
              values: z.record(propertyId, storedValue.nullable()),
              to: besidePage.optional(),
            }),
          )
          .min(1)
          .max(rowsAtOnce),
      }),
    )
    .output(did.extend({ along })),
  /**
   * Fills cells of a table, as they are pasted: titles too, rows for what goes on under the
   * last one, and values that a Choice or Tags lack. A cell that gets such a value has its
   * name in place of an id. All of it or nothing.
   */
  giveCells: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        databaseId: pageId,
        options: z.array(z.object({ propertyId, name: optionName })).max(rowsAtOnce),
        rows: z
          .array(
            z.object({
              page: pageId,
              title: z.string().max(maxPageTitle).optional(),
              values: z.record(propertyId, storedValue.nullable()),
            }),
          )
          .max(rowsAtOnce),
        /** In their order, right under the row `under`, or else on top. */
        added: z
          .array(
            z.object({
              title: z.string().max(maxPageTitle),
              values: z.record(propertyId, storedValue.nullable()),
            }),
          )
          .max(rowsAtOnce),
        under: pageId.optional(),
      }),
    )
    .output(did.extend({ along })),
  /**
   * Presses a Button of a row: the row holds all that it sets, today by the clock of the
   * computer Loom runs on. `values` are those that are another now, by Property: none for
   * a row that held all of it.
   */
  press: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ page: pageId, propertyId }))
    .output(did.extend({ values: z.record(propertyId, storedValue.nullable()), along })),
  /**
   * Takes back what an act changed, by the ids it answered with. What was
   * changed again since stays as it is, and is named in `left`, by Page. The
   * answer's own `changes`, taken back, do the act again. Pages the act made stay, unless it
   * is `withPages`: then they go into the Trash, `trashed` naming their entries there, and
   * `restore` brings those back.
   */
  takeBack: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        changes: changes.max(100_000),
        withPages: z.boolean().default(false),
        restore: z.array(z.string().min(1)).max(100).default([]),
      }),
    )
    .output(
      did.extend({
        left: z.array(z.object({ page: pageId, left: z.array(leftAlone) })),
        trashed: z.array(z.string()),
      }),
    ),
  /** What was picked the last time for a file whose columns have these names; null for a new one. */
  importPicks: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ databaseId: pageId, header: csvHeader }))
    .output(csvPicks.nullable()),
  /**
   * Makes a plain table in a Page's text a Database inside that Page, a row for each of its
   * rows, and puts a View of it in the table's place: both, or neither. Not `accepted`, as
   * with `page.sendBlocks`, when the text isn't at `version` any more.
   */
  fromTable: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        pageId,
        version: z.int().nonnegative(),
        restoredAt: pageRestoredAt.optional(),
        /** Where the table starts in the text. */
        at: z.int().nonnegative(),
      }),
    )
    .output(did.extend({ accepted: z.boolean(), title: z.string() })),
  /**
   * Makes rows of a file's lines, on top, and the Properties and values they need: all or
   * none. They go into the Database `into`, or a new one. They start from no Template. What
   * was picked is kept with the Database for the next file with this header.
   */
  import: procedure({ permission: "operate", callers: ["person"] })
    .input(
      csvImport.extend({
        into: z.union([
          z.object({
            databaseId: pageId,
            /** Where new Properties show; else in its only View, if it has just one. */
            view: viewId.optional(),
          }),
          pageCreateInput.pick({
            projectId: true,
            workspaceId: true,
            parentId: true,
            title: true,
          }),
        ]),
        picked: z.object({ header: csvHeader, picks: csvPicks }).optional(),
      }),
    )
    .output(did.extend({ databaseId: pageId })),
});
