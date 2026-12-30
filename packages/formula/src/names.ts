// Which names there are in a Database, and what each means: its own Properties,
// the title, and the Pages that link in.

import type { DatabaseSetup, PropertySetup } from "./setup.ts";
import { oneCalled, plainName, sameName } from "./same-name.ts";
import type { Meaning } from "./tokens.ts";
import type { Deleted } from "./wrong.ts";

export interface Named {
  name: string;
  meaning: Meaning;
  /** The Property meant, or the one the links that come in are made by. */
  property?: PropertySetup;
}
interface Scope {
  names: readonly Named[];
  exactly: ReadonlyMap<string, Named>;
  /** The names by which one can be meant, plain ones. */
  loosely: ReadonlySet<string>;
  title: string;
  /** The name of a Property, or of the Pages that link in by one. */
  called: ReadonlyMap<string, string>;
  /** What several ways in would all be called, and the name of each. */
  ways: ReadonlyMap<string, readonly string[]>;
  /** What is in the Trash, by the name it had. */
  deleted: ReadonlyMap<string, { name: string; deleted: Deleted }>;
}

/** What stands for a name nobody knows any more, as in Excel. */
export const lostName = "#REF!";
/** What a Page's title is called where its Database has no name for it, or none is known. */
export const plainTitle = "Title";
const shownName = (name: string) => name.trim() || "Untitled";

export const valuesOf = (property: PropertySetup | undefined) =>
  (property?.values ?? []).map(({ id, name }) => ({
    id,
    name: name.trim() === "" ? "Untitled" : name,
  }));

export class Names {
  readonly databases: ReadonlyMap<string, DatabaseSetup>;
  readonly #properties = new Map<string, { property: PropertySetup; database: DatabaseSetup }>();
  readonly #linksTo = new Map<string, { property: PropertySetup; database: DatabaseSetup }[]>();
  readonly #scopes = new Map<string, Scope>();

  constructor(databases: Iterable<DatabaseSetup>) {
    this.databases = new Map([...databases].map((database) => [database.id, database]));
    for (const database of this.databases.values()) {
      for (const property of database.properties) {
        const owned = { property, database };
        this.#properties.set(property.id, owned);
        if (property.type !== "pages" || property.linksTo === undefined) continue;
        const ways = this.#linksTo.get(property.linksTo);
        if (ways) ways.push(owned);
        else this.#linksTo.set(property.linksTo, [owned]);
      }
    }
  }

  property(id: string) {
    return this.#properties.get(id);
  }

  /** The names in a Database, each different, so that what is shown can be read again. */
  in(database: string): Scope {
    const known = this.#scopes.get(database);
    if (known) return known;
    const names: Named[] = [];
    const exactly = new Map<string, Named>();
    const loosely = new Set<string>();
    const called = new Map<string, string>();
    const add = (wanted: string, meaning: Meaning, property?: PropertySetup) => {
      // Two Properties can have names that count as the same; whatever comes later can't.
      const taken = (name: string) =>
        exactly.has(name) || (meaning.is !== "property" && loosely.has(plainName(name)));
      let name = wanted;
      for (let count = 2; taken(name); count += 1) name = `${wanted} ${count}`;
      const named: Named = { name, meaning, ...(property ? { property } : {}) };
      names.push(named);
      exactly.set(name, named);
      if (meaning.is !== "title") called.set(`${meaning.is} ${meaning.property}`, name);
      loosely.add(plainName(name));
      return name;
    };

    const home = this.databases.get(database);
    const deleted = new Map<string, { name: string; deleted: Deleted }>();
    const gone = (name: string, what: Deleted) =>
      deleted.set(plainName(name), { name: shownName(name), deleted: what });
    for (const property of (home?.unseen === undefined && home?.properties) || []) {
      if (property.deleted) gone(property.name, { database, property: property.id });
      else add(shownName(property.name), { is: "property", property: property.id }, property);
    }
    // What a Database that isn't seen calls it is no one's to know either.
    const titled = (home?.unseen === undefined && home?.titleName) || plainTitle;
    const title = add(loosely.has(plainName(titled)) ? "Page title" : titled, { is: "title" });

    const seen = this.#linksTo
      .get(database)
      ?.filter(
        ({ database: { unseen, within } }) =>
          unseen === undefined && (within === undefined || within === home?.within),
      );
    const linked = Map.groupBy(
      (home?.unseen === undefined && seen) || [],
      ({ database: from, property }) => {
        if (from.deleted) gone(from.name, { database: from.id });
        else if (property.deleted) gone(from.name, { database: from.id, property: property.id });
        return from.deleted || property.deleted ? "" : plainName(shownName(from.name));
      },
    );
    linked.delete("");
    const ways = new Map<string, string[]>();
    for (const [name, all] of linked) {
      const wayNames = all.map(({ database: from, property }) => {
        const plain = shownName(from.name);
        const long = `${plain}, ${shownName(property.name)}`;
        const clear = all.length === 1 && !loosely.has(name);
        return add(clear ? plain : long, { is: "linked", property: property.id }, property);
      });
      if (all.length > 1) ways.set(name, wayNames);
    }
    const scope = { names, exactly, loosely, title, called, ways, deleted };
    this.#scopes.set(database, scope);
    return scope;
  }

