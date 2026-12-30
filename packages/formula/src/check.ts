// Checks a line's tree against the names there are: what each part means, which
// kind it gives, and how it is worked out. What was typed is tied to ids on the way.

import { functionNamed, functions, given } from "./functions.ts";
import { nearest, plainTitle, type Names } from "./names.ts";
import {
  heightOver,
  kindInWords,
  perPageToo,
  sharedRows,
  wants,
  wayTo,
  whatItIs,
  type Part,
  type PartKind,
} from "./parts.ts";
import { sameName } from "./same-name.ts";
import type { FormulaPlace, PropertySetup } from "./setup.ts";
import type { NameToken, Node } from "./tree.ts";
import {
  asText,
  comparing,
  Failed,
  failures,
  madeDay,
  madeText,
  passedOn,
  sameNumber,
  type Comparison,
  type One,
  type Value,
} from "./values.ts";
import { tieTexts, valueName } from "./tied.ts";
import { both, kindOfType, listOf, reading, together, type Run, type Work } from "./work.ts";
import { Wrong, type Problem } from "./wrong.ts";

/** What another Formula turned out to be, for the line that reads it. */
export type Other =
  | { part: Pick<Part, "kind" | "run" | "height">; problem?: undefined }
  | { problem: Problem; part?: undefined };

export interface Surroundings {
  names: Names;
  place: FormulaPlace;
  /** The line as it is shown, which every place in the tree is in. */
  line: string;
  /** What a Formula gives that this line reads, unless that one reads this one. */
  other: (property: string) => Other;
  /** The Properties from one Formula back to this one, where it reads it. */
  loopFrom: (property: string) => readonly string[] | undefined;
  /** Told of everything the line reads. */
  reads: {
    property: (id: string) => void;
    link: (property: string, way: "out" | "in") => void;
    /** Every row of a Database. */
    all: (database: string) => void;
    title: () => void;
    today: () => void;
  };
}

/**
 * Two hundred Formulas that each read the next are fine, and 600 parts inside one
 * another need less than a fifth of the stack that Node and browsers have.
 */
export const highest = 600;

export function partOf(node: Node, around: Surroundings): Part {
  const made = give(node, around);
  if (made.height > highest) {
    throw new Wrong("Too many Formulas read one another here, one through the next.", node);
  }
  if (!made.fixed || node.is === "number" || node.is === "checkbox" || node.is === "text") {
    return made;
  }
  const { run, perPage } = made;
  return {
    ...made,
    run: (work) => work.same(run),
    perPage: perPage && { ...perPage, run: (work) => work.same(perPage.run) },
  };
}

const allFixed = (parts: readonly Part[]) =>
  parts.every(({ fixed }) => fixed) ? { fixed: true as const } : {};

const constant = (node: Node, kind: PartKind, value: One): Part => ({
  fixed: true,
  kind,
  node,
  height: 1,
  run: () => value,
});

function give(node: Node, around: Surroundings): Part {
  switch (node.is) {
    case "number":
      return constant(node, { of: "number" }, node.number);
    case "checkbox":
      return constant(node, { of: "checkbox" }, node.checked);
    case "text": {
      const { token } = node;
      if (token.value) valueName(token, around.names);
      // What it is compared with can still tie it to a value, called a little differently.
      const run = () => token.text || null;
      const kind: PartKind = { of: token.text === "" ? "nothing" : "text" };
      return { kind, node, height: 1, run, fixed: true };
    }
    case "name":
      return along(node, around);
    case "word":
      throw new Wrong(aboutWord(node.word, around), node);
    case "call": {
      const name = node.word.word.toUpperCase();
      if (!functionNamed(name)) {
        const close = nearest(
          name,
          functions.map((each) => each.name),
        );
        const hint = close ? ` Did you mean ${close}?` : "";
        throw new Wrong(`Loom has no function called ${node.word.word}.${hint}`, node.word);
      }
      if (name === "TODAY") around.reads.today();
      const args = node.args.map((arg) => partOf(arg, around));
      const { names, line } = around;
      return {
        ...given({ name, node, args, names, line }),
        ...allFixed(args),
        node,
        height: heightOver(args),
      };
    }
    case "minus":
    case "percent": {
      const of = partOf(node.of, around);
      wants(node.is === "minus" ? "“-”" : "“%”", ["number", "checkbox"], of);
      const parts = node.is === "minus" ? -1 : 100 ** node.times;
      return {
        kind: { of: "number", many: of.kind.many },
        ...allFixed([of]),
        node,
        height: of.height + 1,
        run: (work, page) =>
          together(work, [of.run(work, page)], ([value]) => {
            if (value === null) return null;
            // Divided, since 0.07 is nearer to 7/100 than to 7*0.01.
            return Number(value) / parts + 0;
          }),
      };
    }
    case "chain":
      return signs(node, around);
  }
}

