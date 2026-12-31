// What a row holds, as text in an export: in words for a Page's file and a table in
// one, bare for a spreadsheet. This is the one place where a Property's value becomes
// text here. A Formula is one more value, worked out on the day of the export; one that
// gives none for a row says so with Excel's code.

import type { HeldFile, Property } from "@loom/contract";
import { filesHeld, listIn, shownType, valueInWords, type WorkedOut } from "@loom/databases";
import { words, type Leading } from "@loom/pages/written-out";

/** What a Page is called, and where its file is. */
export type PageOf = (pageId: string) => Leading;

type Database = Pick<WorkedOut, "valuesOf" | "failureOf">;

/** As a person reads it, on whichever day: nothing when it is empty. */
export function valueToRead(
  property: Property,
  { valuesOf, failureOf }: Database,
  rowId: string,
  pageOf: PageOf,
  /** Where a file is, null for one that is missing; without it files are only named. */
  fileAt: (file: HeldFile) => string | null = () => null,
): Leading[] {
  const failure = failureOf(rowId, property.id);
  if (failure) return [words(failure.error)];
  const value = valuesOf(rowId)[property.id] ?? null;
  if (shownType(property) === "pages") {
    return listIn(value).flatMap((id, index) => [...(index > 0 ? [words(", ")] : []), pageOf(id)]);
  }
  if (property.type === "files") {
    return filesHeld(value).flatMap((file, index) => [
      ...(index > 0 ? [words(", ")] : []),
      { text: file.name, address: fileAt(file) },
    ]);
  }
  const text = valueInWords(property, value);
  if (text === "") return [];
  return [property.type === "web" ? { text, address: String(value) } : words(text)];
}

/**
 * For a cell a spreadsheet can count with: a number is one, a day is written as
 * 2026-12-28, and a web address is all of it, as a cell leads nowhere by itself.
 */
export function valueToCount(
  property: Property,
  { valuesOf, failureOf }: Database,
  rowId: string,
  pageOf: PageOf,
): string | number {
  const failure = failureOf(rowId, property.id);
  if (failure) return failure.error;
  const value = valuesOf(rowId)[property.id] ?? null;
  if (typeof value === "number") return value;
  const type = shownType(property);
  return (type === "date" || type === "web") && typeof value === "string"
    ? value
    : valueInWords(property, value, { titleOf: (id) => pageOf(id).text });
}
