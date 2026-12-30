// What a Database's values mean, as rules alone: how one is read from words and
// shown in words, what a Property may be called, which rows fit a condition. A
// window and the server run the same ones. It knows no database, screen or
// clock: whoever asks says what day it is.

export {
  anotherType,
  broughtBack,
  buttonsPutRight,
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
  givesDays,
  isDaySettable,
  rowsByDay,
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
export { dayIn, plainNumber } from "./csv-cells.ts";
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
export { oneCalled, sameName, typeNames } from "@loom/formula";
export { addDays, dayInWords, longDay, readDay } from "./days.ts";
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
export { layoutSet, rowsAsDrawn, toldIn } from "./layouts.ts";
export { fromLooms, loomTemplateNamed, loomTemplates } from "./loom-templates.ts";
export {
  freeName,
  kindOf,
  nameOfOld,
  nameTrouble,
  newProperty,
  newSetup,
  propertiesOf,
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
  partNames,
  placed,
  positionAtEnd,
  settled,
  settledSince,
  startOf,
  statusOf,
} from "./options.ts";
export { setupChanges, withSetupEdit } from "./setup-changes.ts";
export {
  heldInWords,
  layoutNames,
  setupChangesInWords,
  setupInWords,
  viewInALine,
  viewInWords,
  type SetupNames,
  type SetupTold,
} from "./setup-words.ts";
export {
  dueDateOf,
  taskGroupNames,
  taskGroupOf,
  taskGroups,
  tasksInOrder,
  withTasksChanged,
  type TaskGroup,
} from "./tasks.ts";
export {
  fittingValue,
  listIn,
  lookNames,
  readValue,
  shownType,
  valueInWords,
  valueToEdit,
  type Around,
  type ReadValue,
} from "./values.ts";
export {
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
  skippedBecause,
  sortsOf,
  sortWays,
  testsFor,
  testsInPage,
  testWords,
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