function aboutWord(word: string, { names, place }: Surroundings): string {
  const called = functionNamed(word);
  if (called) return `After ${called.name} comes a (.`;
  const property = names.find(place.database, word);
  if (property) return `A Property's name goes in brackets: [${property.name}].`;
  return `“${word}” isn't a function. A Property's name goes in [ ], and text in " ".`;
}

// ---------------------------------------------------------------- signs

type Step = (work: Work, a: Value, b: Value) => Value;
const comparisons = new Set(["=", "<>", "<", ">", "<=", ">="]);

function signs(node: Node & { is: "chain" }, around: Surroundings): Part {
  const nodes = [node.first, ...node.rest.map((each) => each.node)];
  const parts = nodes.map((each) => partOf(each, around));
  const { sign: firstSign } = node.rest[0]!;
  if (firstSign === "=" || firstSign === "<>") tieTexts(parts[0]!, parts[1]!, around.names);

  const made = aboutTags(node, parts) ?? perPageToo(parts, (some) => inTurn(node, some));
  return { ...made, ...allFixed(parts), node, parts, height: heightOver(parts) };
}

/** What the signs give, one after the other. */
function inTurn(node: Node & { is: "chain" }, parts: readonly Part[]): Pick<Part, "kind" | "run"> {
  let kind = parts[0]!.kind;
  const steps: Step[] = [];
  for (const [index, { sign }] of node.rest.entries()) {
    const left: Part = index === 0 ? parts[0]! : { ...parts[0]!, kind, node };
    const right = parts[index + 1]!;
    const many = sharedRows([left, right]);
    const [of, step] = comparisons.has(sign)
      ? compared(sign as Comparison, left, right)
      : sign === "&"
        ? joined(left, right)
        : reckoned(sign, left, right);
    kind = { of, many };
    steps.push(step);
  }

  const [first, ...rest] = parts.map(({ run }) => run);
  return {
    kind,
    run: (work, page) => {
      let value = first!(work, page);
      for (const [index, step] of steps.entries())
        value = step(work, value, rest[index]!(work, page));
      return value;
    },
  };
}

/** [Tasks].[Tags]="home": of each tag whether it is that one, and of each Page whether it has it. */
function aboutTags(
  node: Node & { is: "chain" },
  parts: readonly Part[],
): Pick<Part, "kind" | "run" | "perPage"> | undefined {
  const [{ sign }, more] = node.rest as [(typeof node.rest)[number], unknown?];
  if (more || (sign !== "=" && sign !== "<>")) return undefined;
  const list = parts.find(({ tags }) => tags);
  const wanted = parts.find((part) => part !== list)!;
  if (!list?.tags || wanted.kind.many !== undefined) return undefined;
  const { many, of } = list.tags;
  const is = comparing("=", "text");
  return {
    ...inTurn(node, parts),
    perPage: {
      kind: { of: "checkbox", many },
      run: (work, page) => {
        const value = wanted.run(work, page) as One;
        if (value instanceof Failed) return value;
        const pages = of(work, page);
        if (!Array.isArray(pages)) return pages as Value;
        return (pages as readonly Value[]).map((tags): One => {
          if (tags instanceof Failed) return tags;
          const each = listOf(tags) as readonly Exclude<One, Failed>[];
          const has = value === null ? each.length === 0 : each.some((tag) => is(tag, value));
          return has === (sign === "=");
        });
      },
    },
  };
}

