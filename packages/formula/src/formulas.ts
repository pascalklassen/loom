// Loom's formula language, from the outside: Databases as they are set up go in,
// and lines can be read, shown and completed against them.

import { t, inFigures } from "@loom/language";
import { partOf, whole, type Other } from "./check.ts";
import { lostName, Names } from "./names.ts";
import type { Part } from "./parts.ts";
import type { DatabaseSetup, FormulaPlace } from "./setup.ts";
import { completions, type Suggestions } from "./suggest.ts";
import { asWanted, endsOf } from "./tied.ts";
import { inBrackets, inQuotes, meaningKept, tokensOf, valueKept, type Token } from "./tokens.ts";
import { maxLength, treeOf } from "./tree.ts";
import {
  dayAsText,
  Failed,
  SeveralPages,
  type ErrorCode,
  type KindName,
  type Value,
} from "./values.ts";
import { Work, type Source } from "./work.ts";
import { Wrong, type Problem } from "./wrong.ts";

/** What a Formula reads, to know when it changes and whose Pages it shows. */
export interface Reads {
  /** Properties, its links included, by id. */
  properties: readonly string[];
  /** The Databases those belong to, those whose Pages link in, and those it reads every row of. */
  databases: readonly string[];
  /** The Pages Properties it follows: out of a Page, or in to it. */
  links: readonly { property: string; way: "out" | "in" }[];
  titles: boolean;
  today: boolean;
}

/** A line that works. */
export interface Formula {
  /** What to keep: the line with ids for names. */
  readonly stored: string;
  readonly line: string;
  readonly kind: KindName;
  /** For Pages: the Database they are all in, when it is always the same one. */
  readonly database?: string | undefined;
  /** The Choice, Status or Tags whose values all its texts are, but for those that stand in the line. */
  readonly values?: string | undefined;
  /** What the line itself names. */
  readonly reads: Reads;
  /** That, and what the Formulas it reads go on to read. */
  readonly readsInAll: Reads;
}

/** A line, and either the Formula it is or what is wrong with it, at a place in `line`. */
export type Read =
  | { line: string; formula: Formula; problem?: undefined }
  | { line: string; problem: Problem; formula?: undefined };

export interface Formulas {
  /** Reads a line as the person or Claude wrote it, with the names of today. */
  read(line: string, place: FormulaPlace): Read;
  /** Reads a stored one, which can have stopped working since; `line` is right either way. */
  open(stored: string, place: FormulaPlace): Read;
  /** The Formula a Property is. Read once, however often it is asked for. */
  of(property: string): Read;
  /**
   * The Databases that the line of a Formula says names of, working or not; `inAll` with
   * those of the Formulas it goes on to read, which what is wrong with it can name.
   */
  namesOf(property: string): { own: ReadonlySet<string>; inAll: ReadonlySet<string> };
  /** What can stand at the caret of an unfinished line. */
  suggest(line: string, caret: number, place: FormulaPlace): Suggestions;
}

/**
 * All that has to do with one setup of the Databases. Make a new one when the
 * setup changes. It costs little: a Formula is read when it is first asked for.
 */
export function formulasOf(databases: Iterable<DatabaseSetup>): Formulas {
  return new Reader(databases);
}

interface Checked {
  read: Read;
  part?: Pick<Part, "kind" | "run" | "height">;
}
const partsOf = new WeakMap<Formula, Checked["part"]>();

class Reader implements Formulas {
  readonly #names: Names;
  readonly #read = new Map<string, Checked>();
  readonly #naming = new Map<string, readonly string[]>();
  /** Formulas that may be part of a circle: only there is it worth looking for one. */
  readonly #circling = new Set<string>();

  constructor(databases: Iterable<DatabaseSetup>) {
    this.#names = new Names(databases);
  }

  read(line: string, place: FormulaPlace): Read {
    if (line.length > maxLength) return { line, problem: tooLong(line) };
    const read = this.#check(tokensOf(line), line, place);
    // Said again from what is kept, so that it is the same as when it is opened.
    return read.formula ? this.open(read.formula.stored, place) : read;
  }

  open(stored: string, place: FormulaPlace): Read {
    this.#prepare(formulasIn(tokensOf(stored, true), this.#names));
    return this.#open(stored, place).read;
  }

