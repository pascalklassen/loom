// What a Database's values mean, as rules alone: how one is read from words and
// shown in words, what a Property may be called, which rows fit a condition. A
// window and the server run the same ones. It knows no database, screen or
// clock: whoever asks says what day it is.

export {
  anotherType,
  broughtBack,
  setsPutRight,
  converted,
  fitOf,
  kindAgain,
  kindTrouble,
  refitted,
  staysAsItIs,
  type Fit,
} from "./another-type.ts";
export {
  columnName,
  columnOfNew,
  columnProperties,
  columnsFrom,
  columnsOf,
  foldedOf,
  makesColumns,
  valueInColumn,
  valuesOfNewIn,
  type BoardColumn,
} from "./boards.ts";
export {
  dayProperties,
  daysFrom,
  isDaySettable,
  rowsByDay,
  throughTheDay,
  type RowsByDay,
} from "./calendars.ts";
export {
  emptyButton,
  holdsValues,
  isSettable,
  newSet,
  pressOf,
  setInWords,
  setsInWords,
  setsOf,
  setsToday,
  setTrouble,
  type HomeOf,
  type Press,
  type SetNow,
} from "./buttons.ts";
export { csvText, readCsv, titleForCsv, type CsvLine, type CsvTable } from "./csv.ts";
export { dayIn, lookOf, plainNumber } from "./csv-cells.ts";
export { inLook } from "./numbers.ts";
export {
  comparedIn,
  csvHeaderKey,
  csvImportOf,
  csvPlan,
  guessedTargets,
  importableIn,
  newForColumn,
  typesFromCsv,
  type CsvMisfit,
  type CsvPlan,
  type CsvQuestion,
  type CsvRow,
  type RowsThere,
} from "./imports.ts";
export { asLine, fits, sameValue, type Condition } from "./conditions.ts";
export { misfitsCounted, rowsCounted, whatComes, withCommas } from "./import-words.ts";
export { oneCalled, sameName, typeName } from "@loom/formula";
export { datesFor, type DateChoice } from "./date-choices.ts";
export {
  anHourLong,
  clockInWords,
  dateInWords,
  endingAt,
  endingOn,
  isWithin,
  movedTo,
  reachingTo,
  keepingReminder,
  readClock,
  remindedOf,
  readDate,
  restInWords,
  startingAt,
} from "./dates.ts";
export { addDays, dayInWords, longDay, readDay, weekdayNames } from "./days.ts";
export {
  groupNamed,
  groupOf,
  groupProperties,
  groupsFrom,
  groupsOf,
  groupsToPutInto,
  makesGroups,
  newGroups,
  nextStep,
  skippedGroups,
  stepInWords,
  stepName,
  stepStart,
  valueOfNew,
  valuePutInto,
  type Group,
  type GroupedBy,
  type NamedGroup,
} from "./groups.ts";
export {
  looksLikeValues,
  totalInWords,
  totalName,
  totalKindName,
  figureName,
  rowsBehind,
  totalsFor,
  totalsIn,
  totalsOfColumn,
  withTotal,
  workTotal,
  type CountingTotal,
  type OverRows,
  type Total,
} from "./totals.ts";
export {
  databasesRead,
  formulasAmong,
  formulasPutRight,
  typeToGiveBack,
  lineOf,
  typeGiven,
  withGives,
  workedOut,
  type Failure,
  type Gives,
  type KindBefore,
  type LinePutRight,
  type NamedDatabase,
  type ToWorkOut,
  type WorkedOut,
} from "./formulas.ts";
export { blockRows } from "./block-rows.ts";
export { blockValues, readsElsewhere } from "./block-changes.ts";
export { addsUp, hasDays, hasGroups, hasTotals, isInLines } from "./layout-kinds.ts";
export { isUnder, nested, parentIn, parentProperties, underOf, type Nested } from "./sub-items.ts";
export { tilesOf, viewsForTiles } from "./dashboards.ts";
export { layoutSet, rowsAsDrawn, toldIn } from "./layouts.ts";
export { fromLooms, loomTemplateNamed, loomTemplates } from "./loom-templates.ts";
export {
  freeName,
  isTitleNamed,
  kindOf,
  namesKept,
  nameOfOld,
  nameTrouble,
  newProperty,
  newSetup,
  propertiesOf,
  askedTitle,
  titleNameOf,
  shownAtFirst,
  shownIn,
  typeTrouble,
  type NewProperty,
} from "./properties.ts";
export {
  freeOptionName,
  hasOptions,
  heldValue,
  insteadOf,
  isLastOfPart,
  limitTrouble,
  optionNamed,
  optionOf,
  optionsOf,
  optionTrouble,
  partName,
  placed,
  positionAtEnd,
  settled,
  settledSince,
  startOf,
  statusOf,
} from "./options.ts";
export {
  followedBy,
  isFollowable,
  tidyTodayWhen,
  todayIn,
  todayWhenInWords,
  todayWhenTrouble,
} from "./today-when.ts";
export { beforeInWords, minutesInWords, remindersInWords } from "./reminder-words.ts";
export {
  comingReminders,
  dueReminders,
  isDone,
  mayBeDue,
  momentsOf,
  dueAt,
  remindedInWords,
  sameReminder,
  tidyReminders,
  usualMinutes,
  usualReminders,
  type DueReminder,
  type Moment,
} from "./reminders.ts";
export {
  becomesInWords,
  followingFrom,
  rulesInWords,
  ruleTrouble,
  setByRules,
  takesRules,
  tidyRules,
} from "./rules.ts";
export {
  aheads,
  broughtInLine,
  canTake,
  eachIn,
  eachOf,
  newRepeat,
  nextDays,
  ordinal,
  plannedDays,
  repeatDateOf,
  repeatFor,
  repeatInWords,
  repeatNames,
  repeatOf,
  repeatTrouble,
  sameNamed,
  takenValue,
  tidyRepeat,
  withRepeat,
  type BroughtInLine,
  type Each,
  type RepeatedRow,
} from "./repeats.ts";
export { setupChanges, withSetupEdit } from "./setup-changes.ts";
export {
  groupsInWords,
  heldInWords,
  layoutName,
  setupChangesInWords,
  setupInWords,
  totalInFull,
  totalsShown,
  viewInALine,
  viewInWords,
  type SetupNames,
  type SetupTold,
} from "./setup-words.ts";
export {
  dueDateOf,
  isDueBy,
  taskGroupOf,
  taskGroups,
  tasksInOrder,
  withTasksChanged,
  type TaskGroup,
} from "./tasks.ts";
export {
  fittingValue,
  givesDays,
  listIn,
  lookName,
  readTyped,
  readValue,
  shownType,
  valueInWords,
  valueToEdit,
  type Around,
  type ReadValue,
} from "./values.ts";
export { colourIn, colourName, colourOfTotal, coloursOf } from "./colours.ts";
export {
  daysIn,
  movedBy,
  onTimeline,
  placeOf,
  spanInWords,
  ticksOf,
  untilOf,
  type OnTimeline,
  type Span,
  type Tick,
} from "./timelines.ts";
export {
  chartAsTable,
  chartName,
  chartOf,
  chartScale,
  failedInChart,
  mostSeries,
  shareInWords,
  stepOnAxis,
  tickInWords,
  type Chart,
  type ChartPlace,
  type ChartPoint,
  type ChartScale,
} from "./charts.ts";
export { barOf, hasBar, usualBar } from "./bars.ts";
export {
  asksForDay,
  asksForNumber,
  asksForWords,
  conditionCounts,
  asksForValue,
  conditionsOf,
  conditionInWords,
  conditionTrouble,
  conditionValueInWords,
  freeViewName,
  isAskable,
  isSortable,
  newCondition,
  newView,
  plainView,
  rowsOf,
  titleAndProperties,
  withTitle,
  skippedBecause,
  sortsOf,
  sortWays,
  testsFor,
  testsInPage,
  testInWords,
  valuesOfNew,
  valuesOverTemplate,
  viewFault,
  viewNamed,
  viewNameTrouble,
  viewPlaced,
  viewPositionAtEnd,
  viewsOf,
  viewTrouble,
  withColumn,
  withStaying,
  type Staying,
  type GivenValues,
  type ThisPage,
  type ViewFault,
} from "./views.ts";
export {
  isQuick,
  quickEntryOf,
  quickProperties,
  quickStart,
  readQuickValue,
} from "./quick-entry.ts";
export {
  newRowAsks,
  newRowGiven,
  newRowLabel,
  newRowProperties,
  newRowStart,
} from "./new-row-button.ts";
export { hasTyped, textOfRow } from "./finding-rows.ts";
export { lostFrom, viewsThatLost } from "./lost.ts";
export { neededBy, withoutGone } from "./view-names.ts";
export {
  blankFor,
  blanksIn,
  filledTitle,
  fillsIn,
  monthBlankFor,
  titleParts,
  titleRetold,
  type Blank,
  type TitleHome,
  type TitleSource,
} from "./titles.ts";
