// What was done to a Database's setup, in words: for the chat, and for its history.

import type { SetupEdit, StatusPart } from "@loom/contract";
import { partNames } from "./options.ts";

/** A change to a setup, as far as its words go by it. */
export type SetupTold = SetupEdit extends infer Edit
  ? Edit extends SetupEdit
    ? Pick<Edit, "of" | "field" | "to" | "before">
    : never
  : never;

export interface SetupNames {
  /** What the Property is called that it is about, or whose value it is about; a board's columns and the due date, too. */
  property?: string | undefined;
  /** What the View is called that it is about. */
  view?: string | undefined;
  /** What that value is called. */
  option?: string | undefined;
  /** What a Page is called, by its id. */
  titleOf: (pageId: string) => string;
}

/** "Renamed Price to Cost" */
export function setupInWords(
  edit: SetupTold,
  { property = "", option = "", view = "", titleOf }: SetupNames,
): string {
  switch (edit.of) {
    case "database":
      if (edit.field === "dueDate") {
        return edit.to === null
          ? `${property} is no longer the due date`
          : `Made ${property} the due date`;
      }
      return edit.to ? "Made it a Database" : "Made it a plain Page again";
    case "view":
      switch (edit.field) {
        case "there":
          return edit.to
            ? `Added the View “${edit.to.name}”`
            : `Deleted the View “${edit.before?.name ?? view}”`;
        case "name":
          return `Renamed the View “${edit.before}” to “${edit.to}”`;
        case "position":
          return "Put the Views in order";
        case "match":
        case "filters":
          return `Changed the filter of “${view}”`;
        case "sorts":
          return `Changed the sorting of “${view}”`;
        case "shown":
          return `Changed which Properties “${view}” shows`;
        case "widths":
          return `Changed how wide the columns of “${view}” are`;
        case "layout":
          return `Made “${view}” a ${edit.to}`;
        case "by":
          return `“${view}” takes its columns from ${edit.to === null ? "nothing" : property}`;
        case "folded":
          return `Changed which columns of “${view}” are folded`;
      }
    // oxlint-disable-next-line no-fallthrough -- each field above returns
    case "property":
      switch (edit.field) {
        case "there":
          return edit.to ? `Added ${edit.to.name}` : `Deleted ${edit.before?.name ?? property}`;
        case "name":
          return `Renamed ${edit.before} to ${edit.to}`;
        case "linksTo":
          return `${property} links ${edit.to === null ? "to any Page" : `only to ${titleOf(edit.to)}`}`;
        case "single":
          return `${property} ${edit.to ? "links to one Page" : "can link to several Pages"}`;
      }
    // oxlint-disable-next-line no-fallthrough -- each field above returns
    case "option":
      switch (edit.field) {
        case "there":
          return edit.to
            ? `Added ${edit.to.name} to ${property}`
            : `Deleted ${edit.before?.name ?? option} from ${property}`;
        case "name":
          return `Renamed ${edit.before} to ${edit.to} in ${property}`;
        case "part":
          return `Moved ${option} to ${partNames[edit.to as StatusPart]} in ${property}`;
        case "position":
          return `Put the values of ${property} in order`;
      }
  }
}
