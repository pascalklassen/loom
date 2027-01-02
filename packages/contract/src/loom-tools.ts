// Loom's own tools, which it hands to the agent of each Session: what they are
// called and what they take. An agent reads the descriptions here to know how to
// call one; a window reads a call's input to say in the chat what Claude did.
// What a tool does is the server's (apps/server/src/tools).

import { z } from "zod";
import { csvDays, csvDelimiter, csvNumbers, csvPicks, maxCsvColumns } from "./csv-import.ts";
import {
  columnWidth,
  conditionTest,
  day,
  maxOptionName,
  maxOptions,
  maxPropertyName,
  maxRules,
  maxSets,
  maxTextValue,
  maxViewName,
  maxWordsAsked,
  mostDecimals,
  idPrefix,
  numberLook,
  optionColour,
  propertyType,
  reminders,
  maxFillAsk,
  maxFollowed,
  maxNewRowAsks,
  newRowSettings,
  calendarStep,
  cardSize,
  chartKind,
  groupStep,
  repeat,
  statusPart,
  timelineStep,
  totalKind,
  totalLabel,
  rowColour,
  rowOpening,
  viewColour,
  filterMatch,
  viewCondition,
  viewLayout,
} from "./database-setup.ts";
import { maxPageIcon, maxPageTitle } from "./page-limits.ts";
import {
  figureLook,
  figureWidth,
  pageButtons,
  pageCharts,
  pageTitleLook,
  maxFigureLooks,
  figureCalled,
  boxFill,
  boxLook,
  cardsOn,
  coverHeight,
  gradientColours,
  lookName,
  maxLooks,
  pageCards,
  pageCover,
  pageDividers,
  pageFigures,
  pageHeadings,
  pageStyle,
  pageTables,
  styleColour,
  styleEdit,
  styleFont,
  styleSize,
  styleTint,
} from "./page-style.ts";
import { maxPhotoWords, photoColours, photoId } from "./photo.ts";

/** Loom's MCP server, as an agent knows it. */
export const loomServerName = "loom";

const words = z
  .string()
  .max(500)
  .describe(
    "Words to look for, in any order. All of them have to be in the Page. Words in quotes have to stand together there.",
  );
const pageAddress = (what: string) =>
  z.string().max(500).describe(`${what}, by its address, such as /pages/<id>.`);
const whole = z.int().max(1_000_000);

/**
 * What an agent reads when it needs it, with `read`, and isn't told from the start: every chat
 * would pay for it, and Claude Code cuts a description that is too long.
 */
export const loomGuides = [
  "text",
  "views",
  "properties",
  "templates",
  "style",
  "custom-blocks",
] as const;
export type LoomGuide = (typeof loomGuides)[number];

/**
 * Leaves what stands here to a guide: an agent is told only the names of its parts
 * (apps/server/src/agents/told-input.ts). It is checked all the same.
 */
const inGuide = <Schema extends z.ZodType>(guide: LoomGuide, schema: Schema): Schema =>
  schema.meta({ guide });

/** How many Pages one call changes, all of them or none. */
export const pagesAtOnce = 50;
const markdown = z.string().max(500_000);
const newTitle = z.string().max(maxPageTitle);
/** Not `pageIcon`: what an icon can be is said by the tool, in words for an agent. */
const icon = z.string().max(maxPageIcon);
const whichIcon =
  "one emoji, or one of Google's Material Symbols by its name, such as “:rocket:”, or in a color, “:rocket/blue:”";
const cover = z.strictObject({
  picture: z
    .string()
    .max(2000)
    .optional()
    .describe(
      "A picture: its address in a Page as read gives it, /attachments/<id>/<name>, or the path of one in this chat's Worktree or in the person's message. Never a web address.",
    ),
  photo: photoId
    .optional()
    .describe("Instead of a picture, a photo that find_photos found in this chat, by its number."),
  gradient: gradientColours
    .optional()
    .describe("Instead of a picture, two to four colors that run into each other: “#d9e4ec”."),
  angle: z
    .int()
    .min(0)
    .max(359)
    .optional()
    .describe("Where a gradient leads, in degrees: 90 is to the right, 180 down. 135 by default."),
  height: coverHeight.optional().describe("How high it stands; “medium” by default."),
  at: z
    .int()
    .min(0)
    .max(100)
    .optional()
    .describe(
      "Which part of a picture shows, since it is cut to a wide strip: 0 its top, 50 its middle, 100 its bottom. Look at the picture first.",
    ),
});
const colored = z.enum(["theme", "colored"]).optional();
const boxColour = boxLook.shape.colour
  .optional()
  .describe("“main” for the main color, “quiet” for a gray, or a color; “main” by default.");
const boxFilled = boxFill
  .optional()
  .describe(
    "How much of that color lies behind it: “full” is all of it, a solid tile whose words Loom sets in white or in black, whichever reads well. “soft” by default.",
  );
const ofItsOwn = "Null for as it is around it.";
const chartColors = pageCharts.shape.colours
  .nullable()
  .optional()
  .describe(
    "The colors of charts, in the order of their bars, lines or parts. Pick ones that are easy to tell apart. Null for the Theme's.",
  );
const ofButtons = z
  .strictObject({
    color: pageButtons.shape.colour
      .optional()
      .describe("“main” for the main color of where it stands, “quiet”, or a color."),
    kind: pageButtons.shape.kind
      .optional()
      .describe("All of that color, a pale one, a line around it, or its words alone."),
    corners: pageButtons.shape.corners
      .nullable()
      .describe("How round they are, in pixels, 28 at most; null for the Theme's."),
  })
  .nullable()
  .optional();
