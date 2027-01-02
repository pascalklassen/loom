// What a Database is besides its rows: its Properties and its Views, and the
// values its rows hold. All of them are known by id; a name is only shown.
// The calls that change them are in database.ts, the changes as they are kept
// in page.ts (`pageEdit`).

import { z } from "zod";
import { heldFileText } from "./attachment.ts";
import { clockTime, longestBefore, mostMinutesBefore } from "./date-value.ts";

/** A day, without a time, as "2026-12-28". */
export const day = z.iso.date();
export type Day = z.infer<typeof day>;

export const propertyTypes = [
  "text",
  "number",
  "checkbox",
  "date",
  "web",
  "choice",
  "tags",
  "status",
  "pages",
  "files",
  "formula",
  "button",
  "id",
  "created",
  "edited",
] as const;
export const propertyType = z.enum(propertyTypes);
export type PropertyType = z.infer<typeof propertyType>;

export const maxTextValue = 10_000;
/** How many of its Tags, or links to Pages, one row holds. */
export const maxInValue = 1000;

/**
 * A row's value for a Property: a text in one line, a number, `true` for a
 * ticked Checkbox, a day with what else a Date says (date-value.ts), or a web address. Of a Choice and a Status it is the id
 * of one of their options, of Tags a list of those, and of Pages a list of the ids of
 * Pages, some of which may be in the Trash or gone for good. Of files it is a list too, each
 * an Attachment with its name (`heldFile`). An empty one is
 * null, or not there at all; so are an unticked Checkbox and a list of nothing.
 * What an ID holds is the number Loom gave the row, which nobody changes.
 * What a Formula gives is worked out by whoever looks (`@loom/databases`) and is
 * never a value that is kept or sent, nor is when a row was made or last changed: its Page
 * says that. A Button has none.
 */
export const storedValue = z.union([
  z.number(),
  z.string().max(maxTextValue),
  z.boolean(),
  z.array(z.union([z.uuid(), heldFileText])).max(maxInValue),
]);
export type StoredValue = z.infer<typeof storedValue>;

/** Different from every other Property's, in other Databases too. */
export const propertyId = z.uuid();
export const viewId = z.uuid();

/** What a row holds, by Property. Empty ones are left out. */
export const rowValues = z.record(propertyId, storedValue);
export type RowValues = z.infer<typeof rowValues>;

export const maxPropertyName = 100;

/**
 * What a status counts as, whatever the person calls it: "To do", "In progress"
 * and "Done", in this order. Each of the three always has at least one.
 */
export const statusParts = ["todo", "doing", "done"] as const;
export const statusPart = z.enum(statusParts);
export type StatusPart = z.infer<typeof statusPart>;

export const maxOptionName = 100;
/** How many a Property has at most. */
export const maxOptions = 1000;

/** What a value of a Choice or of Tags can be told apart by, in the order they are offered. */
export const optionColours = [
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
  "pink",
] as const;
export const optionColour = z.enum(optionColours);
export type OptionColour = z.infer<typeof optionColour>;

/** One of the values a Choice, Tags or a Status can have, as the person set them up. */
export const option = z.object({
  /** Different from every other option's, in other Properties too. */
  id: z.uuid(),
  /** A lower one comes first; of a Status, among those of the same part. */
  position: z.number(),
  name: z.string(),
  /** A status's, and only that has one. */
  part: statusPart.optional(),
  /** Of a Choice or of Tags; a status has that of its part. */
  colour: optionColour.optional(),
  /** No row can have it any more; old Versions and Undo still name it. */
  deleted: z.boolean(),
});
export type Option = z.infer<typeof option>;

/** How long the letters before a row's ID can be. */
export const longestPrefix = 10;
/** What stands before the number of an ID, as TASK does in TASK-12. */
export const idPrefix = z.string().max(longestPrefix);

/** How a Number is shown; one without a look is a plain number. */
export const numberLooks = ["percent", "euro", "dollar", "pound"] as const;
export const numberLook = z.enum(numberLooks);
export type NumberLook = z.infer<typeof numberLook>;
/** The most decimals a Number can be set to show. */
export const mostDecimals = 4;
const decimals = z.int().min(0).max(mostDecimals);
const barFull = z.number().positive();