function compared(sign: Comparison, left: Part, right: Part): [PartKind["of"], Step] {
  const of = left.kind.of === "nothing" ? right.kind.of : left.kind.of;
  if (right.kind.of !== of && right.kind.of !== "nothing") {
    const hint = wayTo([right.kind.of], left) || wayTo([of], right);
    throw new Wrong(
      `This compares ${kindInWords(left.kind)} with ${kindInWords(right.kind)}.${hint}`,
      right.node,
    );
  }
  if (of === "pages" && sign !== "=" && sign !== "<>") {
    throw new Wrong(`Pages have no order for “${sign}”.${wayTo(["text"], left)}`, left.node);
  }
  const compare = comparing(sign, of);
  return ["checkbox", (work, a, b) => both(work, a, b, compare)];
}

function joined(left: Part, right: Part): [PartKind["of"], Step] {
  for (const part of [left, right]) {
    if (part.kind.of === "pages") {
      throw new Wrong(`“&” joins texts, and ${whatItIs(part)}.${wayTo(["text"], part)}`, part.node);
    }
  }
  const [a, b] = [left.kind.of, right.kind.of];
  return [
    "text",
    (work, one, two) => both(work, one, two, (x, y) => madeText(asText(x, a) + asText(y, b))),
  ];
}

const finite = (value: number): One => (Number.isFinite(value) ? value : failures.tooLarge);
const sums: Record<string, (a: number, b: number) => One> = {
  "+": (a, b) => difference(a, -b),
  "-": (a, b) => difference(a, b),
  "*": (a, b) => finite(a * b),
  "/": (a, b) => (b === 0 ? failures.divides : finite(a / b)),
  "^": (a, b) => {
    if (a === 0 && b < 0) return failures.divides;
    if (a === 0 && b === 0) return failures.noNumber;
    const power = a ** b;
    return Number.isNaN(power) ? failures.noNumber : finite(power);
  },
};
/** Two numbers that look the same leave nothing over, as in Excel: 0.1+0.2-0.3 is 0. */
const difference = (a: number, b: number): One => (sameNumber(a, b) ? 0 : finite(a - b));

function reckoned(sign: string, left: Part, right: Part): [PartKind["of"], Step] {
  const [a, b] = [left.kind.of, right.kind.of];
  const who = `“${sign}”`;
  let of: PartKind["of"] = "number";
  let sum = sums[sign]!;
  if ((a === "date" || b === "date") && (sign === "+" || sign === "-")) {
    if (sign === "-" && b === "date") {
      wants(`${who} before a date`, ["date"], left);
    } else {
      if (a === "date") wants(`${who} after a date`, ["number"], right);
      else wants(`${who} before a date`, ["number"], left);
      of = "date";
      sum = (x, y) => madeDay(sign === "+" ? x + y : x - y);
    }
  } else {
    for (const part of [left, right]) {
      if (part.kind.of === "date") {
        throw new Wrong(
          `${who} needs a number, and ${whatItIs(part)}. Days can be added to a date or taken away.`,
          part.node,
        );
      }
      wants(who, ["number", "checkbox"], part);
    }
  }
  return [
    of,
    // An empty value leaves nothing to reckon with, and a tick counts as 1.
    (work, one, two) =>
      both(work, one, two, (x, y) => (x === null || y === null ? null : sum(Number(x), Number(y)))),
  ];
}

// ---------------------------------------------------------------- names

/** One name, read from a Page. */
interface Way {
  kind: PartKind;
  /** Whether it can hold several, so that what comes after belongs to other rows. */
  several: boolean;
  run: Run;
  height: number;
  isTags?: boolean;
}

function along(node: Node & { is: "name" }, around: Surroundings): Part {
  let database: string | undefined = around.place.database;
  let before: { way: Way; token: NameToken } | undefined;
  const ways: Way[] = [];
  let many: string | undefined;
  /** The same of what the last name is read from. */
  let ofLast: string | undefined;
  let path = "";
  if (node.all) {
    const way = allOf(node.all, around);
    ways.push(way);
    before = { way, token: node.all };
    database = way.kind.database;
    many = path = `all:${database}`;
  }
  for (const token of node.steps) {
    if (before && before.way.kind.of !== "pages") {
      throw new Wrong(
        `A dot follows a link, and ${before.token.name} is ${kindInWords(before.way.kind)}.`,
        token,
      );
    }
    const way = wayOf(token, database, before?.token, around);
    const meaning = token.meaning!;
    path += `.${meaning.is}:${"property" in meaning ? meaning.property : ""}`;
    ofLast = many;
    if (way.several) many = path;
    ways.push(way);
    before = { way, token };
    database = way.kind.database;
  }
  const last = ways.at(-1)!;
  return {
    ...(node.all ? { fixed: true } : {}),
    kind: { ...last.kind, many },
    node,
    height: Math.max(...ways.map(({ height }) => height)) + 1,
    run: throughAll(ways),
    ...(last.isTags && ofLast !== undefined
      ? { tags: { many: ofLast, of: tagsOfEach(ways) } }
      : {}),
  };
}

