// What a Database is besides its rows: its Properties and its Views, and the
// values its rows hold. All of them are known by id; a name is only shown.
// The calls that change them are in database.ts, the changes as they are kept
// in page.ts (`pageEdit`).

import { z } from "zod";

/** A day, without a time, as "2026-12-28". */
export const day = z.iso.date();
export type Day = z.infer<typeof day>;

export const propertyTypes = ["text", "number", "checkbox", "date"] as const;
export const propertyType = z.enum(propertyTypes);
export type PropertyType = z.infer<typeof propertyType>;

export const maxTextValue = 10_000;

/**
 * A row's value for a Property: a text in one line, a number, `true` for a
 * ticked Checkbox, or a day. An empty one is null, or not there at all; an
 * unticked Checkbox is empty.
 */
export const storedValue = z.union([z.number(), z.string().max(maxTextValue), z.boolean()]);
export type StoredValue = z.infer<typeof storedValue>;

/** Different from every other Property's, in other Databases too. */
export const propertyId = z.uuid();
export const viewId = z.uuid();

/** What a row holds, by Property. Empty ones are left out. */
export const rowValues = z.record(propertyId, storedValue);
export type RowValues = z.infer<typeof rowValues>;

export const maxPropertyName = 100;

export const property = z.object({
  id: propertyId,
  /** A lower one comes first, on a row's page and in lists of Properties. */
  position: z.number(),
  name: z.string(),
  type: propertyType,
  /**
   * In the Trash: shown nowhere, but Views and Formulas may still name it.
   * Nothing puts one there yet (#89).
   */
  deleted: z.boolean(),
});
export type Property = z.infer<typeof property>;

export const view = z.object({
  id: viewId,
  position: z.number(),
  name: z.string(),
  layout: z.enum(["table"]),
  /** The Properties it shows beside the title, in order. */
  shown: z.array(propertyId),
});
export type View = z.infer<typeof view>;

/** How a Database is set up: all of its Properties and Views, each in order. */
export const databaseSetup = z.object({
  properties: z.array(property),
  /** At least one. */
  views: z.array(view),
});
export type DatabaseSetup = z.infer<typeof databaseSetup>;

const setting = <Of extends string, Field extends string, Value extends z.ZodType>(
  of: Of,
  field: Field,
  value: Value,
) =>
  z.object({
    type: z.literal("setup"),
    of: z.literal(of),
    /** Of what it is a setting: the Page of the Database, the Property, the View. */
    id: z.uuid(),
    field: z.literal(field),
    to: value,
    before: value,
  });

/**
 * One setting of a Database's, changed. "there" makes the thing as a whole, or
 * with null takes it away. The newest one wins, setting by setting, so two
 * windows that change different ones don't disturb each other.
 */
export const setupEdit = z.discriminatedUnion("of", [
  setting("database", "there", databaseSetup.nullable()),
  z.discriminatedUnion("field", [
    setting("property", "there", property.nullable()),
    setting("property", "name", z.string()),
  ]),
  setting("view", "shown", z.array(propertyId)),
]);
export type SetupEdit = z.infer<typeof setupEdit>;