  of(property: string): Read {
    this.#prepare([property]);
    return this.#read.get(property)!.read;
  }

  namesOf(property: string) {
    const own = this.#saysNamesOf(property);
    const inAll = new Set(own);
    const all = new Set([property]);
    for (const id of all) {
      for (const each of this.#saysNamesOf(id)) inAll.add(each);
      for (const other of this.#named(id)) all.add(other);
    }
    return { own, inAll };
  }

  #saysNamesOf(property: string): Set<string> {
    const found = new Set<string>();
    for (const token of tokensOf(this.#stored(property), true)) {
      const { meaning } = token.is === "name" ? token : {};
      if (meaning?.is === "database") found.add(meaning.database);
      const { property: of } = token.is === "text" ? (token.value ?? {}) : {};
      const id = of ?? (meaning && "property" in meaning ? meaning.property : undefined);
      const home = id === undefined ? undefined : this.#names.property(id)?.database.id;
      if (home !== undefined) found.add(home);
    }
    return found;
  }

  suggest(line: string, caret: number, place: FormulaPlace): Suggestions {
    return completions(line, caret, place, {
      names: this.#names,
      kindOf: (words) => {
        try {
          const tokens = tokensOf(words);
          return this.#part(tokens, words, place).part.kind;
        } catch (error) {
          if (error instanceof Wrong) return undefined;
          throw error;
        }
      },
      works: (property) => {
        const { formula } = this.of(property);
        if (!formula || property === place.property) return false;
        return !formula.readsInAll.properties.includes(place.property ?? "");
      },
    });
  }

  /** Once every Formula it reads is read, those left out that read this one. */
  #open(stored: string, place: FormulaPlace, asSetUp = false): Checked {
    const kept = tokensOf(stored, true);
    const { line, tokens } = this.#shown(stored, kept, place);
    const read = this.#check(tokens, line, place, asSetUp);
    const part = read.formula && partsOf.get(read.formula);
    return part ? { read, part } : { read };
  }

  /** A stored line with today's names, and its words and signs where they stand in that. */
  #shown(stored: string, kept: readonly Token[], place: FormulaPlace) {
    let line = "";
    let done = 0;
    let database: string | undefined = place.database;
    const tokens = kept.map((token, index): Token => {
      if (index > 0) line += stored.slice(done, token.from);
      done = token.to;
      const from = line.length;
      let shown: Token = token;
      if (token.is === "name" && token.meaning) {
        const before = kept[index - 1];
        if (!(before?.is === "sign" && before.sign === ".")) database = place.database;
        const name = this.#names.nameOf(token.meaning, database);
        database = this.#leadsTo(token.meaning);
        line += inBrackets(name);
        shown = { ...token, name };
      } else if (token.is === "text" && token.value) {
        const { property, value, before } = token.value;
        const found = this.#names.valuesOf(property).find(({ id }) => id === value);
        const text = asWanted(found?.name ?? lostName, before);
        line += inQuotes(text);
        shown = { ...token, text };
      } else line += stored.slice(token.from, token.to);
      return { ...shown, from, to: line.length };
    });
    return { line, tokens };
  }