function throughAll([first, ...rest]: readonly Way[]): Run {
  if (rest.length === 0) return first!.run;
  return (work, page) => {
    let value = first!.run(work, page);
    for (const way of rest) value = onwards(work, value, way);
    return value;
  };
}

/** The Tags at the end of several ways, by the Page that has them. */
function tagsOfEach(ways: readonly Way[]): NonNullable<Part["tags"]>["of"] {
  const [pagesOf, tags] = [throughAll(ways.slice(0, -1)), ways.at(-1)!];
  return (work, page) => {
    const pages = pagesOf(work, page);
    if (!Array.isArray(pages)) return pages;
    return (pages as readonly One[]).map((each) =>
      each instanceof Failed
        ? passedOn(each)
        : each === null
          ? each
          : tags.run(work, each as string),
    );
  };
}

const titleOf: Run = (work, page) => {
  work.spend(1);
  return work.source.title(page) || null;
};

/** From the Pages one has come to on to what each of them holds. */
function onwards(work: Work, from: Value, { run, several }: Way): Value {
  if (from instanceof Failed) return passedOn(from);
  if (!Array.isArray(from)) {
    return from === null ? (several ? [] : null) : run(work, from as string);
  }
  const found: One[] = [];
  for (const page of from as readonly One[]) {
    if (page === null || page instanceof Failed) {
      // A list keeps a place for each of its rows, so that two of them fit together.
      if (page !== null) found.push(passedOn(page));
      else if (!several) found.push(null);
      continue;
    }
    const value = run(work, page as string);
    // Counted before it is copied: one that was known already took nothing to get.
    work.spend(Array.isArray(value) ? value.length + 1 : 2);
    if (Array.isArray(value)) for (const one of value as One[]) found.push(one);
    else if (!several || value !== null) found.push(value as One);
  }
  return found;
}

/** Every row of the Database that a name in ALL means. */
function allOf(token: NameToken, { names, place, reads }: Surroundings): Way {
  if (!token.meaning) {
    const found = names.findDatabase(place.database, token.name);
    if (!("id" in found)) throw new Wrong(found.message, token, { deleted: found.deleted });
    token.meaning = { is: "database", database: found.id };
  }
  const id = token.meaning.is === "database" ? token.meaning.database : "";
  refuseGone(id, token, names);
  reads.all(id);
  return {
    kind: { of: "pages", database: id },
    several: true,
    run: (work) => {
      const pages = work.source.rows(id);
      work.spend(pages.length + 1);
      return pages;
    },
    height: 1,
  };
}

/** Says so when a Database that a line reads isn't there any more. */
function refuseGone(id: string, token: NameToken, names: Names) {
  const home = names.databases.get(id);
  if (home && !home.deleted) return;
  throw new Wrong(
    home
      ? `${home.name.trim() || "Untitled"} was deleted.`
      : "The Database it reads was deleted for good.",
    token,
    home ? { deleted: { database: id } } : { gone: true },
  );
}

