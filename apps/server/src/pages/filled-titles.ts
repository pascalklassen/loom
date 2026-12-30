// The titles that a Template gives its new rows: `titleParts` of @loom/databases says what
// one takes, and here a row that isn't kept yet is worked out for it.

import { isTemplate, maxPageTitle, type Day, type Page, type RowValues } from "@loom/contract";
import {
  filledTitle,
  fillsIn,
  formulasAmong,
  titleParts,
  titleRetold,
  withGives,
  type NamedDatabase,
  type TitleHome,
} from "@loom/databases";
import { everyDatabase, type Reader } from "../databases/database-table.ts";
import { workedOutIn } from "../databases/work-out.ts";
import { forThePerson } from "../settings/for-the-person.ts";

/** The title of a row that would hold this. */
export type TitleOf = (values: RowValues) => string;

/** Null for a Template whose title takes nothing from its rows. */
export function titlesFrom(
  db: Reader,
  template: Page,
  { pages, today }: { pages: () => readonly Page[]; today: Day },
): TitleOf | null {
  const databaseId = template.parentId;
  if (!isTemplate(template) || databaseId === null || !template.title.includes("{")) return null;
  /** The rows that aren't kept yet, each worked out once. */
  const rows = new Map<string, RowValues>();
  const all = everyDatabase(db);
  let there: Map<string, Pick<Page, "id" | "title" | "parentId" | "template">> | undefined;
  const known = () => (there ??= new Map(pages().map((page) => [page.id, page])));
  const worked = workedOutIn(db, {
    databaseId,
    all,
    pages: () => known().values(),
    today,
    heldBy: (rowId) => rows.get(rowId),
  });
  if (!worked) return null;
  const parts = titleParts(template.title, { id: databaseId, ...worked });
  if (!parts.some((part) => typeof part !== "string" && fillsIn(part))) return null;
  return (values) => {
    const id = `new row ${rows.size + 1}`;
    rows.set(id, values);
    const title = forThePerson(db, () =>
      filledTitle(parts, {
        values: worked.valuesOf(id),
        give: (formula) => worked.give(formula, id),
        titleOf: (pageId) => known().get(pageId)?.title ?? "",
      }),
    );
    return title.slice(0, maxPageTitle);
  };
}

/** The titles of these Templates of a Database, once one of its Properties has another name. */
export function titlesRetold(
  db: Reader,
  databaseId: string,
  templates: readonly Pick<Page, "id" | "title">[],
  change: () => void,
): { id: string; title: string }[] {
  const before = titleHome(everyDatabase(db), databaseId);
  change();
  const now = titleHome(everyDatabase(db), databaseId);
  if (!before || !now) return [];
  return templates.flatMap(({ id, title }) => {
    const to = titleRetold(title, before, now);
    return to === title || to.length > maxPageTitle ? [] : { id, title: to };
  });
}

/** What a title in this Database can take, among all there are. */
export function titleHome(
  all: readonly NamedDatabase[],
  databaseId: string,
): TitleHome | undefined {
  const own = all.find(({ id }) => id === databaseId);
  if (!own) return undefined;
  const formulas = formulasAmong(all);
  return { id: databaseId, setup: withGives(own, formulas), formulas };
}