/**
 * A Formula's line as it is kept: with the ids of what it names, which are longer than
 * any name. How long a line may be as the person reads it says `@loom/formula`.
 */
export const formulaLine = z.string().max(250_000);

/** How many Properties one Button sets at most. */
export const maxSets = 50;

/** How far from the day of a press the day can be that it sets. */
export const mostDaysOn = 3650;
/** The day of the press, or the one so many days after it, or before it. */
export const pressDay = z.object({
  today: z.literal(true),
  plus: z.int().min(-mostDaysOn).max(mostDaysOn).optional(),
});
/** So much more than the row holds, or less. Nothing counts as 0. */
export const addedNumber = z.object({ add: z.number() });

/** What a press of a Button does to one Property of its row. */
export const buttonSet = z.object({
  property: propertyId,
  /**
   * What the row holds then: a value, with null nothing, or what is worked out as it is
   * pressed (`givenBy` of `@loom/databases`).
   */
  to: z.union([storedValue, pressDay, addedNumber]).nullable(),
});
export type ButtonSet = z.infer<typeof buttonSet>;
const buttonSets = z.array(buttonSet).max(maxSets);

/** How many rules one Property can have. */
export const maxRules = 50;
/** What a row's other Properties are set to as this one becomes a value (`followingFrom` of `@loom/databases`). */
export const rule = z.strictObject({
  /** The id of a value of a Choice or a Status; of a Checkbox whether it is ticked. */
  becomes: z.union([option.shape.id, z.boolean()]),
  sets: buttonSets,
});
export type Rule = z.infer<typeof rule>;
export const rules = z.array(rule).max(maxRules);

/** How many reminders a Date can have. */
export const maxReminders = 5;
export const reminder = z.union([
  z.strictObject({
    /** So many days before the day; 0 for on it. */
    before: z.int().min(0).max(longestBefore),
    /** At which time, by the clock of the computer Loom runs on. */
    at: clockTime,
  }),
  /** So many minutes before a Date's own time; of one without a time it says nothing. */
  z.strictObject({ minutes: z.int().min(0).max(mostMinutesBefore) }),
]);
export type Reminder = z.infer<typeof reminder>;
export const reminders = z.array(reminder).max(maxReminders);

/** How many Properties one Date can follow. */
export const maxFollowed = 50;
/** When Loom puts today into a Date by itself (`todayIn` of `@loom/databases`). */
export const todayWhen = z.strictObject({
  /** As a row is made that is given no other day. */
  made: z.boolean(),
  /** As one of these is given another value in the row. With all of them empty the Date is too. */
  changed: z.array(propertyId).max(maxFollowed),
});
export type TodayWhen = z.infer<typeof todayWhen>;

/** The longest the person says what Claude is to put into a Property. */
export const maxFillAsk = 2000;
/** Has Claude fill in a Property for each row, from what else the row says (docs/adr/0024). */
export const fill = z.strictObject({
  /** What it is to put there; empty, it goes by the Property's name. */
  ask: z.string().trim().max(maxFillAsk),
});
export type Fill = z.infer<typeof fill>;

/** How many of its former names a Property keeps. */
export const maxNamesKept = 20;

