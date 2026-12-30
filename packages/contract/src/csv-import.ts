// An import: a CSV file whose lines become rows of a Database. What the person picks for
// a file is kept here (`csvPicks`), and what is sent once they have seen what it would do
// (`csvImport`). How a file is read and what becomes of each cell are rules of
// `@loom/databases`, which the window and Claude's tool share.

import { z } from "zod";
import {
  maxOptionName,
  maxPropertyName,
  maxTextValue,
  numberLook,
  propertyId,
  propertyType,
} from "./database-setup.ts";
import { maxPageTitle } from "./page-limits.ts";

/** How much one import takes. */
export const maxCsvBytes = 10 * 1024 * 1024;
export const maxCsvRows = 5000;
/** How many columns of a file can go somewhere. */
export const maxCsvColumns = 200;

export const csvDelimiters = ["\t", ";", "|", ","] as const;
export const csvDelimiter = z.enum(csvDelimiters);
export type CsvDelimiter = z.infer<typeof csvDelimiter>;

/** What stands before a number's decimals: "1.234,56" or "1,234.56". */
export const csvNumbers = z.enum(["comma", "point"]);
export type CsvNumbers = z.infer<typeof csvNumbers>;
/** What comes first in "03/04/2026". */
export const csvDays = z.enum(["day", "month"]);
export type CsvDays = z.infer<typeof csvDays>;

/** A Property that is made for a column. */
export const csvNewProperty = z.object({
  name: z.string().max(maxPropertyName),
  type: propertyType,
  look: numberLook.optional(),
});
export type CsvNewProperty = z.infer<typeof csvNewProperty>;

/** Where a column goes: the rows' titles, a Property, a new one, or nowhere. */
export const csvTarget = z.union([
  z.literal("title"),
  z.object({ property: propertyId }),
  z.object({ new: csvNewProperty }),
  z.null(),
]);
export type CsvTarget = z.infer<typeof csvTarget>;

/** What was picked for a file. What is left out Loom finds out by itself. */
export const csvPicks = z.object({
  delimiter: csvDelimiter.optional(),
  /** The line of the file that names the columns; null where none does. */
  namesIn: z.int().positive().nullable().optional(),
  numbers: csvNumbers.optional(),
  days: csvDays.optional(),
  /** One for each column of the file. */
  columns: z.array(csvTarget).max(maxCsvColumns).optional(),
  /**
   * The columns by which a row is there already, counted from 0; without it all that go
   * somewhere. None: every line is a new row.
   */
  sameBy: z.array(z.int().nonnegative()).max(maxCsvColumns).optional(),
  /** What becomes of a value that doesn't fit: it is empty, or its row is left out. */
  misfits: z.enum(["empty", "leave-out"]).optional(),
});
export type CsvPicks = z.infer<typeof csvPicks>;

/** The names of a file's columns, by which its picks are found again. */
export const csvHeader = z.array(z.string().max(maxTextValue)).max(maxCsvColumns);

/** A value of a row to be made: as Loom keeps it, but an option goes by its name, as it may be new. */
export const csvValue = z.union([
  z.string().max(maxTextValue),
  z.number(),
  z.literal(true),
  z.array(z.string().max(maxOptionName)).max(maxCsvColumns),
]);
export type CsvValue = z.infer<typeof csvValue>;

/** What an import makes. */
export const csvImport = z.object({
  /** The Properties that `values` are for, in that order. */
  columns: z
    .array(z.union([z.object({ property: propertyId }), z.object({ new: csvNewProperty })]))
    .max(maxCsvColumns),
  /** In the order of the file. */
  rows: z
    .array(
      z.object({
        title: z.string().max(maxPageTitle),
        values: z.array(csvValue.nullable()).max(maxCsvColumns),
      }),
    )
    .min(1)
    .max(maxCsvRows),
});
export type CsvImport = z.infer<typeof csvImport>;
