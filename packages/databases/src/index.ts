// What a Database's values mean, as rules alone: how one is read from words and
// shown in words, what a Property may be called, which rows fit a condition. A
// window and the server run the same ones. It knows no database, screen or
// clock: whoever asks says what day it is.

export { asLine, fits, type Condition } from "./conditions.ts";
export { addDays, dayInWords, readDay } from "./days.ts";
export {
  freeName,
  nameTrouble,
  newSetup,
  propertiesOf,
  shownIn,
  typeNames,
  type NewProperty,
} from "./properties.ts";
export { fittingValue, readValue, valueInWords, valueToEdit, type ReadValue } from "./values.ts";