/** How a look is given: what is left out stays as it was, and is as it is around it for a new one. */
const aBox = z.strictObject({
  color: boxColour,
  fill: boxFilled,
  gradient: gradientColours
    .nullable()
    .optional()
    .describe(
      "In place of the fill, two to four colors that run into each other: [“#0f4a3c”, “#2f7f79”]. Words on it stay readable. Null for none.",
    ),
  angle: z
    .int()
    .min(0)
    .max(359)
    .optional()
    .describe(
      "Where the gradient leads, in degrees: 90 is to the right, 180 down. 135 by default.",
    ),
  edge: boxLook.shape.edge
    .optional()
    .describe(
      "A line around it, a thick one down its “side”, or one across its “top” or its “bottom”; “none” by default. A divider with this look is drawn by it too: thin, strong, dashed or dotted.",
    ),
  words: colored.describe(
    "Whether its words and headings are in that color too; “theme” by default.",
  ),
  corners: boxLook.shape.corners
    .nullable()
    .describe(`How round they are, in pixels, 28 at most. ${ofItsOwn}`),
  shadow: boxLook.shape.shadow.nullable().describe("What it throws on the page; none by default."),
  spacing: boxLook.shape.spacing.nullable().describe("The room between its edge and its words."),
  font: boxLook.shape.font.nullable().describe(ofItsOwn),
  size: boxLook.shape.size
    .nullable()
    .describe(
      `Of its words and its headings: “huge” is for a few words or one number. ${ofItsOwn}`,
    ),
  weight: boxLook.shape.weight.nullable().describe(ofItsOwn),
  align: boxLook.shape.align.nullable().describe(ofItsOwn),
  charts: chartColors,
  buttons: ofButtons.describe("The buttons in it; null for those of the Page."),
});
const aFigure = z.strictObject({
  color: boxColour,
  fill: boxFilled,
  edge: figureLook.shape.edge
    .optional()
    .describe("A line around it, or “side” for a thick one down its left; “none” by default."),
  words: colored.describe("Whether the number is in that color too; “colored” by default."),
});
const ofWords = {
  color: pageTitleLook.shape.colour
    .optional()
    .describe("“theme”, “main” for the main color, “quiet”, or a color."),
  size: pageTitleLook.shape.size.optional(),
  weight: pageTitleLook.shape.weight.optional(),
  font: pageTitleLook.shape.font.nullable().describe("Null for that of the Page."),
  align: pageTitleLook.shape.align.nullable(),
};
const howItLooks = z.strictObject({
  color: styleColour
    .nullable()
    .optional()
    .describe(
      "Its main color, of links, buttons, charts and what is tinted: “#3d7ea6”. Null for the Theme's. Any will do: Loom makes it lighter or darker where words would be hard to read, in light and in dark.",
    ),
  tint: styleTint
    .optional()
    .describe("How much of that color lies in the page behind the words; “soft” by default."),
  font: styleFont.optional().describe("Of its title and its text; “theme” for the Theme's."),
  textSize: styleSize.optional(),
  title: z
    .strictObject(ofWords)
    .nullable()
    .optional()
    .describe("The Page's title, over its text; null for the Theme's."),
  headings: z
    .strictObject({
      ...ofWords,
      mark: pageHeadings.shape.mark
        .optional()
        .describe("A line under each, a band behind it, or none."),
    })
    .nullable()
    .optional()
    .describe(
      "All headings in its text; null for the Theme's. A single one gets a look from `looks`, as any block does.",
    ),
  cards: z
    .strictObject({
      on: z
        .array(cardsOn)
        .min(1)
        .max(3)
        .optional()
        .describe(
          "What stands in cards: columns, folds (sections that fold) and views (of Databases, in the text); columns and views by default.",
        ),
      fill: pageCards.shape.fill.optional(),
      edge: pageCards.shape.edge.optional(),
      corners: pageCards.shape.corners.optional().describe("How round they are, in pixels."),
      spacing: pageCards.shape.spacing.optional(),
      shadow: pageCards.shape.shadow.nullable(),
    })
    .nullable()
    .optional()
    .describe("Null for no cards."),
  callouts: aBox.nullable().optional().describe("How every callout in its text is drawn."),
  dividers: z
    .strictObject({
      color: pageDividers.shape.colour.optional(),
      line: pageDividers.shape.line.optional(),
    })
    .nullable()
    .optional(),
  tables: z
    .strictObject({
      color: pageTables.shape.colour
        .optional()
        .describe("Of the names over the columns, their fill and their line."),
      fill: boxFill.optional(),
      line: pageTables.shape.line.optional().describe("The line under the names."),
      rows: pageTables.shape.rows.nullable().describe("The lines between rows."),
      stripes: z.boolean().optional().describe("Whether every other row has a fill."),
      databases: z
        .boolean()
        .optional()
        .describe(
          "Whether the tables of Databases look so too, and not just those written in the text; false by default. A row that a rule of its View colors keeps that color.",
        ),
    })
    .nullable()
    .optional()
    .describe("The tables in its text: the names over their columns, and their rows."),
  figures: z
    .strictObject({
      color: pageFigures.shape.colour.optional().describe("Of the numbers."),
      standsOut: pageFigures.shape.standsOut
        .optional()
        .describe("The one figure that matters most, by its name as the View shows it."),
      cards: z
        .boolean()
        .optional()
        .describe(
          "Whether each figure stands in a card of its own, beside the others, in place of one card around them all. The cards look as `cards` says.",
        ),
      each: z
        .record(figureCalled, aFigure.nullable())
        .optional()
        .describe(
          `Single figures that look their own way, by their names as the View shows them: {"Free this month": {"fill": "full"}, "Still to pay": {"color": "#b3541e", "fill": "none"}}. Those that aren't named stay; null takes one away. At most ${maxFigureLooks}.`,
        ),
      widths: z
        .record(figureCalled, figureWidth.nullable())
        .optional()
        .describe(
          `How wide single figures are, in twelfths of a row, 2 at least, by their names: {"Free this month": 6} beside two others makes that one half as wide as the row and the others a quarter each. Once one has a width, those without take 3. Loom fills each row, and puts fewer side by side where there is less room. null takes one away. At most ${maxFigureLooks}.`,
        ),
    })
    .nullable()
    .optional()
    .describe("The Views in its text that are figures."),
  charts: chartColors,
  buttons: ofButtons.describe(
    "The buttons among its words: “New” over the rows of a Database, and those that were put there; null for the Theme's.",
  ),
  looks: z
    .record(lookName, aBox.nullable())
    .nullable()
    .optional()
    .describe(
      `Looks of this Page's own, by names that say what they are for: {"Warning": {"color": "#b3541e", "edge": "side"}, "Most important": {"color": "#0f4a3c", "fill": "full", "size": "larger", "corners": 24}}. Design each freely: Loom keeps the gaps even and every word readable, in light and in dark. Any of them fits any element. Give one to blocks in the text by <styled look="Warning">, with a line of its own for each tag, an empty line, the blocks, an empty line and </styled>: around a single heading, callout or divider that one takes the look itself, and all that is in a <column> becomes a tile. Give one to words in a line by <words look="Warning">these words</words>. Those that aren't named stay; null takes one away. At most ${maxLooks}.`,
    ),
});
const insideOf = z
  .string()
  .max(500)
  .describe(
    "Where it goes, on top of what is there: a Page's address to put it inside that Page, “project” for directly in the Project, “workspace” for directly in this chat's Workspace, or an open Workspace's name or address. A chat across all Projects has neither “project” nor “workspace”: there it is a Project's name or address (/projects/<id>).",
  );

const propertyName = z.string().max(maxPropertyName);
/** A value as an agent gives it, read by its Property's type. */
const givenValue = z.union([
  z.string().max(maxTextValue),
  z.number(),
  z.boolean(),
  z.array(z.string().max(1000)).max(100),
]);
const saysWhenDue =
  "says when each row is due. The person sees every row with a Status that isn't done under All tasks, by that day.";
const howValues =
  "A Date is a day such as 2026-12-28, with a time where there is one, 2026-12-28T14:30, and with its end after a slash, 2026-12-28/2026-12-30 or 2026-12-28T14:30/2026-12-28T15:30; a reminder of this one Date's own follows it after a space, 2026-12-28T14:30 -30m for 30 minutes before its time or 2026-12-28 -1dT18:00 for 18:00 the day before, only if the person asked for one, and a new value without it takes it away; a Checkbox true or false, a Number a number, a Web address the address; a Choice or a Status is the name of one of its values, Tags a list of such names, Pages a list of addresses such as /pages/<id>; files a list of all that the row is to hold, each by its address as read gives it, /attachments/…, or a new one by its path, as in a text; null for empty.";
const values = z.record(propertyName, givenValue.nullable());

const optionName = z.string().max(maxOptionName);
const optionNames = z.array(optionName).max(200);
const colourOfOption = optionColour.describe(
  "Of a Choice or of Tags: the colour its tag has, which only helps the person tell values apart. Give one where they ask for it or the others have them; without one it is grey. A status has that of its part.",
);
const onlyFrom = pageAddress("For Pages: links lead only to the rows of this Database");
const single = z.boolean().describe("For Pages: a row links to one Page at most.");
const sprintDates = propertyName.describe(
  "For Pages with `linksTo`: the Date there that says from when to when each of its rows is. These count as sprints then, and a View can ask for the current, the next and the last one.",
);
const look = numberLook.describe(
  "For a Number, or a Formula that gives one: how it is shown. It is kept as the plain number: 15% is 0.15, or “15%” in words.",
);
const decimals = z
  .int()
  .min(0)
  .max(mostDecimals)
  .describe("The same: how many decimals it shows. Left out, all that it has.");
const bar = z
  .number()
  .positive()
  .describe(
    "The same: shows a bar beside the number, which is full at this one: 1 for a percentage that goes up to 100%.",
  );
const prefix = idPrefix.describe(
  "For an ID: what stands before its number, such as TASK for TASK-12. Loom puts the dash.",
);
/** As long as an Excel formula may be; what is longer is refused where it is read. */
const formula = z
  .string()
  .max(20_000)
  .describe(
    "For a Formula: its line, such as [Price]*[Amount]. change_database says how one is written.",
  );
