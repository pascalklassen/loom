// What a Property was before it got another type, from the single changes kept of its
// Database, and the way back there: for a Formula that stopped working with that type.

import type { Day, PropertyKind, PropertyType, TypeBefore } from "@loom/contract";
import { t } from "@loom/language";
import { kindAgain, kindOf, kindTrouble, typeToGiveBack, type KindBefore } from "@loom/databases";
import { namedIn } from "@loom/formula";
import { PageError } from "../pages/page-error.ts";
import type { TogetherPages } from "../pages/pages.ts";
import { giveKind, type KindGiven } from "./change-type.ts";
import { everyDatabase, noSuchProperty, oneStatus, type Reader } from "./database-table.ts";

/** What a Property was before it got another type, by the id of that change. */
interface TypeChange extends KindBefore {
  id: number;
}

/**
 * Every other type these Properties of some Databases got, the newest first, for as long as
 * single changes are kept.
 */
function typeChanges(
  db: Reader,
  databases: readonly string[],
  properties: readonly string[],
): TypeChange[] {
  return db
    .all<{ id: number; edit: string }>(
      `SELECT id, edit FROM page_changes
       WHERE page_id IN (SELECT value FROM json_each(?)) AND edit ->> 'type' = 'setup'
         AND edit ->> 'of' = 'property' AND edit ->> 'field' = 'type'
         AND edit ->> 'id' IN (SELECT value FROM json_each(?))
       ORDER BY id DESC`,
      JSON.stringify(databases),
      JSON.stringify(properties),
    )
    .map(({ id, edit }) => {
      const change = JSON.parse(edit) as { id: string; before: PropertyKind };
      return { id, property: change.id, kind: change.before };
    });
}

/**
 * Which Property has to be again what it was for a Formula to work, if that is known. It can
 * be one of another Database, but not of one in the Trash, where nothing is changed.
 */
export function typeBefore(db: Reader, formulaId: string): TypeBefore | null {
  const all = everyDatabase(db);
  const named = new Set(
    all.flatMap(({ properties }) => properties.flatMap(({ formula }) => namedIn(formula ?? ""))),
  );
  const homes = all.filter(({ properties }) => properties.some(({ id }) => named.has(id)));
  const changes = typeChanges(
    db,
    homes.map(({ id }) => id),
    [...named],
  );
  const found = typeToGiveBack(all, formulaId, changes);
  const home = homes.find(({ properties }) => properties.some(({ id }) => id === found?.property));
  const property = home?.properties.find(({ id }) => id === found?.property);
  if (!found || !home || home.deleted || !property || property.deleted) return null;
  const { id, name, type } = property;
  return { databaseId: home.id, property: { id, name, type }, was: found.kind.type };
}

/**
 * Gives a Property back the type it had, as it was set up then. A row where nobody gave it
 * another value since holds what it held, wherever it is, also what didn't fit the types in
 * between.
 */
export function giveTypeBack(
  db: Reader,
  pages: TogetherPages,
  asked: {
    databaseId: string;
    propertyId: string;
    type: PropertyType;
    emptying: number;
    today: Day;
  },
): KindGiven {
  const { databaseId, propertyId: id, type, emptying, today } = asked;
  const { properties } = pages.setup(databaseId);
  const property = properties.find((each) => each.id === id && !each.deleted);
  if (!property) throw noSuchProperty();
  if (property.type === type) return { asks: null, kept: null };
  const before = typeChanges(db, [databaseId], [id]).find(({ kind }) => kind.type === type);
  if (!before) {
    throw new PageError("conflict", () =>
      t("refused.databases.forgotKind", { name: property.name }),
    );
  }
  if (kindTrouble(property, type, properties) !== null) throw new PageError("conflict", oneStatus);
  const given = giveKind(db, pages, {
    databaseId,
    propertyId: id,
    to: () => kindAgain(before.kind, kindOf(property)),
    given: pages.givenSince(id, before.id),
    emptying,
    today,
  });
  if (!given.asks) pages.giveBackOfType(id, before.id);
  return given;
}