  #leadsTo(meaning: NonNullable<Extract<Token, { is: "name" }>["meaning"]>): string | undefined {
    if (meaning.is === "title") return undefined;
    if (meaning.is === "database") return meaning.database;
    const found = this.#names.property(meaning.property);
    if (meaning.is === "linked") return found?.database.id;
    // One that isn't read yet is on the way round to this one, and never works anyway.
    return found?.property.linksTo ?? this.#read.get(meaning.property)?.part?.kind.database;
  }

  #check(tokens: readonly Token[], line: string, place: FormulaPlace, asSetUp = false): Read {
    try {
      const { part, reads, readsInAll } = this.#part(tokens, line, place, asSetUp);
      const { values } = endsOf(part);
      const formula: Formula = {
        stored: keep(tokens, line),
        line,
        kind: whole(part),
        ...(part.kind.database === undefined ? {} : { database: part.kind.database }),
        ...(values === undefined ? {} : { values }),
        reads,
        readsInAll,
      };
      partsOf.set(formula, part);
      return { line, formula };
    } catch (error) {
      if (error instanceof Wrong) return { line, problem: error.problem };
      throw error;
    }
  }

  /** `asSetUp` is for a line that is in the setup as what stands at `place`, and not another in its stead. */
  #part(tokens: readonly Token[], line: string, place: FormulaPlace, asSetUp = false) {
    const own = new Reading(this.#names);
    const inAll = new Reading(this.#names);
    const tell = (does: (to: Reading) => void) => [own, inAll].forEach(does);
    const part = partOf(treeOf(tokens), {
      names: this.#names,
      place,
      line,
      loopFrom: (property) =>
        asSetUp && this.#read.has(property) && !this.#circling.has(property)
          ? undefined
          : this.#loop(property, place.property),
      other: (property): Other => {
        this.#prepare([property]);
        const { read, part: found } = this.#read.get(property)!;
        if (!found) return { problem: read.problem! };
        inAll.add(read.formula!.readsInAll);
        return { part: found };
      },
      reads: {
        property: (id) => tell((to) => to.properties.add(id)),
        link: (property, way) =>
          tell((to) => to.links.set(`${way} ${property}`, { property, way })),
        all: (id) => tell((to) => to.databases.add(id)),
        title: () => tell((to) => (to.titles = true)),
        today: () => tell((to) => (to.today = true)),
      },
    });
    return { part, reads: own.done(), readsInAll: inAll.done() };
  }

  /** The Formulas that a Property's own line names. */
  #named(property: string): readonly string[] {
    let named = this.#naming.get(property);
    if (!named) {
      named = formulasIn(tokensOf(this.#stored(property), true), this.#names);
      this.#naming.set(property, named);
    }
    return named;
  }

  /**
   * Reads these Formulas, and before each the ones it names, so that reading one
   * never has to stop for another, however long the row of them is.
   */
  #prepare(properties: readonly string[]) {
    const waiting = properties.toReversed();
    const begun = new Set<string>();
    while (waiting.length > 0) {
      const id = waiting.at(-1)!;
      const known = this.#read.has(id);
      if (!known && !begun.has(id)) {
        begun.add(id);
        const before = waiting.length;
        for (const other of this.#named(id)) {
          if (!this.#read.has(other) && !begun.has(other)) waiting.push(other);
        }
        if (waiting.length > before) continue;
      }
      waiting.pop();
      if (known) continue;
      // One that isn't read by now was begun before this one, and leads here.
      const leadsBack = (other: string) => !this.#read.has(other) || this.#circling.has(other);
      if (this.#named(id).some(leadsBack)) this.#circling.add(id);
      this.#read.set(id, this.#open(this.#stored(id), this.#placeOf(id), true));
    }
  }

  #stored = (id: string) => this.#names.property(id)?.property.formula ?? "";
  #placeOf = (id: string): FormulaPlace => ({
    database: this.#names.property(id)?.database.id ?? "",
    property: id,
  });

  /** The Properties from `to` through `from` back again, if that Formula reads this one. */
  #loop(from: string, to: string | undefined): readonly string[] | undefined {
    if (to === undefined) return undefined;
    if (from === to) return [to];
    const cameFrom = new Map<string, string>([[from, to]]);
    const next = [from];
    for (const id of next) {
      for (const other of this.#named(id)) {
        if (other === to) {
          const way = [id];
          while (way.at(-1) !== to) way.push(cameFrom.get(way.at(-1)!)!);
          return way.toReversed();
        }
        if (cameFrom.has(other)) continue;
        cameFrom.set(other, id);
        next.push(other);
      }
    }
    return undefined;
  }
}

const tooLong = (line: string): Problem => ({
  message: t("formula.wrong.tooLong", {
    most: inFigures(maxLength),
    many: inFigures(line.length),
  }),
  from: maxLength,
  to: line.length,
});

/** The Formulas that a line names, by id. */
function formulasIn(tokens: readonly Token[], names: Names): string[] {
  const found = new Set<string>();
  for (const token of tokens) {
    if (token.is !== "name" || token.meaning?.is !== "property") continue;
    const { property } = names.property(token.meaning.property) ?? {};
    if (property?.type === "formula" && !property.deleted) found.add(property.id);
  }
  return [...found];
}