const sets = z
  .array(
    z.strictObject({
      property: propertyName,
      to: z.union([givenValue, z.strictObject({ add: z.number() })]).nullable(),
    }),
  )
  .max(maxSets)
  .describe(
    `For a Button: all that one press sets in its row, by Property. ${howValues} “today” for a Date is the day it is pressed, and “today + 7” seven days after it. For a Number, { "add": 1 } adds that to what the row holds, and { "add": -1 } takes it away.`,
  );
const rules = z
  .array(z.strictObject({ becomes: z.union([optionName, z.boolean()]), sets: sets }))
  .max(maxRules)
  .describe(
    "For a Status, a Choice or a Checkbox: what Loom sets in a row by itself as this Property becomes a value, whoever gives it, as all its rules: `becomes` the name of a value, or for a Checkbox true or false, and `sets` the row's other Properties as for a Button, where “today” for a Date is the day it happens, “today + 7” seven days later, and `add` of 1 adds that to a Number. For what always follows, such as the day something was done. What someone gives one of those in the same change counts before the rule.",
  );
/** The types a column of a file can become; what the others hold, no cell says. */
const csvNewType = propertyType.extract([
  "text",
  "number",
  "date",
  "choice",
  "tags",
  "checkbox",
  "web",
]);
const remind = reminders.describe(
  "For a Date, or a Formula that gives one: when Loom reminds the person of a row's day, as all its reminders: so many days `before` it, 0 for on it, and `at` which time, such as 18:00; or, for a Date, so many `minutes` before its own time, 0 for at it, which says nothing for a row whose Date has no time. In a Database with a Status a row that is done isn't reminded of. Only set one the person asked for.",
);
const setToToday = z
  .strictObject({
    newRows: z
      .boolean()
      .describe("Whether each new row gets the day it is made, unless it is given another."),
    whenChanged: z
      .array(propertyName)
      .max(maxFollowed)
      .describe(
        "The Properties, by name, whose change puts today in the Date, whoever makes it. Once all of them are empty the Date is too.",
      ),
  })
  .describe(
    "For a Date that Loom fills in by itself: when it gets today. For a day the person would otherwise have to type each time, such as when something was bought or last updated.",
  );
const filledByClaude = z
  .string()
  .trim()
  .max(maxFillAsk)
  .describe(
    "For a Text, a Number, a Date, a web address, a Choice or Tags that Claude fills in by itself, in each row: what to put there, such as “The shop the receipt is from” or “One sentence on what it is about”; empty, it goes by the Property's name. A Claude without tools does it soon after a row is made or changed, from that row's title, text and other values alone, and picks only among the values a Choice has. What anyone else gives stays. Each time is a call that counts toward the person's usage, so set it only where they asked for it. It leaves rows that are there already as they are until they change: fill those in yourself, with edit.",
  );
const hidden = z
  .boolean()
  .describe(
    "Folds it away on a row's own page, where one press shows it, and leaves it out of new Views: for what is only a step of a calculation, so that the person sees what they fill in. A View there is already shows what its `shown` says.",
  );