export const property = z.object({
  id: propertyId,
  /** A lower one comes first, on a row's page and in lists of Properties. */
  position: z.number(),
  name: z.string(),
  type: propertyType,
  /** In the Trash: shown nowhere, but Views and Formulas may still name it. */
  deleted: z.boolean(),
  /**
   * Of a Choice, Tags or a Status: its values, deleted ones among them. One that
   * became another type keeps those it had, all deleted, so that old Versions and
   * whoever compares with one of them can still name it.
   */
  options: z.array(option).optional(),
  /** Of Pages: the one Database whose rows it may link to; any Page without it. */
  linksTo: z.uuid().optional(),
  /** Of Pages: whether a row links to one Page at most. */
  single: z.boolean().optional(),
  /**
   * Of Pages: the Property it is the other side of, one of the Database it links to. It
   * holds nothing itself: what it shows are the rows that link here by that one, and what
   * someone gives it is kept in those (`workedOut` of `@loom/databases`).
   */
  mirrors: propertyId.optional(),
  /**
   * Of Pages with a `linksTo`: the rows there are sprints, and this Date of theirs says from
   * when to when (docs/adr/0025). It counts for nothing once it is gone there.
   */
  sprints: propertyId.optional(),
  /** Of a Number, or a Formula that gives one: what it stands for. */
  look: numberLook.optional(),
  /** The same: how many decimals it shows; without it all that there are. */
  decimals: decimals.optional(),
  /** The same: the number at which the bar beside it is full; without it there is no bar. */
  bar: barFull.optional(),
  /** Of an ID: what stands before its number; without it that stands alone. */
  prefix: idPrefix.optional(),
  /** Of a Formula, and each has one. */
  formula: formulaLine.optional(),
  /**
   * Of a Button: what a press sets, each Property once. It may name Properties and values
   * that are gone by now: `setsOf` (`@loom/databases`) says which count.
   */
  sets: buttonSets.optional(),
  /** Of a Date, or a Formula that gives one: when Loom says that a row's day is near, each once. */
  remind: reminders.optional(),
  /**
   * Of a Date that Loom fills in. It may name Properties that are gone by now, which count
   * for nothing.
   */
  todayWhen: todayWhen.optional(),
  /**
   * Of a Status, a Choice or a Checkbox: what Loom sets in the row as it becomes one of its
   * values, one rule for each. What is gone by now is skipped, as with a Button.
   */
  rules: rules.optional(),
  /** Of what Claude can find out from the rest of a row (`takesFill` of `@loom/databases`): that it does. */
  fill: fill.optional(),
  /**
   * The person rarely needs to see it: a row's own page has it folded away, and a new View
   * doesn't show it. The Views there are go by their own choice.
   */
  hidden: z.boolean().optional(),
  /** What it was called before, the last one first: the code of a Custom block may still say that. */
  was: z.array(z.string()).max(maxNamesKept).optional(),
});
export type Property = z.infer<typeof property>;

/** A Property's type, with all that it is set up with: what changes when it becomes another one. */
export const propertyKind = property.omit({
  id: true,
  position: true,
  name: true,
  deleted: true,
  mirrors: true,
  hidden: true,
  was: true,
});
export type PropertyKind = z.infer<typeof propertyKind>;

const { shape: kept } = property;
/**
 * What a Property can be set to beside its name and type, as a change says it: each whole.
 * What one is that a Property doesn't have, and all else about it, says its entry in
 * property-settings.ts (`@loom/databases`).
 */
export const propertySettings = z.object({
  /** With null any Page. It is refused while a row has a link that doesn't fit, as `single` is. */
  linksTo: kept.linksTo.unwrap().nullable(),
  single: kept.single.unwrap(),
  sprints: kept.sprints.unwrap().nullable(),
  look: kept.look.unwrap().nullable(),
  decimals: kept.decimals.unwrap().nullable(),
  bar: kept.bar.unwrap().nullable(),
  prefix: kept.prefix.unwrap().nullable(),
  /** One that doesn't work is refused. */
  formula: kept.formula.unwrap(),
  sets: kept.sets.unwrap(),
  remind: kept.remind.unwrap(),
  /** Null for never. */
  todayWhen: kept.todayWhen.unwrap().nullable(),
  rules: kept.rules.unwrap(),
  /** Null for no more. */
  fill: kept.fill.unwrap().nullable(),
  hidden: kept.hidden.unwrap(),
});
export type PropertySettings = z.infer<typeof propertySettings>;

export const maxViewName = 100;

/** Names the column of the rows' titles, which is no Property's. */
export const titleColumn = "title";
/** What that column is called until the person gives it another name. */
export const plainTitleName = "Title";
/** A Property by its id, or the rows' titles. */
const propertyOrTitle = z.union([propertyId, z.literal(titleColumn)]);

/**
 * What a View can ask of a row's value; which of them a type has says
 * `testsFor` (`@loom/databases`). Days are counted from the day it is. "this-page" is
 * the Page a View stands in, so only one in a Page's text can ask it. The sprints are for a
 * Pages Property that links to some.
 */