/** The Properties that a stored line names, by id and each once: what it reads, whether it works or not. */
export function namedIn(stored: string): string[] {
  const found = tokensOf(stored, true).flatMap((token) => {
    if (token.is === "text") return token.value?.property ?? [];
    if (token.is !== "name" || !token.meaning || !("property" in token.meaning)) return [];
    return token.meaning.property;
  });
  return [...new Set(found)];
}

/** The line to keep, with ids for the names and a function's name in capitals. */
function keep(tokens: readonly Token[], line: string): string {
  let kept = "";
  let done = tokens[0]?.from ?? 0;
  for (const token of tokens) {
    kept += line.slice(done, token.from);
    done = token.to;
    if (token.is === "name") kept += meaningKept(token.meaning!);
    else if (token.is === "text" && token.value) kept += valueKept(token.value);
    else if (token.is === "word") kept += token.word.toUpperCase();
    else kept += line.slice(token.from, token.to);
  }
  return kept;
}

class Reading {
  readonly #names: Names;
  readonly properties = new Set<string>();
  /** Those of which it reads every row. */
  readonly databases = new Set<string>();
  readonly links = new Map<string, Reads["links"][number]>();
  titles = false;
  today = false;
  constructor(names: Names) {
    this.#names = names;
  }
  add(reads: Reads) {
    for (const each of reads.properties) this.properties.add(each);
    for (const each of reads.databases) this.databases.add(each);
    for (const each of reads.links) this.links.set(`${each.way} ${each.property}`, each);
    this.titles ||= reads.titles;
    this.today ||= reads.today;
  }
  done(): Reads {
    const all = new Set([
      ...this.properties,
      ...[...this.links.values()].map((link) => link.property),
    ]);
    return {
      properties: [...all],
      databases: [
        ...new Set([
          ...[...all].map((id) => this.#names.property(id)!.database.id),
          ...this.databases,
        ]),
      ],
      links: [...this.links.values()],
      titles: this.titles,
      today: this.today,
    };
  }
}

// ---------------------------------------------------------------- working out

/** The values of a Choice, a Status or Tags that a stored line names, by their ids. */
export const valuesNamedIn = (stored: string): { property: string; value: string }[] =>
  tokensOf(stored, true).flatMap((token) => {
    if (token.is !== "text" || !token.value) return [];
    const { property, value } = token.value;
    return { property, value };
  });

/**
 * What a Formula gives for a Page. A Date is written "2026-12-28", Pages are a
 * list of ids, and empty is null, whatever the kind.
 */
export type Given =
  | {
      value: number | string | boolean | readonly string[] | null;
      error?: undefined;
      why?: undefined;
    }
  /** Excel's code, and why in a sentence. */
  | { value?: undefined; error: ErrorCode; why: string };

/**
 * Works Formulas out with one set of answers. Use the same one for as long as the
 * answers stay the same, for a whole View say, and a new one afterwards: what one
 * Formula gives another is remembered in it.
 */
export function workOut(source: Source): (formula: Formula, page: string) => Given {
  const work = new Work(source);
  return (formula, page) => {
    const part = partsOf.get(formula);
    if (!part) throw new TypeError("This Formula was not read by formulasOf()");
    return shownValue(work.whole(part.run, page), formula.kind);
  };
}

function shownValue(value: Value, kind: KindName): Given {
  if (Array.isArray(value) || (kind === "pages" && value !== null)) {
    const pages = new Set<string>();
    for (const page of Array.isArray(value) ? value : [value]) {
      if (page instanceof SeveralPages && page.pages)
        for (const each of page.pages) pages.add(each);
      else if (page instanceof Failed) return { error: page.code, why: page.why };
      else if (page !== null) pages.add(page as string);
    }
    return { value: pages.size === 0 ? null : [...pages] };
  }
  if (value instanceof Failed) return { error: value.code, why: value.why };
  if (typeof value !== "number") return { value: value as string | boolean | null };
  if (kind === "date") return { value: dayAsText(value) };
  // The 15 digits that Excel shows: 0.1+0.2 is 0.3. Nobody writes a minus before 0.
  return {
    value:
      Number.isInteger(value) && Math.abs(value) < 1e15 ? value + 0 : Number(value.toPrecision(15)),
  };
}
