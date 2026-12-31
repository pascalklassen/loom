// Working a formula out for one Page after another, with what the caller knows.

import { t } from "@loom/language";
import {
  dayFrom,
  Failed,
  failures,
  passedOn,
  SeveralPages,
  type KindName,
  type One,
  type Value,
} from "./values.ts";
import { valuesOf } from "./names.ts";
import type { PropertySetup } from "./setup.ts";

/**
 * A Property's value as Loom stores it: a number, a text, true or false, a day
 * as "2026-12-28", the id of a Choice's value, or a list of ids for Tags and
 * Pages. One that doesn't fit its Property's type counts as empty.
 */
export type StoredValue = number | string | boolean | readonly string[] | null;

/**
 * What a formula asks its caller. It is asked often, so the answers should be at
 * hand. Whatever one of these throws comes out of the working out as it is, past
 * IFERROR and all else: a way to say that a Page may not be seen.
 */
export interface Source {
  /** Today where Loom runs, as "2026-12-28". */
  today: string;
  title(page: string): string | null;
  /** A Property's value. Pages that are deleted or outside its limits are left out. */
  value(page: string, property: string): StoredValue | undefined;
  /** The Pages that link to this one by that Property of theirs. */
  linksTo(page: string, property: string): readonly string[];
  /** Every row of a Database. */
  rows(database: string): readonly string[];
}

/** What one part of a formula gives for a Page. */
export type Run = (work: Work, page: string) => Value;

/**
 * What a formula reads and makes for one Page at most, all the formulas it goes
 * through included, so that none runs on and on.
 */
const most = 5_000_000;
/** Never a value on its way: a function such as IFERROR would take it for one it can replace. */
class TooMuch extends Error {}

export class Work {
  readonly source: Source;
  readonly today: number;
  #left = most;
  /** Every formula's value for every Page is worked out once, however many read it. */
  readonly #known = new Map<Run, Map<string, Value | TooMuch>>();

  /** What is the same for every Page. */
  readonly #same = new Map<Run, Value | TooMuch>();

  constructor(source: Source) {
    const today = dayFrom(source.today);
    if (today === null)
      throw new TypeError(`Today is a day such as 2026-12-28, not ${source.today}`);
    this.source = source;
    this.today = today;
  }

  spend(count: number) {
    this.#left -= count;
    if (this.#left < 0) throw new TooMuch();
  }

  /** What someone asks for, with all there is to spend. */
  whole(run: Run, page: string): Value {
    this.#left = most;
    try {
      return this.formula(run, page);
    } catch (error) {
      if (!(error instanceof TooMuch)) throw error;
      // Only for the one asked: those it reads may well work by themselves.
      this.#of(run).set(page, error);
      return failures.tooMuch;
    }
  }

  /** What another formula reads, out of what is left to that one. */
  formula(run: Run, page: string): Value {
    const known = this.#of(run);
    const before = known.get(page);
    if (before instanceof TooMuch) throw before;
    if (before !== undefined) return before;
    const value = run(this, page);
    known.set(page, value);
    return value;
  }

  /** What is the same for every Page, with all there is to spend, as it takes that only once. */
  same(run: Run): Value {
    const known = this.#same.get(run);
    if (known instanceof TooMuch) throw known;
    if (known !== undefined) return known;
    const left = this.#left;
    this.#left = most;
    try {
      const value = run(this, "");
      this.#same.set(run, value);
      return value;
    } catch (error) {
      if (error instanceof TooMuch) this.#same.set(run, error);
      throw error;
    } finally {
      this.#left = left;
    }
  }

  #of(run: Run) {
    let known = this.#known.get(run);
    if (!known) this.#known.set(run, (known = new Map()));
    return known;
  }
}

/** The kind a type of Property gives; a Formula's is known from its line. */
export const kindOfType: Record<Exclude<PropertySetup["type"], "formula" | "button">, KindName> = {
  text: "text",
  web: "text",
  choice: "text",
  status: "text",
  tags: "text",
  number: "number",
  id: "number",
  checkbox: "checkbox",
  date: "date",
  created: "date",
  edited: "date",
  // By their names.
  files: "text",
  pages: "pages",
};

