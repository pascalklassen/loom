// Gives a Property another type, or back a whole kind that it had. Its values become
// that by the rules of @loom/databases, as one of the changes that `Pages` keeps. What
// doesn't fit is empty then, so the Property as it was goes into the Trash beside it.

import { randomUUID } from "node:crypto";
import {
  type Day,
  type Property,
  type PropertyFit,
  type PropertyKind,
  type PropertyType,
  type StoredValue,
} from "@loom/contract";
import {
  anotherType,
  buttonsPutRight,
  converted,
  fitOf,
  formulasPutRight,
  nameOfOld,
} from "@loom/databases";
import type { TogetherPages } from "../pages/pages.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import {
  everyDatabase,
  noSuchProperty,
  rowsAway,
  rowsHolding,
  type Reader,
} from "./database-table.ts";

export interface KindToGive {
  databaseId: string;
  propertyId: string;
  /** What it is to be, by all that its rows hold and by what it is now. */
  to: (held: readonly StoredValue[], property: Property) => PropertyKind;
  /** The only rows whose values count, when the others get back what they held before. */
  given?: ReadonlySet<string>;
  /** How many of its values may be empty then. */
  emptying: number;
  today: Day;
}

export interface KindGiven {
  /** What it would lose, when that is more than it may: then nothing was changed. */
  asks: PropertyFit | null;
  /** The Property as it was, in the Trash; null when nothing was lost. */
  kept: string | null;
}

/** A new type, with a value for each different one that is held where it needs that. */
export const asType =
  (type: PropertyType): KindToGive["to"] =>
  (held, property) =>
    anotherType(property, type, held, randomUUID);

export function giveKind(db: Reader, pages: TogetherPages, give: KindToGive): KindGiven {
  // Numbers that become words are written as the person has them, and read so again.
  return forThePerson(db, () => changeKind(db, pages, give));
}

function changeKind(
  db: Reader,
  pages: TogetherPages,
  { databaseId, propertyId: id, to, given, emptying, today }: KindToGive,
): KindGiven {
  const { properties, views } = pages.setup(databaseId);
  const property = properties.find((each) => each.id === id && !each.deleted);
  if (!property) throw noSuchProperty();
  const valuesOf = (rows: readonly { page: string; value: StoredValue | null }[]) =>
    rows.flatMap(({ page, value }) =>
      value === null || (given && !given.has(page)) ? [] : [value],
    );
  const { rows = [], templates = [] } = Object.groupBy(
    rowsHolding(db, databaseId, id),
    ({ isTemplate }) => (isTemplate ? "templates" : "rows"),
  );
  const values = valuesOf(rows);
  // Also what Templates hold, and rows in the Trash and those moved elsewhere, which may come back.
  const all = [...values, ...valuesOf([...templates, ...rowsAway(db, databaseId, id)])];
  const kind = to(all, property);
  const { misfits, examples } = fitOf(property, kind, values, today);
  if (misfits > emptying) {
    return { asks: { values: values.length, misfits, examples }, kept: null };
  }
  let kept: string | null = null;
  if (all.some((value) => converted(property, kind, value, today) === undefined)) {
    kept = randomUUID();
    pages.setUp(databaseId, {
      type: "setup",
      of: "property",
      id: kept,
      field: "there",
      to: {
        ...property,
        id: kept,
        name: nameOfOld(property),
        position: rightAfter(property, properties),
        deleted: true,
      },
      copies: id,
    });
    // Restored, it stands beside the one it was.
    for (const view of views) {
      const at = view.shown.indexOf(id);
      if (at === -1) continue;
      pages.setUp(databaseId, {
        type: "setup",
        of: "view",
        id: view.id,
        field: "shown",
        to: view.shown.toSpliced(at + 1, 0, kept),
      });
    }
  }
  const was = everyDatabase(db);
  pages.setUp(databaseId, { type: "setup", of: "property", id, field: "type", to: kind });
  // Those of other Databases that read it too.
  for (const { formula, ...of } of formulasPutRight(databaseId, was, everyDatabase(db))) {
    const setting = { type: "setup", of: "property", field: "formula" } as const;
    pages.setUp(of.databaseId, { ...setting, id: of.propertyId, to: formula });
  }
  const asIs = pages.setup(databaseId).properties;
  for (const button of buttonsPutRight(asIs, id, { from: property, to: kind }, today)) {
    const setting = { type: "setup", of: "property", field: "sets" } as const;
    pages.setUp(databaseId, { ...setting, id: button.id, to: button.sets });
  }
  return { asks: null, kept };
}

function rightAfter({ position }: Property, properties: readonly Property[]): number {
  const next = properties.map((each) => each.position).filter((each) => each > position);
  return next.length > 0 ? (position + Math.min(...next)) / 2 : position + 1;
}