const newProperty = z.strictObject({
  name: propertyName,
  type: propertyType.describe(
    "“web” is a web address. A “choice” is one of a few values, “tags” any number of them. A “status” makes every row a Task; a Database has one at most. “pages” links to other Pages. “files” holds pictures and other files, any number of them. A “formula” is worked out from the row's other Properties and needs its `formula`. A “button” sets values in its row when the person presses it, such as a status and the day; it needs `sets` and holds no value. An “id” gives every row a number of its own, counted up by Loom, which never changes and no other row gets again; rows that are there get one too. “created” and “edited” say when each row was made and last changed, day and time, for the rows that are there too: Loom notes that itself, and it is there to show, filter and sort by.",
  ),
  choices: z
    .array(z.union([optionName, z.strictObject({ name: optionName, colour: colourOfOption })]))
    .max(200)
    .optional()
    .describe(
      "For a Choice or Tags: the values a row can have, in order, each a name, or a name and a `colour`. More can be added later.",
    ),
  statuses: z
    .strictObject({ todo: optionNames, doing: optionNames, done: optionNames })
    .partial()
    .optional()
    .describe(
      "For a Status: its values, by what they count as: to do, in progress or done. A part left out has one, “To do”, “In progress” or “Done”.",
    ),
  linksTo: onlyFrom.optional(),
  single: single.optional(),
  sprintsBy: sprintDates.optional(),
  otherSideOf: propertyName
    .optional()
    .describe(
      "For Pages: makes it the other side of a link that is there. It then shows the rows of the Database `linksTo` that link here by this Property of theirs, which has to link to this Database alone. The person can add and take away links on both sides; you change them in the rows that hold them.",
    ),
  look: look.optional(),
  decimals: decimals.optional(),
  bar: bar.optional(),
  prefix: prefix.optional(),
  formula: formula
    .optional()
    .describe(`${formula.description} The Properties it reads have to come before it.`),
  sets: sets
    .optional()
    .describe(`${sets.description} The Properties it sets have to come before it.`),
  remind: remind.optional(),
  setToToday: setToToday.optional(),
  rules: rules
    .optional()
    .describe(`${rules.description} The Properties they set have to come before it.`),
  filledByClaude: filledByClaude.optional(),
  hidden: hidden.optional(),
});
const viewName = z.string().max(maxViewName);
/** What a filter and a rule for a colour ask of a row. */
const askedCondition = z.strictObject({
  property: propertyName.describe("Or “Title”, for the rows' titles."),
  test: conditionTest
    .exclude(["this-page"])
    .describe(
      "“is” and “not” are for a Choice, Tags or a Status, and need `value` or `part`; “not” takes empty ones too. The days, weeks, months and the year are for a Date and counted from the day it is, “on”, “before” and “after” for a Date too, with `day`, “ticked” and “unticked” for a Checkbox, “empty” and “filled” for any type but a Checkbox and a Status, “current-sprint”, “next-sprint” and “last-sprint” for a Pages Property that links to sprints, “less-than”, “more-than” and “exactly” for a Number, with `number`, and “contains” and “lacks” for a Text, a Web address or the title, with `words`. A Formula is asked what the type it gives is asked.",
    ),
  value: optionName.optional().describe("The name of one of the Property's values."),
  part: statusPart
    .optional()
    .describe("Of a Status, in place of `value`: every status that counts as this."),
  number: z
    .number()
    .optional()
    .describe("What a Number is compared with, as it is kept: 15% is 0.15."),
  words: z
    .string()
    .min(1)
    .max(maxWordsAsked)
    .optional()
    .describe(
      "What a text has in it, or lacks, one after the other. Case and accents don't count.",
    ),
  day: day
    .optional()
    .describe("What a Date is compared with, such as 2027-01-05, for “on”, “before” and “after”."),
});
/** One of those that count as one line of a filter. */
const groupedCondition = askedCondition.extend({
  test: askedCondition.shape.test.describe("As in a condition by itself."),
});
const changedView = z.strictObject({
  view: viewName
    .optional()
    .describe("The View to change, by its name now. Leave it out for a new one."),
  name: viewName.optional().describe("Its new name, or what a new one is called."),
  layout: viewLayout
    .optional()
    .describe(
      "“table”, which a new one is, “list”: each row a line with its title and what else it shows at its end, with `groups` and `totals` as a table has them, “board”: a column for each value of a Status or a Choice, with the rows as cards, “gallery”: the rows as cards side by side, each with the first picture in its Page, “calendar”: a month, or a week with its hours, with the rows on their days, “timeline”: a bar for each row from the day it begins to the day it ends, “feed”: one row under the other, each with what it shows and the beginning of its Page to read, “figures”: its `totals` alone as large numbers, each with its name under it, “chart”: what its `totals` come to for each of its `groups`, drawn as `chart` says, “dashboard”: other Views of this Database side by side, those in its `tiles`, each with the rows that fit both its own filters and the dashboard's, or “custom”: the rows as the Custom block in `block` draws them, for what no other layout can show. Figures and a chart count the rows while they have no totals. Another value for a row, by edit, moves its card or gives it other days.",
    ),
  columnsFrom: propertyName
    .optional()
    .describe(
      "Of a board: the Status or the Choice its columns come from. Without it that is the Status, or else the first Choice.",
    ),
  folded: z
    .array(optionName.nullable())
    .max(maxOptions + 1)
    .optional()
    .describe(
      "Of a board, or a table or a list with `groups`: which columns or groups are folded down to their name, count and totals, by the names of the values, null for the rows without one. Of groups by a Date, a day in each; of a Checkbox “true” or “false”; of Pages their addresses. In place of all that are folded now; [] for none.",
    ),
  groups: z
    .strictObject({
      property: propertyName,
      step: groupStep
        .optional()
        .describe("Of a Date: which days go together. Left out, those of a month."),
    })
    .nullable()
    .optional()
    .describe(
      "Of a table or a list: puts the rows together by a Status, a Choice, a Checkbox, a Date, a Pages Property with `single`, or a Formula that gives a Date or a tick. Each group has its count and its own `totals`. Null for none. Of a chart: what stands along it, by a Date also the steps without rows; without it that is the first Property that can.",
    ),
  under: propertyName
    .nullable()
    .optional()
    .describe(
      "Of a table or a list: shows rows as sub-items, each under the row that this Pages Property of it links to; that needs `linksTo` this same Database and `single`. A row gets another place by its value there. Null for all of them side by side.",
    ),
  chart: z
    .strictObject({
      kind: chartKind
        .optional()
        .describe(
          "“bars”, which a new one has, “line” for what goes on over time, or “parts”: how much of the whole each group is, for one sum or count.",
        ),
      running: z
        .boolean()
        .optional()
        .describe(
          "Works each group out with the rows of all before it, so that a sum grows from month to month.",
        ),
    })
    .optional()
    .describe(
      "Of a chart: how it is drawn. It draws up to four `totals`, of one kind of number: all counts, or all of Numbers that look the same.",
    ),
  gallery: z
    .strictObject({
      size: cardSize.optional().describe("How large its cards are; a new one's are “medium”."),
      preview: z
        .boolean()
        .optional()
        .describe(
          "Whether each card shows the first picture in its Page, or else its first words, as in a new one.",
        ),
    })
    .optional()
    .describe("Of a gallery: how its cards are drawn."),
  calendar: z
    .strictObject({
      step: calendarStep.describe(
        "How much of it shows at once: a “month”, as in a new one, or a “week”, where each row with a time stands at its hours.",
      ),
    })
    .optional()
    .describe("Of a calendar, beside `on`."),
  timeline: z
    .strictObject({
      until: propertyName
        .nullable()
        .optional()
        .describe(
          "The Date the rows end on, or a Formula that gives one; null, as in a new one, for bars of one day.",
        ),
      step: timelineStep
        .optional()
        .describe("How much of it shows at once; a new one shows a “month”."),
    })
    .optional()
    .describe("Of a timeline, beside `on`."),
  opens: rowOpening
    .nullable()
    .optional()
    .describe(
      "How a row opens when the person presses it: in a panel at the “side” of the list, in the “center” over it, or as a “page”. Null is what is usual for the layout, as in a new one: “center” in a gallery and a calendar, “page” in a custom one, else “side”. Figures, a chart and a dashboard have no rows of their own to open.",
    ),
  tiles: z
    .array(
      z.strictObject({
        view: viewName.describe(
          "Another View of this Database, by its name; none that is a dashboard.",
        ),
        wide: z
          .boolean()
          .optional()
          .describe("Whether it takes the whole width; without it, half of it."),
      }),
    )
    .max(50)
    .optional()
    .describe(
      "Of a dashboard: all the Views it shows, in order, each once. They stay Views of their own: what changes in one, by `view`, changes on the dashboard too.",
    ),
  block: pageAddress("Of a custom one: the Custom block that draws its rows").optional(),
  totals: z
    .array(
      z.strictObject({
        property: propertyName.describe("Or “Title”, for the rows."),
        total: totalKind,
        label: totalLabel
          .optional()
          .describe(
            "What the person reads at it, such as “Left this month”. Left out, Loom names it by its Property: “Hours”, “Average Hours”.",
          ),
      }),
    )
    .max(100)
    .optional()
    .describe(
      "Of a table, a list, figures or a chart: what is worked out over the rows it shows, one for each Property, in place of all it has: “count” for “Title”; “sum”, “average”, “smallest” or “largest” of a Number; “earliest” or “latest” of a Date; “ticked” of a Checkbox; “filled” or “empty” of any but a Checkbox and a Status; “values” of a Text, a Choice, Tags, a Status or a Formula that gives a text: what the rows hold, each once. So figures can show words too, such as “On track” out of the one row that a filter leaves. read gives what comes out.",
    ),
  colours: z
    .array(askedCondition.extend({ colour: rowColour }))
    .max(100)
    .optional()
    .describe(
      "Which rows stand out, in place of all the rules it has: each is a condition as `filters` has them, and the `colour` of the rows for which it is true, “red”, “amber”, “green” or “faint” for grey text. The first that is true for a row counts. In figures a rule is for the total of its own Property, by what comes out, so “less-than” 0 with “red” makes a sum below zero red, and “contains” “Late” a text that says so. [] for none.",
    ),
  before: viewName
    .nullable()
    .optional()
    .describe("Put it right before this View; null for last. The first one opens first."),
  delete: z
    .literal(true)
    .optional()
    .describe("Deletes the View and no row. A Database keeps at least one."),
  match: filterMatch
    .optional()
    .describe("Whether a row has to fit all of `filters`, or any of them."),
  filters: z
    .array(
      z.union([
        askedCondition,
        z.strictObject({
          match: filterMatch,
          filters: z.array(groupedCondition).min(1).max(100),
        }),
      ]),
    )
    .max(100)
    .optional()
    .describe(
      'Which rows it shows, in place of all the conditions it has; [] for every row. Each is a condition, or a group of conditions with a `match` of its own that counts as one: with `match` “all”, {match: "any", filters: [two on a Date]} and one on a Status show what is due today or has no day, and is open. A group has no groups in it.',
    ),
  sorts: z
    .array(
      z.strictObject({
        property: propertyName.describe("Or “Title”, for the rows' titles."),
        down: z
          .boolean()
          .optional()
          .describe(
            "Largest, latest or Z first, or a Choice's or a Status's values from the last on.",
          ),
      }),
    )
    .max(100)
    .optional()
    .describe(
      "In place of all it sorts by: the first counts, the next where rows tie. Empty values come last. [] for the order by hand, which move changes with `before` and `after`.",
    ),
  shown: z
    .array(propertyName)
    .max(500)
    .optional()
    .describe(
      "The Properties it shows beside the title, in order. A new one shows all but the `hidden` ones.",
    ),
  widths: z
    .record(propertyName, columnWidth.nullable())
    .optional()
    .describe("How wide columns are, in pixels, by Property or “Title”; null to fit."),
  wrapped: z
    .array(propertyName)
    .max(500)
    .optional()
    .describe(
      "Of a table: the columns that show long words whole, over several lines, in place of all there are: Properties or “Title”. In the others they end in “…”. [] for none.",
    ),
  on: propertyName
    .optional()
    .describe(
      "Of a calendar: the Date whose days the rows stand on, or a Formula that gives one; of a timeline the one they begin on. Without it that is the due date, or else the first Date.",
    ),
});

const pageCondition = askedCondition.extend({ test: conditionTest });
/** One that counts for nothing now, by the ids it was kept with. */
const skippedCondition = z.strictObject({ skipped: viewCondition });
/**
 * A View in a Page's text as an agent reads and writes it: a line for each of these,
 * its value as JSON, under the Database's address.
 */