function wayOf(
  token: NameToken,
  database: string | undefined,
  link: NameToken | undefined,
  around: Surroundings,
): Way {
  const { names, reads } = around;
  const refuseUnseen = (id: string) => {
    const { unseen } = names.databases.get(id) ?? {};
    if (unseen !== undefined) throw new Wrong(unseen, token);
  };
  const deletedOr = (id: string) => refuseGone(id, token, names);
  if (!token.meaning) {
    const isTitle = sameName(token.name, plainTitle);
    if (database === undefined && isTitle) token.meaning = { is: "title" };
    else if (database !== undefined) {
      const found = names.find(database, token.name);
      if (found?.meaning.is !== "title") refuseUnseen(database);
      deletedOr(database);
      if (!found) {
        const { message, deleted } = names.whyNot(database, token.name);
        throw new Wrong(message, token, { deleted });
      }
      token.meaning = found.meaning;
    }
  }
  const { meaning } = token;
  if (meaning?.is === "title") {
    reads.title();
    return { kind: { of: "text" }, several: false, run: titleOf, height: 1 };
  }
  if (!meaning || meaning.is === "database" || database === undefined) {
    throw new Wrong(
      `${link?.name ?? "This link"} can hold any Page. Limit it to one Database to read a Property through it.`,
      token,
    );
  }

  const found = names.property(meaning.property);
  if (!found) throw new Wrong("A Property it reads was deleted for good.", token, { gone: true });
  const { property } = found;
  const home = found.database.id;
  deletedOr(home);
  if (property.deleted) {
    // One elsewhere can have the name of one here.
    const of = home === around.place.database ? "" : ` of ${found.database.name}`;
    throw new Wrong(`${property.name}${of} was deleted.`, token, {
      deleted: { database: home, property: property.id },
    });
  }
  if (meaning.is === "linked") {
    if (property.type !== "pages" || property.linksTo !== database) {
      throw new Wrong(
        `${found.database.name} no longer link here: ${property.name} isn't limited to this Database.`,
        token,
      );
    }
    reads.link(property.id, "in");
    const run: Run = (work, page) => {
      const pages = work.source.linksTo(page, property.id);
      work.spend(pages.length + 1);
      return pages;
    };
    return { kind: { of: "pages", database: home }, several: true, run, height: 1 };
  }
  if (home !== database) {
    throw new Wrong(
      `${property.name} is a Property of ${found.database.name}, and ${link?.name ?? "this"} doesn't lead there any more.`,
      token,
    );
  }
  if (property.type === "button") {
    throw new Wrong(`${property.name} is a Button, which holds no value.`, token);
  }
  reads.property(property.id);
  if (property.type === "formula") return throughFormula(property, token, around);
  if (property.type === "pages") reads.link(property.id, "out");
  const several = property.type === "tags" || (property.type === "pages" && !property.single);
  return {
    kind: {
      of: kindOfType[property.type],
      ...(property.type === "pages" ? { database: property.linksTo } : {}),
      ...(isChoice(property) ? { values: property.id } : {}),
    },
    several,
    isTags: property.type === "tags",
    run: reading(property),
    height: 1,
  };
}

const isChoice = ({ type }: PropertySetup) =>
  type === "choice" || type === "status" || type === "tags";

function throughFormula(property: PropertySetup, token: NameToken, around: Surroundings): Way {
  const { names } = around;
  const nameOf = (id: string) => names.nameOf({ is: "property", property: id }, undefined);
  const loop = around.loopFrom(property.id);
  if (loop) {
    const own = nameOf(loop[0]!);
    const others = loop.slice(1);
    // A longer way round is told by its beginning.
    const told = others
      .slice(0, others.length > 9 ? 3 : 9)
      .map(nameOf)
      .join(", which reads ");
    const rest =
      others.length > 9 ? `, and so on through ${others.length - 3} more` : `, which reads ${own}`;
    const way = others.length === 0 ? "" : `: it reads ${told}${rest}`;
    const message = `${own} would read itself${way}.`;
    throw new Wrong(message, token, { loop });
  }
  const { part, problem } = around.other(property.id);
  if (problem) {
    // The one at the bottom is what has to be put right, however far down.
    const { broken = property.id, deleted, gone } = problem;
    const message = problem.broken
      ? problem.message
      : `${nameOf(broken)} doesn't work: ${problem.message}`;
    throw new Wrong(message, token, { broken, deleted, gone });
  }
  const { run } = part;
  return {
    kind: { ...part.kind, many: undefined },
    several: part.kind.many !== undefined,
    run: (work, page) => {
      work.spend(1);
      return work.formula(run, page);
    },
    height: part.height + 1,
  };
}

/** What a whole line gives, which is always one kind and one value. */
export function whole(part: Part) {
  const { of, many } = part.kind;
  if (of === "nothing") throw new Wrong("This never gives anything.", part.node);
  if (many === undefined || of === "pages") return of;
  const way = {
    number: "SUM or MAX makes one of them",
    date: "MIN or MAX makes one of them",
    text: "TEXTJOIN makes one text of them, and COUNTIF counts them",
    checkbox: "AND or OR makes one of them",
  }[of];
  throw new Wrong(
    `This can be several values, and a Formula gives one. A function such as ${way}.`,
    part.node,
  );
}