  /** What a name typed in a Database means. "Title" is the title's too where nothing else has it. */
  find(database: string, name: string): Named | undefined {
    const { names, exactly, loosely } = this.in(database);
    const found = exactly.get(name);
    if (found) return found;
    if (loosely.has(plainName(name))) return oneCalled(names, name);
    return sameName(name, plainTitle)
      ? names.find(({ meaning }) => meaning.is === "title")
      : undefined;
  }

  /** What a name is called where it stands; the Database counts for the title only. */
  nameOf(meaning: Meaning, database: string | undefined): string {
    if (meaning.is === "title")
      return database === undefined ? plainTitle : this.in(database).title;
    const found = this.property(meaning.property);
    if (!found) return lostName;
    const home = meaning.is === "property" ? found.database.id : found.property.linksTo;
    const name = this.in(home ?? "").called.get(`${meaning.is} ${meaning.property}`);
    if (name !== undefined) return name;
    return shownName(meaning.is === "property" ? found.property.name : found.database.name);
  }

  /** The sentence for one whose Property is in a Database that may not be known of here. */
  unseen(property: string): string | undefined {
    return this.property(property)?.database.unseen;
  }

  /** A Choice's, a Status's or Tags' values. One without a name goes by "Untitled" too. */
  valuesOf(property: string): readonly { id: string; name: string }[] {
    return valuesOf(this.property(property)?.property);
  }

  /** Why a name that wasn't found means nothing, in a sentence. */
  whyNot(database: string, name: string): { message: string; deleted?: Deleted } {
    const { ways, deleted, names } = this.in(database);
    const several = ways.get(plainName(name));
    if (several) {
      const all = several.map((way) => `[${way}]`).join(" or ");
      return { message: `${shownName(name)} link here in more than one way. Write ${all}.` };
    }
    const gone = deleted.get(plainName(name));
    if (gone) return { message: `${gone.name} was deleted.`, deleted: gone.deleted };
    if (name.trim() === "") return { message: "There is no name in these brackets." };
    const close = nearest(
      name,
      names.map((each) => each.name),
    );
    const hint = close === undefined ? "" : ` Did you mean ${close}?`;
    return { message: `There is no Property called ${shownName(name)}.${hint}` };
  }
}

/** The one of several names that was most likely meant, if any is close. */
export function nearest(typed: string, names: readonly string[]): string | undefined {
  const wanted = plainName(typed);
  // One slip in a short name, two in a longer one.
  let least = wanted.length < 4 ? 2 : 3;
  let found: string | undefined;
  for (const name of names) {
    if (Math.abs(name.length - wanted.length) >= least || name.length > 100) continue;
    const far = slips(wanted, plainName(name));
    if (far < least) [least, found] = [far, name];
  }
  return found;
}

function slips(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let corner = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j]!;
      row[j] = Math.min(above + 1, row[j - 1]! + 1, corner + (a[i - 1] === b[j - 1] ? 0 : 1));
      corner = above;
    }
  }
  return row[b.length]!;
}