export const viewInText = changedView
  .pick({
    layout: true,
    columnsFrom: true,
    folded: true,
    match: true,
    sorts: true,
    shown: true,
    widths: true,
    wrapped: true,
    on: true,
    groups: true,
    under: true,
    chart: true,
    gallery: true,
    calendar: true,
    timeline: true,
    tiles: true,
    block: true,
    totals: true,
    opens: true,
  })
  .extend({
    filters: z
      .array(
        z.union([
          pageCondition,
          skippedCondition,
          z.strictObject({
            match: filterMatch,
            filters: z
              .array(z.union([pageCondition, skippedCondition]))
              .min(1)
              .max(100),
          }),
        ]),
      )
      .max(100)
      .optional(),
    colours: z
      .array(
        z.union([
          pageCondition.extend({ colour: rowColour }),
          z.strictObject({ skipped: viewColour }),
        ]),
      )
      .max(100)
      .optional(),
  });
export type ViewInText = z.infer<typeof viewInText>;

/** A button for new rows in a Page's text, in the same way. */
export const newRowInText = z.strictObject({
  label: newRowSettings.shape.label.optional(),
  /** By their names; what the column of the titles is called is the title. */
  asks: z.array(propertyName).max(maxNewRowAsks).optional(),
  template: pageAddress("A Template").optional(),
});
export type NewRowInText = z.infer<typeof newRowInText>;

/** What an agent says of a Property it makes. */
export type GivenProperty = z.infer<typeof newProperty>;

const weekday = z.enum([
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
]);
/** When a Template makes rows by itself. */
const repeats = z.strictObject({
  template: pageAddress("The Template, which its rows are copies of, title included"),
  stop: z
    .literal(true)
    .optional()
    .describe("It makes no more rows by itself. Leave out everything else."),
  every: repeat.shape.every.optional().describe("Every so many of `unit`; 1 without it."),
  unit: repeat.shape.unit.optional().describe("Without it, months."),
  weekdays: z
    .array(weekday)
    .min(1)
    .max(7)
    .optional()
    .describe("Of weeks: on which weekdays. Without it, that of its first day."),
  monthday: repeat.shape.monthday.describe(
    "Of months: on which day; 31 is the last day of a shorter month too. Without it, that of its first day.",
  ),
  from: day
    .optional()
    .describe("The first day it may be, and of years which day it is; today without it."),
  until: day.optional().describe("The last day it may be; for good without it."),
  each: z
    .strictObject({
      by: propertyName.describe(
        "The Property for Pages in this Database that links a row to the one it is for. Its `linksTo` has to name one Database: each row there gets rows of its own, also those that come later.",
      ),
      begins: propertyName
        .optional()
        .describe(
          "The Date there, or a Formula that gives one, that says when it begins, instead of `from`. A row without that day gets none, so a Formula can say which rows count.",
        ),
      ends: propertyName
        .optional()
        .describe("The Date there, or a Formula that gives one, that says on which day it ends."),
      takes: z
        .array(
          z.strictObject({
            property: propertyName.describe("In this Database"),
            from: propertyName.describe("Over there, of the same type"),
          }),
        )
        .optional()
        .describe(
          "Values each row takes over, instead of the Template's. A day that is over keeps what it was then. A title with braces can name what a row is for too.",
        ),
    })
    .optional()
    .describe(
      "Makes the rows for each row of another Database, by what that says, as a payment for each contract. Without it the Template makes its own.",
    ),
  date: propertyName
    .nullable()
    .optional()
    .describe(
      "The Date that gets the day in each row. Without it, the due date or else the first Date; null for none.",
    ),
  ahead: repeat.shape.ahead
    .optional()
    .describe(
      "How many days before its own a row is made: 365 has a year of them there at once. 0, on its day, without it. Rows to come follow their Template, where nobody changed them.",
    ),
});

/**
 * What each tool takes, and nothing else: a word it doesn't know is refused, or a slip
 * would look as if it had worked. What was sent is read with `loomToolAsked`.
 */
