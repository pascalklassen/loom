// What a Database's values mean, as rules alone: how one is read from words and
// shown in words, what a Property may be called, which rows fit a condition. A
// window and the server run the same ones. It knows no database, screen or
// clock: whoever asks says what day it is.

export {
  columnName,
  columnOfNew,
  columnProperties,
  columnsFrom,
  columnsOf,
  makesColumns,
  toldIn,
  valueInColumn,
  valuesOfNewIn,
  type BoardColumn,
} from "./boards.ts";
export { asLine, fits, sameValue, type Condition } from "./conditions.ts";
export { addDays, dayInWords, readDay } from "./days.ts";
export {
  freeName,
  nameTrouble,
  newProperty,
  newSetup,
  propertiesOf,
  shownIn,
  typeNames,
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
export { setupInWords, type SetupNames, type SetupTold } from "./setup-words.ts";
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
  readValue,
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
  viewNamed,
  viewNameTrouble,
  viewPlaced,
  viewPositionAtEnd,
  viewsOf,
  viewTrouble,
  withStaying,
  type Staying,
  type ThisPage,
} from "./views.ts";
