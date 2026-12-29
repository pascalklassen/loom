// What a line can name: the Databases with their Properties, as the caller sets
// them out. Ids say what is meant, names only how it is read (ADR 0009).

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
  | "formula";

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
  /** For a Formula: its line as it is stored. */
  formula?: string | undefined;
  /** In the Trash. Leave it in, so that a line can still say its name. */
  deleted?: boolean | undefined;
}

export interface DatabaseSetup {
  id: string;
  name: string;
  properties: readonly PropertySetup[];
  /**
   * Why its Properties can't be read here, as a sentence for whoever tries: give it with
   * none then. Its Pages can be counted and named all the same.
   */
  unread?: string | undefined;
  /** In the Trash. Leave it in, as with a Property. */
  deleted?: boolean | undefined;
}

/** Where a line stands. */
export interface FormulaPlace {
  database: string;
  /** The Formula it is for, once it has an id: a line can't read that one. */
  property?: string | undefined;
}