export const loomToolInputs = {
  find: z.strictObject({
    words: words.optional(),
    in: pageAddress("Only what is inside this Page").optional(),
    where: z
      .array(
        z.strictObject({
          property: propertyName.describe("The Property's name."),
          is: givenValue.nullable().optional().describe("Exactly this; null for empty."),
          not: givenValue.nullable().optional().describe("Anything but this; null for filled in."),
          from: givenValue.optional().describe("This Number or day, or a later one."),
          to: givenValue.optional().describe("This Number or day, or an earlier one."),
          words: z
            .string()
            .min(1)
            .max(maxWordsAsked)
            .optional()
            .describe("Of a Text, a Web address, files or the title: has this somewhere in it."),
        }),
      )
      .min(1)
      .max(20)
      .optional()
      .describe(
        `With \`in\` a Database: only its rows whose values fit all of these conditions. ${howValues} “today” works for a Date.`,
      ),
    match: filterMatch
      .optional()
      .describe("“any” for the rows that fit at least one of the conditions in `where`."),
    sorts: z
      .array(z.strictObject({ property: propertyName, down: z.boolean().optional() }))
      .min(1)
      .max(10)
      .optional()
      .describe(
        "With `in` a Database: its rows in this order, by these Properties or “Title”; `down` for the largest, the latest or Z first. Empty ones come last.",
      ),
    totals: z
      .array(z.strictObject({ property: propertyName, total: totalKind }))
      .min(1)
      .max(20)
      .optional()
      .describe(
        "With `in` a Database: what these come to over all its rows, or those that `where` and `words` leave, instead of the rows. “count” is for “Title”, “sum”, “average”, “smallest” and “largest” for a Number, “earliest” and “latest” for a Date, “ticked” for a Checkbox, “filled”, “empty” and “values”, what they hold, each once, for the others.",
      ),
    groups: z
      .strictObject({ property: propertyName, step: groupStep.optional() })
      .optional()
      .describe(
        "The same for each value of a Status, a Choice, a Checkbox, a Date or a Pages Property with `single`, with how many rows that has; of a Date for each `step`, a month without one.",
      ),
    tasks: z
      .strictObject({ from: day.optional(), to: day.optional() })
      .optional()
      .describe(
        "The open Tasks of all Databases at once, the first due first: every row whose Status isn't done. {} for all of them, with `from` or `to` those due on these days; without `from` the overdue ones too. Goes with `in` and `after` alone.",
      ),
    changedSince: day
      .optional()
      .describe("Only Pages that were changed on this day or later, the last one first."),
    list: z
      .enum(["trash", "chats", "workspaces"])
      .optional()
      .describe(
        "Something else than the Pages that are there, the newest first: “trash” what Claude deleted of them, which restore can bring back, “chats” the person's other chats with you, “workspaces” the Workspaces and how each is doing. Goes with `words`, which their names have to have, and `after` alone.",
      ),
    after: whole
      .nonnegative()
      .optional()
      .describe("How many of the Pages to pass over, when an earlier answer said there are more."),
  }),
  read: z.strictObject({
    page: pageAddress("The Page to read").optional(),
    look: z
      .literal(true)
      .optional()
      .describe(
        "Pictures of how the Page looks to the person, in light, in dark and on a phone, instead of its text; a long one in parts too. It has the buttons the person has there, and all tabs. Look at a Page after you gave it a cover or a style, before you say that it is done. Of a Custom block: what it draws, with the rows of the View that uses it, and what failed in its code.",
      ),
    attachment: z
      .string()
      .max(2000)
      .optional()
      .describe(
        "A picture or a file in this Page, by its address as it stands in the Page's text: /attachments/<id>/<name>. Gives you that instead of the Page's text. Without `page`, one that came with a message of the person's in this chat.",
      ),
    part: whole
      .positive()
      .optional()
      .describe("Which part of a long Page, or of a long file in it. The first by default."),
    under: z
      .string()
      .max(500)
      .optional()
      .describe(
        "Only what stands under this title in the Page's text: a heading, with all up to the next one as large, a folding section or a tab. For a Page you know already, and want to see one place of.",
      ),
    view: viewName
      .optional()
      .describe(
        "With a Database as `page`: only what this View of it shows now, by its name: the rows that fit it, in its order, with the Properties it shows and what its totals come to.",
      ),
    rows: z
      .literal(false)
      .optional()
      .describe(
        "Leaves out rows: those that the Views in a Page's text show, and a Database's own. What is left is the text alone, or how the Database is set up. Do so when you are after the text, or read it again.",
      ),
    versions: z
      .literal(true)
      .optional()
      .describe("Its history instead of its text: which Versions it has, and who made each."),
    version: whole
      .positive()
      .optional()
      .describe(
        "What the Page said in this Version, by its number from `versions`: to compare it, or to take a passage from it. restore goes back to it.",
      ),
    guide: z
      .enum(loomGuides)
      .optional()
      .describe(
        "Instead of a Page: one of Loom's guides, which say what these tools take where their descriptions don't. “text”: folding sections, columns, tabs, cards and days in a text. “views”: Views, in a Database and in a Page's text, and the button for new rows. “properties”: a Database's Properties, Formulas, Buttons and rules. “templates”: Templates whose titles fill in, and rows that make themselves. “style”: how a Page looks. “custom-blocks”: how the code of one is written. Read it before the first call that needs it, once in a chat.",
      ),
  }),
  create: z.strictObject({
    pages: z
      .array(
        z.strictObject({
          title: newTitle.describe(
            "One line. It isn't repeated in the text. Empty for a row that gets its title from its Template, as one with braces gives it, and for a copy to be called as the Page, with a number.",
          ),
          text: markdown.optional().describe("What the Page says, as Markdown."),
          icon: icon.optional().describe(`Its icon: ${whichIcon}.`),
          cover: cover
            .optional()
            .describe(
              "What stands across its top, over the title. Give one when the person asks for it or for a Page that looks good.",
            ),
          style: inGuide("style", howItLooks)
            .optional()
            .describe(
              "How it looks, where that isn't the Theme's. Give it when the person asks for a look: one color and little else is often best.",
            ),
          wide: z
            .boolean()
            .optional()
            .describe("Gives it all the width there is, for long tables and boards."),
          database: z
            .strictObject({
              properties: z
                .array(inGuide("properties", newProperty))
                .max(50)
                .describe("Its Properties, in order. A row's title is there anyway."),
              dueDate: propertyName
                .optional()
                .describe(
                  `The one of these, a Date or a Formula that gives one, that ${saysWhenDue}`,
                ),
            })
            .optional()
            .describe(
              "Makes it a Database: the Pages directly in it are its rows, and share these Properties. It has no text of its own. Make its rows with another call, `in` it.",
            ),
          block: z
            .literal(true)
            .optional()
            .describe(
              "Makes it a Custom block: a small web app that you write and that Loom shows in place of the text. `text` then holds one block of code in the language “html”, with all its HTML, CSS and JavaScript; words around it are notes on it that nobody sees unless they ask for the code. Make one when the person asks for something that Pages, Databases and their Views can't show.",
            ),
          values: values
            .optional()
            .describe(`For a row, a Page in a Database: its values, by Property. ${howValues}`),
          from: pageAddress("The Template or Page it starts from")
            .nullable()
            .optional()
            .describe(
              "What it starts as a copy of, by its address: a Template, or any Page to have it twice. It gets the text, the look, the values and all Pages in it, a Database with its Properties, Views and rows. What you give of these takes their place. Left out, a row starts from the one its Database has for every new row, if there is one; null for none. Or one of Loom's own by its name, such as “Tasks”, which makes a Database; take that rather than `database` when it is what the person asks for.",
            ),
          template: z
            .literal(true)
            .optional()
            .describe(
              "Makes it a Template: for the rows of the Database it is `in`, or else for the Project's Pages. Only directly in a Database or a Project. Make one only when the person asks for a Template.",
            ),
          in: insideOf
            .optional()
            .describe(
              `${insideOf.description} Leave it out unless the person named a place or the Page belongs inside another: it then goes into this chat's Workspace, or into the Project when the chat has none. A chat across all Projects has to say it.`,
            ),
        }),
      )
      .min(1)
      .max(pagesAtOnce),
  }),
  edit: z.strictObject({
    edits: z
      .array(
        z.strictObject({
          page: pageAddress("The Page to change"),
          title: newTitle.optional().describe("Its new title, one line."),
          icon: icon
            .nullable()
            .optional()
            .describe(`Its new icon, ${whichIcon}; null takes it away.`),
          cover: cover
            .nullable()
            .optional()
            .describe(
              "What stands across its top, over the title. What you leave out of it stays as it is; null takes it away.",
            ),
          style: inGuide("style", howItLooks)
            .nullable()
            .optional()
            .describe(
              "How it looks. What you leave out stays as it is; null for all of it as the Theme has it. The cover isn't part of it.",
            ),
          wide: z
            .boolean()
            .optional()
            .describe("Whether it has all the width there is, for long tables and boards."),
          values: values
            .optional()
            .describe(`For a row: its new values, by Property. Others stay. ${howValues}`),
          passages: z
            .array(
              z.strictObject({
                old: markdown
                  .optional()
                  .describe(
                    "The words to replace, as read gave them, Markdown's signs included. They have to stand in the Page exactly once: take in more of what is around them if they don't. Leave it out to add `new` at the end of the Page.",
                  ),
                new: markdown.describe("What stands there instead, as Markdown. Empty to delete."),
              }),
            )
            .max(100)
            .optional()
            .describe(
              "Passages to replace, all at once: each is looked for in the text as you read it. So one can have the opening tag of a section and another its closing tag.",
            ),
        }),
      )
      .min(1)
      .max(pagesAtOnce),
  }),
  move: z.strictObject({
    moves: z
      .array(
        z.strictObject({
          page: pageAddress("The Page to move, with everything inside it"),
          in: insideOf.optional(),
          before: pageAddress("Put it right before this Page").optional(),
          after: pageAddress("Put it right after this Page").optional(),
        }),
      )
      .min(1)
      .max(pagesAtOnce)
      .describe("Each with one of `in`, `before` and `after`."),
  }),
  delete: z.strictObject({
    pages: z.array(pageAddress("A Page to delete")).min(1).max(pagesAtOnce),
  }),
  restore: z.strictObject({
    pages: z
      .array(
        z.strictObject({
          page: pageAddress("The Page to bring back"),
          version: whole
            .positive()
            .optional()
            .describe(
              "The Version it is to say again, by its number from read's `versions`. Left out, the Page comes out of the Trash.",
            ),
        }),
      )
      .min(1)
      .max(pagesAtOnce)
      .optional(),
    lastTurn: z
      .literal(true)
      .optional()
      .describe(
        "Instead of `pages`: takes back all you changed in Pages the last time you did before this message of the person's. Called again, the time before that.",
      ),
  }),
  change_database: z.strictObject({
    database: pageAddress("The Database to change"),
    add: z
      .array(inGuide("properties", newProperty))
      .max(50)
      .optional()
      .describe(
        "New Properties, after the others. They are empty in every row; a Status starts with its first value under to do.",
      ),
    change: z
      .array(
        inGuide(
          "properties",
          z.strictObject({
            property: propertyName.describe(
              "The Property to change, by its name now. The rows' titles, “Title” unless they were renamed, can only get another `name`.",
            ),
            name: propertyName.optional().describe("Its new name."),
            type: propertyType
              .optional()
              .describe(
                "Another type. Each value becomes that where it fits: a Choice, Tags or a Status gets a value for each different one, and a Choice's all count as to do in a Status. Pages, a Formula, a Button, an “id”, “created” and “edited” can't become another type, nor another type one of them.",
              ),
            emptying: whole
              .optional()
              .describe(
                "With `type`: how many values may be empty after it. Leave it out at first: when some don't fit, nothing is changed and you are told how many, to call again with that number if it is right to go on. The old values are kept in the Trash then.",
              ),
            delete: z
              .literal(true)
              .optional()
              .describe(
                "Puts the Property into the Trash with its values, from where the person can restore it. What goes by it, such as a View's filter, is skipped from then on, and you are told what that is.",
              ),
            look: look
              .nullable()
              .optional()
              .describe(`${look.description} Null for a plain number.`),
            decimals: decimals
              .nullable()
              .optional()
              .describe(`${decimals.description} Null for that.`),
            bar: bar.nullable().optional().describe(`${bar.description} Null for none.`),
            prefix: prefix.nullable().optional().describe(`${prefix.description} Null for none.`),
            formula: formula.optional().describe("Another line for a Formula."),
            sets: sets
              .optional()
              .describe("For a Button: what it sets, in place of all that it sets now."),
            remind: remind
              .optional()
              .describe(
                "For a Date, or a Formula that gives one: its reminders, in place of all it has now; [] for none.",
              ),
            setToToday: setToToday
              .optional()
              .describe(
                `${setToToday.description} It takes the place of what the Date has now; false and [] for never.`,
              ),
            rules: rules
              .optional()
              .describe(
                "For a Status, a Choice or a Checkbox: all its rules, in place of those it has now; [] for none.",
              ),
            filledByClaude: filledByClaude
              .nullable()
              .optional()
              .describe(`${filledByClaude.description} Null has Claude stop, and values stay.`),
            linksTo: onlyFrom
              .nullable()
              .optional()
              .describe(`${onlyFrom.description} Null for any.`),
            single: single.optional(),
            sprintsBy: sprintDates
              .nullable()
              .optional()
              .describe(`${sprintDates.description} Null for no sprints.`),
            hidden: hidden.optional(),
            choices: z
              .array(
                z.strictObject({
                  choice: optionName
                    .optional()
                    .describe("The value to change, by its name now. Leave it out for a new one."),
                  name: optionName
                    .optional()
                    .describe("Its new name, or what a new one is called."),
                  part: statusPart
                    .optional()
                    .describe("Of a Status: whether it counts as to do, in progress or done."),
                  colour: colourOfOption
                    .nullable()
                    .optional()
                    .describe(`${colourOfOption.description} Null for none.`),
                  before: optionName
                    .nullable()
                    .optional()
                    .describe("Put it right before this one; null for last."),
                  delete: z
                    .literal(true)
                    .optional()
                    .describe(
                      "Takes it off every row. Tasks with this status get the first one left in its part, which keeps at least one.",
                    ),
                }),
              )
              .max(200)
              .optional()
              .describe(
                "What to do to the values of a Choice, Tags or a Status, one after the other.",
              ),
          }),
        ),
      )
      .max(50)
      .optional()
      .describe("What to change in Properties that are there."),
    dueDate: propertyName
      .nullable()
      .optional()
      .describe(
        `The Property, a Date or a Formula that gives one, that ${saysWhenDue} One at most; null for none. It may be one that \`add\` makes, and goes by the names after \`change\`.`,
      ),
    waits: z
      .strictObject({
        by: propertyName.describe("A Pages Property that links to rows of this same Database."),
        starts: propertyName.optional().describe("The Date a row begins on. Left out, rows stay."),
        ends: propertyName
          .optional()
          .describe("The Date it ends on, where that is another one than `starts`."),
      })
      .nullable()
      .optional()
      .describe(
        "Has each row wait for those it links to by a Property; a timeline draws arrows for it. With `starts`, a row that would begin too early moves on by itself when one it waits for comes to end later. Null for no more waiting. Goes by the names after `change`, and may be of what `add` makes.",
      ),
    views: z
      .array(inGuide("views", changedView))
      .max(50)
      .optional()
      .describe(
        "Views to make, change, move or delete, after the Properties, one after the other.",
      ),
    newRowsFrom: pageAddress("One of the Database's Templates")
      .nullable()
      .optional()
      .describe(
        "The Template every new row starts from, by its address; null for none. Rows that are there stay as they are.",
      ),
    quickNote: z
      .array(propertyName)
      .max(100)
      .nullable()
      .optional()
      .describe(
        "The Properties that Quick note, the person's box for a few words, asks for beside the title when it makes a row here, in order: of the types Text, Number, Date, Checkbox, Choice and Status. [] for the title alone, null for the first three of the first View.",
      ),
    repeats: z
      .array(inGuide("templates", repeats))
      .max(50)
      .optional()
      .describe(
        "Templates of the Database's that make rows by themselves, again and again, or that stop doing so.",
      ),
  }),
  import_csv: z.strictObject({
    file: z
      .string()
      .max(2000)
      .describe(
        "The CSV file: its path in this chat's Worktree, or the path or the address (/attachments/<id>/<name>) of one the person sent with a message here or that is in a Page.",
      ),
    database: pageAddress("The Database whose rows its lines become").optional(),
    title: newTitle
      .optional()
      .describe("Without `database`: what the new Database is called that is made of the file."),
    in: insideOf.optional().describe(`For a new Database. ${insideOf.description}`),
    columns: z
      .array(
        z.strictObject({
          column: z
            .string()
            .max(maxTextValue)
            .describe("The column of the file, by its name as an answer gave it."),
          to: propertyName.describe(
            "“Title”, or what this Database calls it, for the row's title; or the name of a Property the Database has, or of one to make with `type`.",
          ),
          type: csvNewType
            .optional()
            .describe("Makes a new Property of this type, called `to`, for the column."),
          look: look.optional(),
        }),
      )
      .min(1)
      .max(maxCsvColumns)
      .optional()
      .describe(
        "Where the columns go; one that isn't named here is left out. Without it nothing is made: you get the columns with examples, what has to be decided, and the `columns` that Loom would take.",
      ),
    sameBy: z
      .array(z.string().max(maxTextValue))
      .max(maxCsvColumns)
      .optional()
      .describe(
        "By which columns, those with a place in `columns`, a line counts as a row that is there already and is passed over. Left out, all of them; [] makes a row of every line.",
      ),
    numbers: csvNumbers
      .optional()
      .describe("How the file writes numbers: “comma” is 1.234,56 and “point” is 1,234.56."),
    days: csvDays
      .optional()
      .describe("What comes first in a day such as 03/04/2026: the “day” or the “month”."),
    delimiter: csvDelimiter
      .optional()
      .describe("What stands between the columns, where Loom took it for something else."),
    namesIn: csvPicks.shape.namesIn.describe(
      "The line of the file that names the columns, counted from 1, where Loom took another; null for a file without names.",
    ),
    misfits: csvPicks.shape.misfits.describe(
      "What becomes of a value that its Property can't hold: “empty” leaves it empty, “leave-out” leaves out its row. Without it, nothing is made while there is one, and you are told which.",
    ),
  }),
  find_photos: z.strictObject({
    words: z
      .string()
      .trim()
      .min(1)
      .max(maxPhotoWords)
      .describe("What the photo shows, in a few English words: “calm sea at dawn”."),
    color: z
      .union([z.enum(photoColours), styleColour])
      .optional()
      .describe("Mostly in this color: a name, or one such as #3d7ea6."),
    page: z.int().min(1).max(20).optional().describe("Further ones: 2 for the next, and so on."),
  }),
  try_out: z.strictObject({
    steps: z
      .array(
        z.strictObject({
          tool: z
            .enum([
              "find",
              "read",
              "create",
              "edit",
              "move",
              "delete",
              "change_database",
              "press",
              "to_day",
            ])
            .describe(
              "One of Loom's tools, or what only works on the copy: “press” presses a Button as the person does, and “to_day” lets the days go by until one is there, with the rows that Templates make by themselves and the reminders that come.",
            ),
          input: z
            .record(z.string(), z.unknown())
            .describe(
              "What that tool takes. For press: { page, button }, the row and the Button's name. For to_day: { day }, such as 2027-02-01, up to a year ahead.",
            ),
        }),
      )
      .min(1)
      .max(20)
      .optional()
      .describe(
        "What to do on a copy of all Pages, one after the other; you get the answer to each. The first Page that a step makes has the address /pages/new-1 in the steps after it, the next one /pages/new-2.",
      ),
    goOn: z
      .literal(true)
      .optional()
      .describe(
        "Goes on with the copy of your last call that had `steps`, with all you did there. Without it the steps start from the Pages as they are now.",
      ),
    database: pageAddress("The Database that `button` and `reminders` are about").optional(),
    button: propertyName
      .optional()
      .describe("A Button of it, by its name: what one press would set, row by row."),
    reminders: z
      .int()
      .min(1)
      .max(366)
      .optional()
      .describe(
        "Which reminders come in so many days from now, such as 31, each with its time, its words and its rows.",
      ),
    rows: z
      .array(pageAddress("A row of it"))
      .min(1)
      .max(20)
      .optional()
      .describe("Only for these rows. Without it for all of them, the first 20 in full."),
  }),
  take_over: z.strictObject({
    steps: z
      .array(z.int().positive())
      .min(1)
      .max(200)
      .describe("The steps to do, by their numbers in the answers of try_out, such as [1, 4]."),
  }),
};