export const conditionTests = [
  "is",
  "not",
  "today",
  "before-today",
  "next-7-days",
  "last-30-days",
  "ticked",
  "unticked",
  "empty",
  "filled",
  "this-page",
  "less-than",
  "more-than",
  "exactly",
  "contains",
  "lacks",
  "tomorrow",
  "this-week",
  "next-week",
  "last-month",
  "this-month",
  "next-month",
  "this-year",
  "on",
  "before",
  "after",
  "current-sprint",
  "next-sprint",
  "last-sprint",
] as const;
export const conditionTest = z.enum(conditionTests);
export type ConditionTest = z.infer<typeof conditionTest>;

/** The longest words a condition looks for in a text. */
export const maxWordsAsked = 200;

/** One line of a View's filter. */
export const viewCondition = z.object({
  /** Or `titleColumn`, whose titles are asked what a Text is. */
  property: propertyOrTitle,
  test: conditionTest,
  /**
   * For "is" and "not": one of the Property's options, or a whole part of a Status. For
   * "less-than", "more-than" and "exactly": a number, as a row holds it. For "contains" and
   * "lacks": words, and while there are none the condition counts for nothing. For "on",
   * "before" and "after": a day.
   */
  value: z
    .union([option.shape.id, statusPart, z.number(), z.string().max(maxWordsAsked)])
    .optional(),
});
export type ViewCondition = z.infer<typeof viewCondition>;

/** Whether all of some conditions have to be true, or any of them. */
export const filterMatch = z.enum(["all", "any"]);

/** Conditions of a View's filter that count as one of its lines: "due today or without a day". */
export const conditionGroup = z.object({
  match: filterMatch,
  filters: z.array(viewCondition).min(1).max(100),
});
export type ConditionGroup = z.infer<typeof conditionGroup>;

/**
 * A line of a View's filter. No group is in another one: with the View's own `match` around
 * them, one step in says whatever "and" and "or" can.
 */
export const viewFilter = z.union([viewCondition, conditionGroup]);
export type ViewFilter = z.infer<typeof viewFilter>;

/** What a rule can give a row: a fill, or for "faint" a text that steps back. */
export const rowColours = ["red", "amber", "green", "faint"] as const;
export const rowColour = z.enum(rowColours);
export type RowColour = z.infer<typeof rowColour>;

/** One rule of a View's colours: the rows for which the condition holds have this one. */
export const viewColour = viewCondition.extend({ colour: rowColour });
export type ViewColour = z.infer<typeof viewColour>;

export const viewSort = z.object({
  property: propertyOrTitle,
  /** The other way round: the largest, the latest, the last in the person's order first. */
  down: z.boolean(),
});
export type ViewSort = z.infer<typeof viewSort>;

/** Under this many pixels a column says nothing any more. */
export const narrowestColumn = 80;
export const widestColumn = 2000;
export const columnWidth = z.int().min(narrowestColumn).max(widestColumn);

/**
 * A table; a list: each row a line, its values at the end of it; a board: a column for each value of a Status or a Choice, with the rows as cards;
 * a calendar: a month with the rows on their days; figures: its totals alone, large; a
 * chart: its totals drawn, one group beside the other; or custom: its rows as a Custom block draws them.
 */
export const viewLayouts = [
  "table",
  "list",
  "board",
  "gallery",
  "calendar",
  "timeline",
  "feed",
  "figures",
  "chart",
  "dashboard",
  "custom",
] as const;
export const viewLayout = z.enum(viewLayouts);
export type ViewLayout = z.infer<typeof viewLayout>;

/** Names a board's column of the rows without a value, which is no option's. */
export const noValueColumn = "none";

/** How the days of a Date go together where rows are put in groups by it. */
export const groupSteps = ["day", "week", "month", "quarter", "year"] as const;
export const groupStep = z.enum(groupSteps);
export type GroupStep = z.infer<typeof groupStep>;