/** Reads a Property that isn't a Formula, as its type has it. */
export function reading(property: PropertySetup): Run {
  const { id, type } = property;
  const read = (convert: (stored: StoredValue) => Value): Run => {
    return (work, page) => {
      work.spend(1);
      return convert(work.source.value(page, id) ?? null);
    };
  };
  switch (type) {
    case "number":
    case "id":
      return read((stored) =>
        typeof stored === "number" && Number.isFinite(stored) ? stored : null,
      );
    case "checkbox":
      return read((stored) => stored === true);
    case "date":
    case "created":
    case "edited":
      // Its first day: a time, an end and a reminder come after that in the same text.
      return read((stored) => (typeof stored === "string" ? dayFrom(stored.slice(0, 10)) : null));
    case "choice":
    case "status": {
      const names = namesOf(property);
      return read((stored) => (typeof stored === "string" ? (names.get(stored) ?? null) : null));
    }
    case "tags": {
      const names = namesOf(property);
      return (work, page) => {
        const stored = work.source.value(page, id);
        if (!Array.isArray(stored)) return [];
        work.spend(stored.length + 1);
        return stored.flatMap((each: string) => names.get(each) ?? []);
      };
    }
    case "files":
      return (work, page) => {
        const stored = work.source.value(page, id);
        if (!Array.isArray(stored)) return [];
        work.spend(stored.length + 1);
        // The id of its content comes before the name (`heldFile` in @loom/contract).
        return stored.map((each: string) => each.slice(each.indexOf("/") + 1));
      };
    case "pages":
      return (work, page) => {
        const stored = work.source.value(page, id);
        const pages: readonly string[] =
          typeof stored === "string" ? [stored] : Array.isArray(stored) ? stored : [];
        if (property.single && pages.length < 2) return pages[0] ?? null;
        work.spend(pages.length + 1);
        if (!property.single) return pages;
        const said = { property: property.name, many: pages.length };
        return new SeveralPages(() => t("formula.failed.severalPages", said), pages);
      };
    default:
      return read((stored) => (typeof stored === "string" && stored !== "" ? stored : null));
  }
}

const namesOf = (property: PropertySetup) =>
  new Map(valuesOf(property).map(({ id, name }) => [id, name]));

/** All the values in one, whether it is a list or not. */
export const listOf = (value: Value): readonly One[] =>
  Array.isArray(value) ? value : value === null ? [] : [value as One];

type Filled = Exclude<One, Failed>;
/** Long texts take longer. */
const weight = (value: One) => (typeof value === "string" ? value.length >> 3 : 0);
/** Works out several values together, one by one where some are lists. */
export function together(
  work: Work,
  values: readonly Value[],
  one: (values: Filled[]) => One,
): Value {
  let length = -1;
  for (const value of values) if (Array.isArray(value)) length = Math.max(length, value.length);
  const at = (index: number): One => {
    const ones: Filled[] = [];
    for (const value of values) {
      const each: One = Array.isArray(value) ? (value[index] ?? null) : (value as One);
      if (each instanceof Failed) return passedOn(each);
      work.spend(weight(each));
      ones.push(each);
    }
    return one(ones);
  };
  if (length < 0) return at(0);
  work.spend(length);
  return Array.from({ length }, (_, index) => at(index));
}

/** The same for the two sides of a sign, which there are many more of. */
export function both(work: Work, a: Value, b: Value, one: (a: Filled, b: Filled) => One): Value {
  const pair = (left: One, right: One): One => {
    if (left instanceof Failed) return passedOn(left);
    if (right instanceof Failed) return passedOn(right);
    work.spend(weight(left) + weight(right));
    return one(left, right);
  };
  if (!Array.isArray(a) && !Array.isArray(b)) return pair(a as One, b as One);
  const length = Math.max(Array.isArray(a) ? a.length : 0, Array.isArray(b) ? b.length : 0);
  work.spend(length);
  const all: One[] = [];
  for (let index = 0; index < length; index += 1) {
    all.push(
      pair(
        Array.isArray(a) ? (a[index] ?? null) : (a as One),
        Array.isArray(b) ? (b[index] ?? null) : (b as One),
      ),
    );
  }
  return all;
}