export type LoomToolName = keyof typeof loomToolInputs;
export type LoomToolInput<Name extends LoomToolName> = z.infer<(typeof loomToolInputs)[Name]>;

/**
 * What a call asked for, as far as this Loom knows it; undefined where it doesn't fit.
 * A chat keeps calls that were refused, and those of a Loom that took other words.
 */
export function loomToolAsked<Name extends LoomToolName>(
  name: Name,
  input: unknown,
): LoomToolInput<Name> | undefined {
  const schema: z.ZodType = loomToolInputs[name];
  const read = schema.safeParse(input);
  if (read.success) return read.data as LoomToolInput<Name>;
  const known = structuredClone(input);
  for (const issue of read.error.issues) {
    if (issue.code !== "unrecognized_keys") return undefined;
    const holder = issue.path.reduce<unknown>(
      (at, key) => (at as Record<PropertyKey, unknown>)[key],
      known,
    );
    for (const key of issue.keys) delete (holder as Record<string, unknown>)[key];
  }
  return schema.safeParse(known).data as LoomToolInput<Name> | undefined;
}

/** The full name an agent calls one of Loom's tools by. */
export const loomToolId = (name: LoomToolName): string => `mcp__${loomServerName}__${name}`;

const byId = new Map(
  (Object.keys(loomToolInputs) as LoomToolName[]).map((name) => [loomToolId(name), name]),
);

