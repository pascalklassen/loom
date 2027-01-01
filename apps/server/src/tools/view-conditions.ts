// A condition of a View, in its filter or in a rule for a colour, in an agent's words: by
// the names of what it asks. And what is wrong with a View, in such words too.

import { isDeepStrictEqual } from "node:util";
import type {
  DatabaseSetup,
  Property,
  StatusPart,
  ViewCondition,
  ViewInText,
} from "@loom/contract";
import {
  askedTitle,
  asksForDay,
  asksForNumber,
  asksForValue,
  asksForWords,
  conditionCounts,
  isTitleNamed,
  optionNamed,
  optionOf,
  propertiesOf,
  shownType,
  totalsOfColumn,
  typeName,
  viewFault,
  type ViewFault,
} from "@loom/databases";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { asContent } from "./content.ts";
import { noSuchOption, propertyNamed } from "./row-values.ts";

/** Whether a View has this already; then it may stay, whatever became of its Property. */
export const isAmong = (had: readonly object[], asked: object): boolean =>
  had.some((each) => isDeepStrictEqual(each, asked));

type WrittenCondition = Exclude<NonNullable<ViewInText["filters"]>[number], { filters: unknown }>;
/** One by its names. The others say by ids what counts for nothing now. */
type AskedCondition = Exclude<WrittenCondition, { skipped: unknown }>;

/** By the names of what it asks; null for one that counts for nothing now. */
export function conditionSaid(setup: DatabaseSetup, condition: ViewCondition) {
  const { property: id, test, value } = condition;
  const property = [askedTitle(setup), ...setup.properties].find((each) => each.id === id);
  if (!property || !conditionCounts(setup, condition)) return null;
  if (typeof value === "number") return { property: property.name, test, number: value };
  if (asksForWords(test)) return { property: property.name, test, words: String(value) };
  if (asksForDay(test)) return { property: property.name, test, day: String(value) };
  const option = asksForValue(test) ? optionOf(property, value ?? null) : undefined;
  return {
    property: property.name,
    test,
    ...(option ? { value: option.name } : {}),
    ...(asksForValue(test) && !option ? { part: value as StatusPart } : {}),
  };
}

export interface AboutConditions {
  setup: DatabaseSetup;
  /** What the View asks already, which may stay. */
  had: readonly ViewCondition[];
  /** Whether it stands in a Page's text, and can ask for that Page. */
  inPage: boolean;
  refuseUnseen: (property: Property) => void;
}

/** The condition an agent gives, by ids. */
export function conditionGiven(
  { property: name, test, value, part, number, words, day: picked }: AskedCondition,
  { setup, had, inPage, refuseUnseen }: AboutConditions,
): ViewCondition {
  const property = isTitleNamed(name, setup)
    ? askedTitle(setup)
    : propertyNamed(propertiesOf(setup), name);
  // A value that isn't there leaves none.
  const wanted = asksForNumber(test)
    ? number
    : asksForWords(test)
      ? words
      : asksForDay(test)
        ? picked
        : value === undefined
          ? part
          : optionNamed(property, value)?.id;
  const condition: ViewCondition = {
    property: property.id,
    test,
    ...(wanted === undefined ? {} : { value: wanted }),
  };
  const fault = viewFault(
    setup,
    { filters: [...had], sorts: [] },
    { filters: [condition] },
    inPage,
  );
  if (fault && fault.is !== "value") throw faulty(fault);
  // `value` and `part` are both about the one value of a condition, so which it is has to be clear.
  if (!asksForValue(test) && (value !== undefined || part !== undefined)) {
    throw new ToolRefusal("`value` and `part` are for the tests “is” and “not”.");
  }
  if (!asksForNumber(test) && number !== undefined) {
    throw new ToolRefusal("`number` is for the tests “less-than”, “more-than” and “exactly”.");
  }
  if (!asksForWords(test) && words !== undefined) {
    throw new ToolRefusal("`words` is for the tests “contains” and “lacks”.");
  }
  if (!asksForDay(test) && picked !== undefined) {
    throw new ToolRefusal("`day` is for the tests “on”, “before” and “after”.");
  }
  if (asksForValue(test) && (value === undefined) === (part === undefined)) {
    throw new ToolRefusal(
      "“is” and “not” need the name of a `value`, or of a Status a whole `part`.",
    );
  }
  if (fault) throw part === undefined ? faulty(fault) : new ToolRefusal("Only a Status has parts.");
  if (!isAmong(had, condition)) refuseUnseen(property);
  return condition;
}

/** What is wrong with a View, in the agent's words. */
export function faulty(fault: ViewFault): ToolRefusal {
  const about = (sentence: string) =>
    new ToolRefusal(`${sentence}\n${asContent(fault.property!.name)}`);
  switch (fault.is) {
    case "gone":
      return new ToolRefusal("There is no such Property in this Database.");
    case "this-page":
      return new ToolRefusal("“this-page” is only for a View in a Page's text.");
    case "twice":
      return new ToolRefusal("`sorts` names each Property once.");
    case "broken":
      return about(
        fault.in === "sorts"
          ? "Rows can't be sorted by a Formula that doesn't work."
          : "A Formula that doesn't work can't be asked.",
      );
    case "test": {
      const type = typeName(shownType(fault.property));
      if (fault.tests.length === 0) {
        return about("A Button holds no value, so nothing can be asked of it.");
      }
      return new ToolRefusal(
        `A ${type} is asked one of: ${fault.tests.join(", ")}. find with \`where\`, can ask more.`,
      );
    }
    case "value":
      return noSuchOption(fault.property);
    case "pages":
      return about("Rows can't be sorted by a Pages Property, nor by a Formula that gives Pages.");
    case "files":
      return about("Rows can't be sorted by files.");
    case "button":
      return about("Rows can't be sorted by a Button, which holds no value.");
    case "columns":
      return about("A board's columns come from a Status or a Choice.");
    case "days":
      return about(
        "The days of a calendar or a timeline come from a Date, or a Formula that gives one.",
      );
    case "number":
      return new ToolRefusal("“less-than”, “more-than” and “exactly” need a `number`.");
    case "words":
      return new ToolRefusal("“contains” and “lacks” need `words`.");
    case "day":
      return new ToolRefusal("“on”, “before” and “after” need a `day`.");
    case "groups":
      return about(
        "Rows can't be grouped by this: `groups` takes a Status, a Choice, a Checkbox, a Date, a Pages Property with `single`, or a Formula that gives a Date or a tick.",
      );
    case "under":
      return about(
        "Rows can't stand under each other by this: `under` takes a Pages Property with `linksTo` this same Database and with `single`.",
      );
    case "step":
      return new ToolRefusal("`step` is only for a Date.");
    case "total": {
      const can = totalsOfColumn(fault.property);
      return about(
        can.length === 0 ? "This has no totals." : `The totals of this are: ${can.join(", ")}.`,
      );
    }
    case "total-of-titles":
      return new ToolRefusal("“Title” has only the total “count”.");
    case "tiles":
      return new ToolRefusal("A dashboard shows each of its Views once.");
    case "total-twice":
      return new ToolRefusal("`totals` names each Property once.");
  }
}
