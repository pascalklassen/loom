// Which names there are in a Database, and what each means: its own Properties,
// the title, and the Pages that link in.

import { t } from "@loom/language";
import type { DatabaseSetup, PropertySetup } from "./setup.ts";
import { oneCalled, plainName, sameName } from "./same-name.ts";
import { inBrackets, type Meaning } from "./tokens.ts";
import { withHint, type Deleted } from "./wrong.ts";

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
/** Whether it is what a title is called without a name of its own. "Title" always is. */
export const isPlainTitle = (name: string): boolean =>
  sameName(name, "Title") || sameName(name, t("databases.title"));
export const shownName = (name: string): string => name.trim() || t("common.untitled");

export const valuesOf = (property: PropertySetup | undefined) =>
  (property?.values ?? []).map(({ id, name }) => ({
    id,
    name: name.trim() === "" ? t("common.untitled") : name,
  }));

interface DatabaseNames {
  names: ReadonlyMap<string, DatabaseSetup>;
  /** Those whose titles are the same, by that as a plain name. */
  alike: ReadonlyMap<string, readonly DatabaseSetup[]>;
}
/** What tells one Database from another: "Price, Amount and more". */
export function firstNames({ properties }: DatabaseSetup): string {
  const names = properties.filter(({ deleted }) => !deleted).map(({ name }) => shownName(name));
  if (names.length === 0) return t("formula.wrong.noProperties");
  const first = names.slice(0, 3).join(", ");
  return names.length > 3 ? t("formula.wrong.firstProperties", { names: first }) : first;
}

export class Names {
  readonly databases: ReadonlyMap<string, DatabaseSetup>;
  readonly #properties = new Map<string, { property: PropertySetup; database: DatabaseSetup }>();
  readonly #linksTo = new Map<string, { property: PropertySetup; database: DatabaseSetup }[]>();
  readonly #scopes = new Map<string, Scope>();
  readonly #called = new Map<string | undefined, DatabaseNames>();

  constructor(databases: Iterable<DatabaseSetup>) {
    this.databases = new Map([...databases].map((database) => [database.id, database]));
    for (const database of this.databases.values()) {
      for (const property of database.properties) {
        const owned = { property, database };
        this.#properties.set(property.id, owned);
        if (property.type !== "pages" || property.linksTo === undefined) continue;
        // The other side of a link is no link of its own that leads in.
        if (property.mirrors !== undefined) continue;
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
      if ("property" in meaning) called.set(`${meaning.is} ${meaning.property}`, name);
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
    const titled = (home?.unseen === undefined && home?.titleName) || t("databases.title");
    const title = add(loosely.has(plainName(titled)) ? t("formula.pageTitle") : titled, {
      is: "title",
    });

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
    return isPlainTitle(name) ? names.find(({ meaning }) => meaning.is === "title") : undefined;
  }

  /** The names of the Databases that can be told from one of them, each different. */
  databasesFrom(database: string): DatabaseNames {
    const within = this.databases.get(database)?.within;
    const known = this.#called.get(within);
    if (known) return known;
    const there = [...this.databases.values()].filter(
      (each) =>
        !each.deleted &&
        each.unseen === undefined &&
        (each.within === undefined || each.within === within),
    );
    const names = new Map<string, DatabaseSetup>();
    const alike = Map.groupBy(there, ({ name }) => plainName(shownName(name)));
    const several = [...alike.values()].filter((all) => all.length > 1);
    for (const all of alike.values()) {
      if (all.length === 1) names.set(shownName(all[0]!.name), all[0]!);
    }
    // In an order that stays, whoever asks.
    for (const all of several) {
      let count = 0;
      for (const each of all.toSorted((a, b) => (a.id < b.id ? -1 : 1))) {
        let name: string;
        do name = `${shownName(each.name)} ${(count += 1)}`;
        while (alike.has(plainName(name)));
        names.set(name, each);
      }
    }
    const found = { names, alike };
    this.#called.set(within, found);
    return found;
  }

  /** The Database that a name in ALL means, or why it means none. */
  findDatabase(from: string, name: string): DatabaseSetup | { message: string; deleted?: Deleted } {
    const { names, alike } = this.databasesFrom(from);
    const all = [...names].map(([each, database]) => ({ name: each, database }));
    // An agent has its address.
    const address = name.trim().split("/").at(-1);
    const found =
      all.find(({ database }) => database.id === address)?.database ??
      oneCalled(all, name)?.database;
    if (found) return found;
    const same = alike.get(plainName(name)) ?? [];
    if (same.length > 0) {
      const each = all
        .filter(({ database }) => same.includes(database))
        .map((one) =>
          t("formula.wrong.hasProperties", {
            name: inBrackets(one.name),
            properties: firstNames(one.database),
          }),
        );
      return {
        message: t("formula.wrong.severalDatabases", {
          name: shownName(name),
          each: each.join(", "),
        }),
      };
    }
    const within = this.databases.get(from)?.within;
    const gone = [...this.databases.values()].find(
      (each) =>
        each.deleted &&
        each.unseen === undefined &&
        (each.within === undefined || each.within === within) &&
        sameName(shownName(each.name), name),
    );
    if (gone) {
      return {
        message: t("formula.wrong.deleted", { name: shownName(gone.name) }),
        deleted: { database: gone.id },
      };
    }
    const close = nearest(
      name,
      all.map((each) => each.name),
    );
    const hint = close === undefined ? "" : t("formula.hints.close", { name: close });
    return { message: withHint(t("formula.wrong.noDatabase", { name: shownName(name) }), hint) };
  }

  /** What a name is called where it stands; the Database counts for the title only. */
  nameOf(meaning: Meaning, database: string | undefined): string {
    if (meaning.is === "database") {
      const { names } = this.databasesFrom(database ?? "");
      const [name] = [...names].find(([, { id }]) => id === meaning.database) ?? [];
      if (name !== undefined) return name;
      const known = this.databases.get(meaning.database);
      return known ? shownName(known.name) : lostName;
    }
    if (meaning.is === "title")
      return database === undefined ? t("databases.title") : this.in(database).title;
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
      const all = several.map((way) => `[${way}]`).join(t("formula.orElse"));
      return { message: t("formula.wrong.linksTwice", { name: shownName(name), ways: all }) };
    }
    const gone = deleted.get(plainName(name));
    if (gone)
      return { message: t("formula.wrong.deleted", { name: gone.name }), deleted: gone.deleted };
    if (name.trim() === "") return { message: t("formula.wrong.emptyBrackets") };
    const other = [...this.databasesFrom(database).names].find(([each]) => sameName(each, name));
    if (other) {
      const [called] = other;
      return {
        message: t("formula.wrong.notLinked", {
          name: shownName(called),
          all: `ALL(${inBrackets(called)})`,
        }),
      };
    }
    const close = nearest(
      name,
      names.map((each) => each.name),
    );
    const hint = close === undefined ? "" : t("formula.hints.close", { name: close });
    return { message: withHint(t("formula.wrong.noProperty", { name: shownName(name) }), hint) };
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
