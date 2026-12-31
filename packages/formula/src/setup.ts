// What a line can name: the Databases with their Properties, as the caller sets
// them out. Ids say what is meant, names only how it is read (ADR 0009).

import { t } from "@loom/language";

export type PropertyType =
  | "text"
  | "number"
  | "checkbox"
  | "date"
  | "web"
  | "choice"
  | "tags"
  | "status"
  | "pages"
  | "files"
  | "formula"
  | "button"
  | "id"
  | "created"
  | "edited";

/** What each type is called, and a Property of it that got no name. */
export const typeName = (type: PropertyType): string => t(`databases.types.${type}`);

export interface PropertySetup {
  /** Different from every other Property's, in other Databases too. */
  id: string;
  name: string;
  type: PropertyType;
  /** A Choice's, a Status's or Tags' values, in the person's order. */
  values?: readonly { id: string; name: string }[] | undefined;
  /** For Pages: the id of the one Database it is limited to. */
  linksTo?: string | undefined;
  /** For Pages: limited to a single Page. */
  single?: boolean | undefined;
  /** For Pages: the Property it is the other side of. It gives the Pages that link in by that. */
  mirrors?: string | undefined;
  /** For a Formula: its line as it is stored. */
  formula?: string | undefined;
  /** In the Trash. Leave it in, so that a line can still say its name. */
  deleted?: boolean | undefined;
}

export interface DatabaseSetup {
  id: string;
  name: string;
  properties: readonly PropertySetup[];
  /** What the title of its Pages is called; "Title" without it. */
  titleName?: string | undefined;
  /**
   * For one that whoever writes a line may not know of: the sentence that says so. No
   * name out of it is found, suggested or told apart from one that isn't there. Formulas
   * that are kept go on reading it; `namesOf` tells which of them would say its names.
   */
  unseen?: string | undefined;
  /**
   * What it is kept apart in, by any name. That its Pages link somewhere is a name there
   * only for what is in the same.
   */
  within?: string | undefined;
  /** In the Trash. Leave it in, as with a Property. */
  deleted?: boolean | undefined;
}

/** Where a line stands. */
export interface FormulaPlace {
  database: string;
  /** The Formula it is for, once it has an id: a line can't read that one. */
  property?: string | undefined;
}
