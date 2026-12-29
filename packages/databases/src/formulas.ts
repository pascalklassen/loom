// A Database's Formulas, worked out over its rows. The language is `@loom/formula`;
// here it is given what a Database has: its Properties, what its rows hold and which
// Pages there are. Nothing of it is ever kept, so whoever looks works it out: a window,
// and the server for an agent. Formulas can follow links between the rows of their own
// Database so far. Of a Page elsewhere they read the title.

import type {
  DatabaseSetup,
  Day,
  Page,
  Property,
  PropertyKind,
  PropertyType,
  RowValues,
  StoredValue,
} from "@loom/contract";
import {
  formulasOf,
  namedIn,
  workOut,
  type DatabaseSetup as FormulaDatabase,
  type Formula,
  type Formulas,
  type Given,
  type Source,
} from "@loom/formula";
import { hasOptions, optionsOf } from "./options.ts";
import { listIn } from "./values.ts";

/** What a Formula gives is shown, asked for and sorted as a value of this type is. */
export interface Gives {
  /** Undefined for one that doesn't work now, and for any Property that is none. */
  gives?: PropertyType | undefined;
}

const typeOfKind = {
  number: "number",
  text: "text",
  date: "date",
  checkbox: "checkbox",
  pages: "pages",
} as const satisfies Record<Formula["kind"], PropertyType>;

/** The type that what a line gives is a value of. */
export const typeGiven = ({ kind }: Formula): PropertyType => typeOfKind[kind];

/** A Database's Properties, for the Formulas that name them. */
export interface NamedDatabase extends Pick<DatabaseSetup, "properties"> {
  id: string;
  /** Its title. */
  name: string;
}

const unread = "Formulas can't read the Properties of another Database yet.";

/** Reads the lines of these Databases' Formulas. Make it anew when a setup changes. */
export function formulasAmong(databases: readonly NamedDatabase[]): Formulas {
  const all = new Map<string, FormulaDatabase>();
  for (const { properties } of databases) {
    for (const { linksTo } of properties) {
      if (linksTo) all.set(linksTo, { id: linksTo, name: "", properties: [], unread });
    }
  }
  for (const { id, name, properties } of databases) {
    all.set(id, {
      id,
      name,
      properties: properties.map(({ options, ...property }) => ({
        ...property,
        ...(hasOptions(property.type) ? { values: optionsOf({ options }) } : {}),
      })),
    });
  }
  return formulasOf(all.values());
}

/** The same setup, with what each Formula gives. */
export function withGives<Setup extends Pick<DatabaseSetup, "properties">>(
  setup: Setup,
  formulas: Formulas,
): Setup {
  if (!setup.properties.some(isFormula)) return setup;
  return {
    ...setup,
    properties: setup.properties.map((property): Property & Gives => {
      if (!isFormula(property)) return property;
      const { formula } = formulas.of(property.id);
      return { ...property, gives: formula && typeGiven(formula) };
    }),
  };
}

const isFormula = ({ type }: Pick<Property, "type">): boolean => type === "formula";

/** What there is to work Formulas out with. */
export interface ToWorkOut<Setup> {
  /** The Database's. */
  id: string;
  /** Its title. */
  name: string;
  setup: Setup;
  /** What its rows hold, as it is kept. */
  valuesOf: (rowId: string) => RowValues;
  /** Every Page but those in the Trash. It is asked only once a Formula needs one. */
  pages: () => Iterable<Pick<Page, "id" | "title" | "parentId">>;
  today: Day;
  /** Whether whoever looks may see a Page. What is worked out from any other isn't told. */
  sees?: ((pageId: string) => boolean) | undefined;
}

/** Why a Formula has no value for a row. */
export interface Failure {
  /** Whoever looks doesn't see a Page it is worked out from. */
  hidden?: true;
  /** Excel's code, or that it reads what may not be seen here. */
  error: string;
  /** In a sentence. */
  why: string;
}