/** What puts a View's rows together in groups. */
export const viewGroups = z.object({
  property: propertyId,
  /** Of a Date, and only that has one; without it the days of a month go together. */
  step: groupStep.optional(),
});
export type ViewGroups = z.infer<typeof viewGroups>;

/** Bars, a line from group to group, or how much of the whole each group is. */
export const chartKinds = ["bars", "line", "parts"] as const;
export const chartKind = z.enum(chartKinds);
export type ChartKind = z.infer<typeof chartKind>;

/** How a chart draws what a View's `totals` come to for each of its `groups`. */
export const viewChart = z.object({
  kind: chartKind,
  /** Whether each group has the rows of all before it too, so that a sum grows from one to the next. */
  running: z.boolean(),
});
export type ViewChart = z.infer<typeof viewChart>;

/** How large the cards of a gallery are. */
export const cardSizes = ["small", "medium", "large"] as const;
export const cardSize = z.enum(cardSizes);
export type CardSize = z.infer<typeof cardSize>;

/** How a gallery draws its cards. */
export const viewGallery = z.object({
  size: cardSize,
  /** Whether each shows the first picture in its Page, or else its first words. */
  preview: z.boolean(),
});
export type ViewGallery = z.infer<typeof viewGallery>;

/** How much time a calendar shows at once: a week has the hours of its days. */
export const calendarSteps = ["month", "week"] as const;
export const calendarStep = z.enum(calendarSteps);
export type CalendarStep = z.infer<typeof calendarStep>;

/** How a calendar draws its days. */
export const viewCalendar = z.object({ step: calendarStep });

/**
 * How a row of a View opens: in a panel at the side of its list, in the center over that, or
 * as a page of its own.
 */
export const rowOpenings = ["side", "center", "page"] as const;
export const rowOpening = z.enum(rowOpenings);
export type RowOpening = z.infer<typeof rowOpening>;

/** How much time a timeline shows at once. */
export const timelineSteps = ["week", "month", "quarter", "year"] as const;
export const timelineStep = z.enum(timelineSteps);
export type TimelineStep = z.infer<typeof timelineStep>;

/** How a timeline draws its rows. */
export const viewTimeline = z.object({
  /** The Date a row goes on until, or a Formula that gives one. It begins `on` its day; without this it is that day alone. */
  until: propertyId.nullable(),
  step: timelineStep,
});
export type ViewTimeline = z.infer<typeof viewTimeline>;

/** One View on a dashboard, which is another one of the same Database. */
export const viewTile = z.object({
  view: viewId,
  /** Over the whole width, not half of it. */
  wide: z.boolean(),
});
export type ViewTile = z.infer<typeof viewTile>;

/**
 * One group: the id of an option or of a Page, "true" or "false", the first day of the
 * days that go together, or `noValueColumn`. A board's columns are groups by their option.
 */
export const groupKey = z.string().min(1).max(40);

/** What can be worked out over the rows of a View; which of them a type has says `totalsFor` (`@loom/databases`). */
export const totalKinds = [
  "count",
  "filled",
  "empty",
  "sum",
  "average",
  "smallest",
  "largest",
  "earliest",
  "latest",
  "ticked",
  "values",
] as const;
export const totalKind = z.enum(totalKinds);
export type TotalKind = z.infer<typeof totalKind>;

export const maxTotalLabel = 100;
/** What the person calls a total: one line that says something. */
export const totalLabel = z.string().trim().min(1).max(maxTotalLabel);

/** One total: of a Property's values, or of the rows themselves by `titleColumn`. */
export const viewTotal = z.object({
  property: propertyOrTitle,
  total: totalKind,
  /** What the person calls it; without it Loom names it by its Property. */
  label: totalLabel.optional(),
});
export type ViewTotal = z.infer<typeof viewTotal>;