/** Which of Loom's tools goes by this name; undefined for any other tool. */
export const loomToolOf = (id: string): LoomToolName | undefined => byId.get(id);

/** Blocks of a Page, as the editor's JSON (`pageDoc`). */
const blocks = z.looseObject({ type: z.string() });
/** What a row holds for a Property, both by the name they had then; empty is "". */
const valueInWords = z.object({ property: z.string(), type: propertyType, value: z.string() });
/** A title or an icon, as it was and as it is. */
const changed = <Value extends z.ZodType>(value: Value) => z.object({ from: value, to: value });

/**
 * What one call did to a Page, as the chat shows it: kept with the chat, whatever
 * becomes of the Page, and so with the format its blocks are in.
 */
export const toolPageChange = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("created"),
    /** Where, in words: "Loom › Ideas". */
    in: z.string(),
    /** What it says, from the start; `cut` when it goes on. */
    text: z.array(blocks),
    format: z.int().positive(),
    cut: z.boolean(),
    cover: pageCover.optional(),
    /** All of its look but the cover. */
    style: pageStyle.optional(),
    /** For a Database: its Properties. */
    properties: z.array(z.object({ name: z.string(), type: propertyType })).optional(),
    /** For a row: the values it was made with. */
    values: z.array(valueInWords).optional(),
    /** Whether it is a Custom block, whose code is the text. */
    block: z.literal(true).optional(),
    /** Whether it is a Template. */
    template: z.literal(true).optional(),
    /** What the Template is called that it was made from. */
    from: z.string().optional(),
    /** What the Page is called that it is a copy of, where that is no Template. */
    copyOf: z.string().optional(),
  }),
  z.object({
    type: z.literal("edited"),
    title: changed(z.string()).optional(),
    icon: changed(z.string().nullable()).optional(),
    cover: changed(pageCover.nullable()).optional(),
    /** The other parts of its look that changed. */
    style: z.array(styleEdit).optional(),
    /** Whether it has all the width now, where that is new. */
    wide: z.boolean().optional(),
    /** For a row: its values, in words, as they were and are; empty is "". */
    values: z
      .array(z.object({ property: z.string(), type: propertyType, ...changed(z.string()).shape }))
      .optional(),
    /** The blocks each passage is in, before and after. */
    passages: z.array(z.object({ before: z.array(blocks), after: z.array(blocks) })),
    format: z.int().positive(),
  }),
  /** A Database's Properties and their values, a line in words for each thing done. */
  z.object({ type: z.literal("setup"), did: z.array(z.string()) }),
  z.object({
    type: z.literal("moved"),
    ...changed(z.string()).shape,
    /** Of a row: the Properties whose values its new place has no room for. */
    left: z.array(z.string()).optional(),
  }),
  /** Rows of a CSV file that came into a Database. */
  z.object({
    type: z.literal("imported"),
    /** What the file is called. */
    file: z.string(),
    rows: z.int().nonnegative(),
    /** Lines whose rows were there already. */
    there: z.int().nonnegative(),
    /** Values that didn't fit, and lines that were left out for one. */
    emptied: z.int().nonnegative(),
    leftOut: z.int().nonnegative(),
    /** The Properties it made. */
    properties: z.array(z.object({ name: z.string(), type: propertyType })),
    /** Where, in words, when the Database was made of the file. */
    in: z.string().optional(),
  }),
  /** With everything inside it: `along` Pages. */
  z.object({ type: z.literal("deleted"), along: z.int().nonnegative() }),
  /** Out of the Trash, with the `along` Pages that went there with it; or to the Version of `at`. */
  z.object({
    type: z.literal("restored"),
    along: z.int().nonnegative(),
    at: z.int().nonnegative().optional(),
  }),
]);
export type ToolPageChange = z.infer<typeof toolPageChange>;

/** A Page a tool of Loom's found, read or changed, by the title it had then. */
export const toolPage = z.object({
  id: z.uuid(),
  title: z.string(),
  /** The Database it was a row of; a Template of that is none. */
  rowOf: z.object({ id: z.uuid(), title: z.string() }).optional(),
  change: toolPageChange.optional(),
});
export type ToolPage = z.infer<typeof toolPage>;

const address = /^(?:\S*\/)?pages\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:[/?#]\S*)?$/i;

/** Where a Page opens, for whoever writes a link to it. */
export const pageAddressOf = (id: string): string => `/pages/${id}`;

const workspaceAddress =
  /^(?:\S*\/)?workspaces\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:[/?#]\S*)?$/i;

/** The id of the Workspace an address leads to; null for anything else. */
export const workspaceIdFrom = (text: string): string | null =>
  workspaceAddress.exec(text.trim())?.[1]?.toLowerCase() ?? null;

const projectAddress = /^(?:\S*\/)?projects\/([a-z\d][a-z\d-]*)\/?(?:[?#]\S*)?$/i;

/** The id of the Project an address leads to; null for anything else, a place in one too. */
export const projectIdFrom = (text: string): string | null =>
  projectAddress.exec(text.trim())?.[1]?.toLowerCase() ?? null;

/** The id of the Page an address leads to, or that is an id already; null for anything else. */
export function pageIdFrom(text: string): string | null {
  const given = text.trim();
  if (z.uuid().safeParse(given).success) return given.toLowerCase();
  return address.exec(given)?.[1]?.toLowerCase() ?? null;
}