export interface WorkedOut<Setup = Pick<DatabaseSetup, "properties">> {
  /** With what each Formula gives (`shownType`). */
  setup: Setup;
  formulas: Formulas;
  /**
   * What a row holds, and beside it what its Formulas give, each worked out once it is
   * asked for. One that is empty or has an error is undefined.
   */
  valuesOf: (rowId: string) => RowValues;
  failureOf: (rowId: string, propertyId: string) => Failure | undefined;
  /** What any line gives for a row, one that isn't kept as well. */
  give: (formula: Formula, rowId: string) => { value: StoredValue | null } | Failure;
}

/** Thrown through a Formula that comes to a Page which may not be seen. */
class NotSeen extends Error {}
const notSeen: Failure = {
  hidden: true,
  error: "reads another Project",
  why: "It is worked out from Pages this chat doesn't see.",
};

/** Works a Database's Formulas out, for as long as what they read stays as it is. */
export function workedOut<Setup extends Pick<DatabaseSetup, "properties">>(
  looked: ToWorkOut<Setup>,
): WorkedOut<Setup> {
  const { id, name, valuesOf: held } = looked;
  const formulas = formulasAmong([{ id, name, properties: looked.setup.properties }]);
  const setup = withGives(looked.setup, formulas);
  const own = setup.properties.filter((each) => isFormula(each) && !each.deleted);
  const work = workOut(sourceOf(looked));

  const give = (formula: Formula, rowId: string) => {
    let given: Given;
    try {
      given = work(formula, rowId);
    } catch (error) {
      if (error instanceof NotSeen) return notSeen;
      throw error;
    }
    if (given.error !== undefined) return { error: given.error, why: given.why };
    const { value } = given;
    return { value: typeof value === "object" && value !== null ? [...value] : value };
  };
  const giveOf = (propertyId: string, rowId: string) => {
    const { formula, problem } = formulas.of(propertyId);
    if (formula) return give(formula, rowId);
    return { error: problem.deleted ? "#REF!" : "#VALUE!", why: problem.message };
  };

  const known = new Map<string, RowValues>();
  return {
    setup,
    formulas,
    give,
    valuesOf: (rowId) => {
      if (own.length === 0) return held(rowId);
      let values = known.get(rowId);
      if (!values) {
        values = { ...held(rowId) };
        for (const property of own) {
          Object.defineProperty(values, property.id, {
            enumerable: true,
            get: () => {
              const given = giveOf(property.id, rowId);
              return "value" in given ? (given.value ?? undefined) : undefined;
            },
          });
        }
        known.set(rowId, values);
      }
      return values;
    },
    failureOf: (rowId, propertyId) => {
      if (!own.some((each) => each.id === propertyId)) return undefined;
      const given = giveOf(propertyId, rowId);
      return "error" in given ? given : undefined;
    },
  };
}

function sourceOf({
  id: home,
  setup,
  valuesOf,
  pages,
  today,
  sees = () => true,
}: ToWorkOut<Pick<DatabaseSetup, "properties">>): Source {
  let all: Map<string, Pick<Page, "id" | "title" | "parentId">> | undefined;
  const there = () => (all ??= new Map([...pages()].map((page) => [page.id, page])));
  const linked = new Map(
    setup.properties.flatMap((each) => (each.type === "pages" ? [[each.id, each]] : [])),
  );
  const see = (pageId: string) => {
    if (!sees(pageId)) throw new NotSeen();
  };
  /** The links a row holds that lead somewhere. */
  const linksOf = (row: string, { id, linksTo }: Property): string[] =>
    listIn(valuesOf(row)[id]).filter((pageId) => {
      const page = there().get(pageId);
      return page !== undefined && (linksTo === undefined || page.parentId === linksTo);
    });
  /** By Property, the rows that link to each Page. */
  const incoming = new Map<string, Map<string, string[]>>();
  const linkingBy = (property: Property) => {
    const known = incoming.get(property.id);
    if (known) return known;
    const found = new Map<string, string[]>();
    for (const { id: row, parentId } of there().values()) {
      if (parentId !== home) continue;
      for (const to of linksOf(row, property)) {
        const from = found.get(to);
        if (from) from.push(row);
        else found.set(to, [row]);
      }
    }
    incoming.set(property.id, found);
    return found;
  };
  return {
    today,
    title: (pageId) => there().get(pageId)?.title ?? null,
    value: (pageId, propertyId) => {
      see(pageId);
      const link = linked.get(propertyId);
      return link ? linksOf(pageId, link) : valuesOf(pageId)[propertyId];
    },
    linksTo: (pageId, propertyId) => {
      const link = linked.get(propertyId);
      const from = (link && linkingBy(link).get(pageId)) ?? [];
      for (const row of from) see(row);
      return from;
    },
  };
}