/** What of a View its own page and one in a Page's text set up alike. */
export const viewSettings = z.object({
  layout: viewLayout.default("table"),
  /** Of a board: the Status or the Choice whose values are its columns. */
  by: propertyId.nullable().default(null),
  /** The columns of a board, or the groups of a table, that are folded down to their name. */
  folded: z
    .array(groupKey)
    .max(maxOptions + 1)
    .default([]),
  /** Whether a row has to fit all of the filter's lines, or any of them. */
  match: filterMatch.default("all"),
  filters: z.array(viewFilter).max(100).default([]),
  /** The first one counts, the next where rows tie. None: the order by hand. */
  sorts: z.array(viewSort).max(100).default([]),
  /** The Properties it shows beside the title, in order. */
  shown: z.array(propertyId),
  /** In pixels, by the Property's id or `titleColumn`; a column without one fits what is in it. */
  widths: z.record(propertyOrTitle, columnWidth).default({}),
  /** Of a table: the columns whose words go on in a next line instead of ending in "…". */
  wrapped: z.array(propertyOrTitle).max(1000).default([]),
  /**
   * Of a calendar: the Date whose days its rows stand on, or a Formula that gives one. Of a
   * timeline: the one its rows begin on.
   */
  on: propertyId.nullable().default(null),
  /** What puts the rows of a table together, each group with totals of its own; what stands along a chart. */
  groups: viewGroups.nullable().default(null),
  /**
   * Of a table or a list: the Pages Property that says under which row of the same Database
   * each one stands. It links to one Page at most.
   */
  under: propertyId.nullable().default(null),
  /** Of a chart: how it draws the totals of those groups. */
  chart: viewChart.default({ kind: "bars", running: false }),
  /** Of a gallery: how it draws its cards. */
  gallery: viewGallery.default({ size: "medium", preview: true }),
  /** Of a calendar: how much of it shows. */
  calendar: viewCalendar.default({ step: "month" }),
  /** Of a timeline: until when its rows go on, and how much of it shows. */
  timeline: viewTimeline.default({ until: null, step: "month" }),
  /** Of a dashboard: the Views it shows, in order. One that is gone, or a dashboard too by now, is skipped. */
  tiles: z.array(viewTile).max(50).default([]),
  /**
   * Of a custom one: the Page of the Custom block that draws its rows. It may be in the
   * Trash or gone by now.
   */
  block: z.uuid().nullable().default(null),
  /** What is worked out over the rows, in order, once for each Property. */
  totals: z.array(viewTotal).max(100).default([]),
  /** Which rows have a colour. The first rule that holds for a row counts. */
  colours: z.array(viewColour).max(100).default([]),
  /** How its rows open; null for the way that is usual for its layout. */
  opens: rowOpening.nullable().default(null),
});
export type ViewSettings = z.infer<typeof viewSettings>;

export const view = viewSettings.extend({
  id: viewId,
  /** A lower one comes first; the first one opens first. */
  position: z.number(),
  name: z.string(),
});
export type View = z.infer<typeof view>;

/** The most Views that one block of a Page's text has. */
export const maxViewsInBlock = 50;
/** One line that says something. */
const nameInBlock = z.string().trim().min(1).max(maxViewName);
/** A View beside the first one of a block in a Page's text. */
const viewInBlock = viewSettings.extend({ name: nameInBlock });

/** The Views of a Database that a block in a Page's text shows, one at a time: the first one, and `more`. */
export const viewBlockSettings = viewSettings.extend({
  /** What the first one is called; without a name it goes by its layout. */
  name: nameInBlock.nullable().default(null),
  /** The others, in order. A setting that Loom didn't have yet when one was kept isn't in it. */
  more: z
    .array(viewInBlock)
    .max(maxViewsInBlock - 1)
    .default([]),
  /** Whether only the rows show, without the line of Views, Filter, Sort and New over them. */
  hidesControls: z.boolean().default(false),
});
export type ViewBlockSettings = z.infer<typeof viewBlockSettings>;

/** The longest words a button for new rows has on it. */
export const maxNewRowLabel = 80;
/** The most a button for new rows asks for, a title included. */
export const maxNewRowAsks = 30;

