// A Loom file: Pages with all that Loom keeps of them, for a Loom to import as they were
// (docs/adr/0028-a-loom-file-holds-pages-as-they-are-kept.md). It is a zip file with
// `loom.json`, which says what is in it, a JSON file for each Page, and the Attachments by
// their ids. Here is what those JSON files hold; loom-file-written.ts writes them, and
// page-imports.ts reads them.
//
// What a Page holds is in the form it has in the database, with the ids it has there. So a
// change to that form is one to this: a file is refused by a Loom that lacks the last
// migration older builds can't live with (`needs`), and a migration that changes what is
// kept already raises `loomFileFormat` and has older files brought up as they are read.

import {
  attachmentId,
  databaseSetup,
  day,
  page,
  pageDoc,
  maxInstructions,
  projectId,
  projectName,
  property,
  propertyId,
  rowValues,
  storedValue,
} from "@loom/contract";
import { z } from "zod";

export const loomFileFormat = 1;

export const manifestName = "loom.json";
export const pageName = (id: string): string => `pages/${id}.json`;
export const attachmentName = (id: string): string => `attachments/${id}`;

const pageId = z.uuid();

/** What tells a Loom file, and whether this Loom can read it: looked at before all else. */
export const manifestHead = z.object({
  loom: z.literal("pages"),
  format: z.int().positive(),
  /** The last migration, by its id, without which a Loom would lose some of what is in it. */
  needs: z.string(),
});

export const manifest = manifestHead.extend({
  name: z.string(),
  madeAt: z.int().nonnegative(),
  /** Those its Pages were in, in their order. */
  projects: z
    .array(
      z.object({
        id: projectId,
        name: projectName,
        instructions: z.string().max(maxInstructions).nullable(),
      }),
    )
    .min(1),
  /** In the tree's order: each before those inside it. */
  pages: z.array(pageId).min(1),
  /** How many Attachments the Loom it is from didn't have any more. */
  missing: z.int().nonnegative(),
  attachments: z.array(z.object({ id: attachmentId, size: z.int().nonnegative() })),
  /** The Pages that those in it name, and that aren't in it. */
  outside: z.array(z.object({ id: pageId, title: z.string() })),
});
export type Manifest = z.infer<typeof manifest>;

/** As a row is compared with its Template: values, and the parts of its look as JSON. */
const given = z.record(z.string(), z.union([storedValue, z.string()]).nullable());
const keptRepeat = z.object({
  page: z.string(),
  lookedOn: day.nullable(),
  rows: z.array(
    z.object({
      day,
      pageId,
      state: z.enum(["made", "away", "theirs"]),
      madeWith: z.object({ held: given, given, inside: z.int().nonnegative() }).nullable(),
    }),
  ),
});

export const filedPage = z.object({
  page: page
    .pick({
      id: true,
      projectId: true,
      position: true,
      title: true,
      icon: true,
      wide: true,
      style: true,
      createdAt: true,
      updatedAt: true,
    })
    .extend({
      /** Null for one that is on top in the file, wherever it was. */
      parentId: pageId.nullable(),
      template: z.boolean(),
      block: z.boolean(),
      locked: z.boolean(),
    }),
  /** The format `doc` is in (`pageFormat` of `@loom/pages`). */
  format: z.int().positive(),
  doc: pageDoc,
  /** The blocks of its text that links lead to. */
  parts: z.array(z.object({ id: pageId, at: z.int().nonnegative().nullable(), words: z.string() })),
  values: rowValues,
  /** Of a row that comes without its Database: the Properties its values are for. */
  home: z.array(property).optional(),
  /** What Claude put into it as a row, and from what, so that it is still Claude's to change. */
  filled: z.array(
    z.object({ property: propertyId, value: storedValue.nullable(), madeFrom: z.string() }),
  ),
  /** A Database's. */
  setup: databaseSetup.nullable(),
  /** The last number that each ID of the Database gave, also to a row that is gone. */
  lastIds: z.record(propertyId, z.int()),
  /** Of the Database that keeps the daily notes: the Date that says which day each is for. */
  dayProperty: propertyId.nullable(),
  /** Of a Template: the rows it made by itself. */
  repeats: z.array(keptRepeat),
});
export type FiledPage = z.infer<typeof filedPage>;