/** The line of a Formula as it reads today, whether it works or not. */
export const lineOf = (formulas: Formulas, propertyId: string): string =>
  formulas.of(propertyId).line;

/**
 * What a Database's Formulas are to be kept as once one of its Properties has another
 * type, by their ids: those that would stop working, but say the same when their line is
 * read again. So the name of a value is a text from then on when a Choice becomes one.
 */
export function formulasPutRight(was: NamedDatabase, now: NamedDatabase): Map<string, string> {
  const before = formulasAmong([was]);
  const lines = new Map(
    was.properties.flatMap(({ id, type, deleted }) => {
      const { formula } = type === "formula" && !deleted ? before.of(id) : {};
      return formula ? [[id, formula] as const] : [];
    }),
  );
  const right = new Map<string, string>();
  // One may read another that has to be put right first.
  for (let count = -1; right.size > count;) {
    count = right.size;
    const properties = now.properties.map((each) => ({
      ...each,
      ...(right.has(each.id) ? { formula: right.get(each.id) } : {}),
    }));
    const after = formulasAmong([{ ...now, properties }]);
    for (const [id, { line, stored }] of lines) {
      if (right.has(id)) continue;
      const { formula } = after.read(line, { database: now.id, property: id });
      if (formula && formula.stored !== stored) right.set(id, formula.stored);
    }
  }
  return right;
}

/** What a Property was before it got another type. */
export interface KindBefore {
  property: string;
  kind: PropertyKind;
}

/**
 * What a Formula that stopped working needs back when nothing it reads was deleted: the
 * Property that has another type now, as what it was when the line worked. Of `before`,
 * which has the newest first, it takes the one that puts the line right; where several
 * have to come back, the first in the line.
 */
export function typeToGiveBack(
  database: NamedDatabase,
  formulaId: string,
  before: readonly KindBefore[],
): KindBefore | undefined {
  const { problem } = formulasAmong([database]).of(formulaId);
  if (!problem || problem.deleted) return undefined;
  const atFault = problem.broken ?? formulaId;
  const named = namedIn(database.properties.find(({ id }) => id === atFault)?.formula ?? "");
  const worksWith = (kinds: readonly KindBefore[]) => {
    const properties = database.properties.map((each): Property => {
      const { id, position, name } = each;
      const kind = kinds.find(({ property }) => property === id)?.kind;
      // One in the Trash is another reason, with a way back of its own.
      const deleted = each.deleted && !named.includes(id);
      return kind ? { id, position, name, deleted, ...kind } : { ...each, deleted };
    });
    return formulasAmong([{ ...database, properties }]).of(atFault).formula !== undefined;
  };
  const typeNow = new Map(database.properties.map(({ id, type }) => [id, type]));
  const changed = named.flatMap((id) =>
    before.filter(({ property, kind }) => property === id && kind.type !== typeNow.get(id)),
  );
  const alone = changed.find((each) => worksWith([each]));
  if (alone) return alone;
  const newest = [...Map.groupBy(changed, ({ property }) => property).values()].map(
    ([first]) => first!,
  );
  return worksWith(newest) ? newest[0] : undefined;
}