/** A button for new rows in a Page's text, beside the Database it is for. */
export const newRowSettings = z.object({
  /** What it says; empty, it names the Database. */
  label: z.string().max(maxNewRowLabel).default(""),
  /**
   * What it asks for, in order, by the Properties' ids; `titleColumn` is the title. Null is
   * the title and what Quick note asks for (`newRowAsks` in `@loom/databases`).
   */
  asks: z.array(propertyOrTitle).max(maxNewRowAsks).nullable().default(null),
  /** The Template its rows start from, by its Page's id; null, or gone, is the one of every new row. */
  template: z.uuid().nullable().default(null),
});
export type NewRowSettings = z.infer<typeof newRowSettings>;

/** The most days that a row is made before its own. */
export const longestAhead = 365;
/** Which rows of another Database a Template makes rows for, and what those get from there. */
export const repeatedFor = z.object({
  /** The Property for Pages that links a row to the one it is for: to those of its `linksTo`. */
  by: propertyId,
  /**
   * What there says when it begins, a Date or a Formula that gives one: it counts instead of
   * `from`, also for the day of the week, the month or the year where none is given.
   */
  begins: propertyId.optional(),
  /** What there says on which day it ends at the latest. */
  ends: propertyId.optional(),
  /** What a row takes over: the value for `property` is the one of `from` there. */
  takes: z
    .array(z.object({ property: propertyId, from: propertyId }))
    .max(maxInValue)
    .optional(),
});
export type RepeatedFor = z.infer<typeof repeatedFor>;

/** When a Template makes a row by itself. Which days those are says `plannedDays` (`@loom/databases`). */
export const repeat = z.object({
  /** Every so many of these. */
  every: z.int().min(1).max(999),
  unit: z.enum(["day", "week", "month", "year"]),
  /** Of weeks: on which weekdays, Monday as 1. */
  weekdays: z.array(z.int().min(1).max(7)).min(1).max(7).optional(),
  /** Of months: on which day; a month without it takes its last one. */
  monthday: z.int().min(1).max(31).optional(),
  /** Not before this day, which is also the one of the year. */
  from: day,
  /** The last day it may be; without one it goes on for good. */
  until: day.optional(),
  /** The Date that says in a row which day it is for. It may be in the Trash by now, and is left out then. */
  date: propertyId.optional(),
  /** How many days before its own a row is made. */
  ahead: z.int().min(0).max(longestAhead),
  /** Has it make rows for each row of another Database, by what that holds, instead of its own. */
  each: repeatedFor.optional(),
});
export type Repeat = z.infer<typeof repeat>;

/**
 * How rows wait for others of their Database (docs/adr/0022): `by` is the Pages Property that
 * links each to those it waits for. `moves` has the Date that says when a row begins, and
 * the one that says when it ends where that is another: by them a row moves on as one it
 * waits for comes to end later. Null where they stay.
 */
export const waits = z.object({
  by: propertyId,
  moves: z.object({ from: propertyId, until: propertyId.nullable() }).nullable(),
});
export type Waits = z.infer<typeof waits>;

/** How a Database is set up: all of its Properties and Views, each in order. */
export const databaseSetup = z.object({
  properties: z.array(property),
  /** At least one. */
  views: z.array(view),
  /**
   * The Template every new row starts from, by its Page's id. It may be in the Trash or
   * elsewhere by now, and counts for nothing then (`everyTemplateOf`).
   */
  everyTemplate: z.uuid().optional(),
  /**
   * The Date that says when its Tasks are due, by the mark the person put on it, or a
   * Formula that gives one. It may be in the Trash or of another type by now: `dueDateOf` (`@loom/databases`) says
   * whether it counts.
   */
  dueDate: propertyId.optional(),
  /** What the person calls the column of the rows' titles; `plainTitleName` without it. */
  titleName: z.string().optional(),
  /**
   * The Templates that make rows by themselves (docs/adr/0011), by their Pages' ids. One may
   * be in the Trash or elsewhere by now, and makes none then.
   */
  repeats: z.array(repeat.extend({ template: z.uuid() })).optional(),
  /**
   * What Quick note asks for when it makes a row, in order, beside the title. Without it
   * that is up to Loom: `quickEntryOf` (`@loom/databases`) says what it comes to.
   */
  quickEntry: z.array(propertyId).optional(),
  /** What of it is in the Trash, or of another type by now, is passed over (`waitsOf`). */
  waits: waits.optional(),
});
export type DatabaseSetup = z.infer<typeof databaseSetup>;

