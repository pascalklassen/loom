// What a Database is besides its rows: its Properties and its Views, and the
// values its rows hold. All of them are known by id; a name is only shown.
// The calls that change them are in database.ts, the changes as they are kept
// in page.ts (`pageEdit`).

import { z } from "zod";

/** A day, without a time, as "2026-12-28". */
export const day = z.iso.date();
export type Day = z.infer<typeof day>;

export const propertyTypes = [
  "text",
  "number",
  "checkbox",
  "date",
  "web",
  "choice",
  "tags",
  "status",
  "pages",
] as const;
export const propertyType = z.enum(propertyTypes);
export type PropertyType = z.infer<typeof propertyType>;

export const maxTextValue = 10_000;
/** How many of its Tags, or links to Pages, one row holds. */
export const maxInValue = 1000;

/**
 * A row's value for a Property: a text in one line, a number, `true` for a
 * ticked Checkbox, a day, or a web address. Of a Choice and a Status it is the id
 * of one of their options, of Tags a list of those, and of Pages a list of the ids of
 * Pages, some of which may be in the Trash or gone for good. An empty one is
 * null, or not there at all; so are an unticked Checkbox and a list of nothing.
 */
export const storedValue = z.union([
  z.number(),
  z.string().max(maxTextValue),
  z.boolean(),
  z.array(z.uuid()).max(maxInValue),
]);
export type StoredValue = z.infer<typeof storedValue>;

/** Different from every other Property's, in other Databases too. */
export const propertyId = z.uuid();
export const viewId = z.uuid();

/** What a row holds, by Property. Empty ones are left out. */
export const rowValues = z.record(propertyId, storedValue);
export type RowValues = z.infer<typeof rowValues>;

export const maxPropertyName = 100;

/**
 * What a status counts as, whatever the person calls it: "To do", "In progress"
 * and "Done", in this order. Each of the three always has at least one.
 */
export const statusParts = ["todo", "doing", "done"] as const;
export const statusPart = z.enum(statusParts);
export type StatusPart = z.infer<typeof statusPart>;

export const maxOptionName = 100;
/** How many a Property has at most. */
export const maxOptions = 1000;

/** One of the values a Choice, Tags or a Status can have, as the person set them up. */
export const option = z.object({
  /** Different from every other option's, in other Properties too. */
  id: z.uuid(),
  /** A lower one comes first; of a Status, among those of the same part. */
  position: z.number(),
  name: z.string(),
  /** A status's, and only that has one. */
  part: statusPart.optional(),
  /** No row can have it any more; old Versions and Undo still name it. */
  deleted: z.boolean(),
});
export type Option = z.infer<typeof option>;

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
  /** Of a Choice, Tags or a Status, and only there: its values, deleted ones among them. */
  options: z.array(option).optional(),
  /** Of Pages: the one Database whose rows it may link to; any Page without it. */
  linksTo: z.uuid().optional(),
  /** Of Pages: whether a row links to one Page at most. */
  single: z.boolean().optional(),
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
    /** Of what it is a setting: the Page of the Database, the Property, the option, the View. */
    id: z.uuid(),
    field: z.literal(field),
    to: value,
    before: value,
  });

/** One of an option of the Property `in`. */
const optionSetting = <Field extends string, Value extends z.ZodType>(field: Field, value: Value) =>
  setting("option", field, value).extend({ in: propertyId });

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
    setting("property", "linksTo", z.uuid().nullable()),
    setting("property", "single", z.boolean()),
  ]),
  z.discriminatedUnion("field", [
    optionSetting("there", option.nullable()),
    optionSetting("name", z.string()),
    optionSetting("part", statusPart),
    optionSetting("position", z.number()),
  ]),
  setting("view", "shown", z.array(propertyId)),
]);
export type SetupEdit = z.infer<typeof setupEdit>;