/**
 * Loom's own Templates (docs/adr/0005). Each makes an ordinary Database; what is in it
 * says `loomTemplates` (`@loom/databases`).
 */
export const loomTemplate = z.enum(["tasks", "daily-notes", "reading-list"]);
export type LoomTemplate = z.infer<typeof loomTemplate>;

const setting = <Of extends string, Field extends string, Value extends z.ZodType>(
  of: Of,
  field: Field,
  value: Value,
) =>
  z.object({
    type: z.literal("setup"),
    of: z.literal(of),
    /** Of what it is a setting: the Page of the Database, the Property, the option, the View, the Template. */
    id: z.uuid(),
    field: z.literal(field),
    to: value,
    before: value,
  });

/** One of an option of the Property `in`. */
const optionSetting = <Field extends string, Value extends z.ZodType>(field: Field, value: Value) =>
  setting("option", field, value).extend({ in: propertyId });

const viewSetting = <Field extends keyof ViewSettings>(field: Field) =>
  setting("view", field, viewSettings.shape[field]);

const propertySetting = <Field extends keyof PropertySettings>(field: Field) =>
  setting("property", field, propertySettings.shape[field]);
type PropertySettingEdit = {
  [
    Field in keyof PropertySettings
  ]: (typeof propertySettings.shape)[Field] extends infer Value extends z.ZodType
    ? ReturnType<typeof setting<"property", Field, Value>>
    : never;
}[keyof PropertySettings];
const propertySettingEdits = (
  Object.keys(propertySettings.shape) as (keyof PropertySettings)[]
).map((field) => propertySetting(field) as PropertySettingEdit);

/**
 * One setting of a Database's, changed. "there" makes the thing as a whole, or
 * with null takes it away. The newest one wins, setting by setting, so two
 * windows that change different ones don't disturb each other.
 */
export const setupEdit = z.discriminatedUnion("of", [
  z.discriminatedUnion("field", [
    setting("database", "there", databaseSetup.nullable()),
    setting("database", "everyTemplate", z.uuid().nullable()),
    setting("database", "dueDate", propertyId.nullable()),
    setting("database", "titleName", z.string().nullable()),
    setting("database", "quickEntry", z.array(propertyId).nullable()),
    setting("database", "waits", waits.nullable()),
  ]),
  z.discriminatedUnion("field", [
    setting("property", "there", property.nullable()).extend({
      /** What it starts with: what the rows hold for this other one as it is made. */
      copies: propertyId.optional(),
    }),
    setting("property", "name", z.string()),
    /** What its rows hold follows, each with a change of its own. */
    setting("property", "type", propertyKind),
    /** Whether it is in the Trash. */
    setting("property", "deleted", z.boolean()),
    ...propertySettingEdits,
  ]),
  z.discriminatedUnion("field", [
    optionSetting("there", option.nullable()),
    optionSetting("name", z.string()),
    optionSetting("part", statusPart),
    optionSetting("position", z.number()),
    optionSetting("colour", optionColour.nullable()),
  ]),
  z.discriminatedUnion("field", [
    setting("view", "there", view.nullable()),
    setting("view", "name", z.string()),
    setting("view", "position", z.number()),
    viewSetting("match"),
    viewSetting("filters"),
    viewSetting("sorts"),
    viewSetting("shown"),
    viewSetting("widths"),
    viewSetting("wrapped"),
    viewSetting("layout"),
    viewSetting("by"),
    viewSetting("folded"),
    viewSetting("on"),
    viewSetting("groups"),
    viewSetting("under"),
    viewSetting("chart"),
    viewSetting("gallery"),
    viewSetting("calendar"),
    viewSetting("timeline"),
    viewSetting("tiles"),
    viewSetting("block"),
    viewSetting("totals"),
    viewSetting("colours"),
    viewSetting("opens"),
  ]),
  /** What it is told by is the Database's, as every row it makes is. */
  z.discriminatedUnion("field", [setting("template", "repeat", repeat.nullable())]),
]);
export type SetupEdit = z.infer<typeof setupEdit>;
