// A Database's Formulas, worked out over its rows. The language is `@loom/formula`;
// here it is given what a Database has: its Properties, what its rows hold and which
// Pages there are. Nothing of it is ever kept, so whoever looks works it out: a window,
// and the server for an agent. Formulas follow links into other Databases and back, so
// all of those are given too; what isn't known of one yet is waited for, never guessed.

import {
  isTemplate,
  type DatabaseSetup,
  type Day,
  type Option,
  type Page,
  type Property,
  type PropertyKind,
  type PropertyType,
  type RowValues,
  type StoredValue,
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
import { t } from "@loom/language";
import { hasOptions, optionsOf } from "./options.ts";
import { isMirror, isReckoned } from "./properties.ts";
import { linksToSprints, sprintsNow, type KnowsSprints, type SprintsNow } from "./sprints.ts";
import { isStamp, listIn } from "./values.ts";

/** What a Formula gives is shown, asked for and sorted as a value of this type is. */
export interface Gives {
  /** Undefined for one that doesn't work now, and for any Property that is none. */
  gives?: PropertyType | undefined;
  /** What a text that it gives can be the name of: the values of each Choice, Status and Tags it reads. */
  names?: readonly Option[] | undefined;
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
export interface NamedDatabase extends Pick<DatabaseSetup, "properties" | "titleName"> {
  id: string;
  /** Its title. */
  name: string;
  /** The Template it is or is in: only what is in the same one knows that it links there. */
  template?: string | undefined;
  /** In the Trash, where a line can still say its name. */
  deleted?: boolean | undefined;
  /** For one that whoever writes a line may not know of: the sentence that says so. */
  unseen?: string | undefined;
}

/**
 * Reads the lines of Formulas, given every Database there is: any can link here, and a
 * Formula that reads another goes on to where that one leads. Make it anew when a setup
 * changes.
 */
export function formulasAmong(databases: readonly NamedDatabase[]): Formulas {
  return formulasOf(
    databases.map(({ properties, template, ...database }): FormulaDatabase => ({
      ...database,
      within: template,
      properties: properties.map(({ options, ...property }) => ({
        ...property,
        ...(hasOptions(property.type) ? { values: optionsOf({ options }) } : {}),
      })),
    })),
  );
}

/** The same setup, with what each Formula gives. Of `others` are the values that it can name. */
export function withGives<Setup extends Pick<DatabaseSetup, "properties">>(
  setup: Setup,
  formulas: Formulas,
  others: readonly Pick<DatabaseSetup, "properties">[] = [],
): Setup {
  if (!setup.properties.some(isFormula)) return setup;
  const all = once(
    () =>
      new Map(
        [...others, setup].flatMap(({ properties }) => properties.map((each) => [each.id, each])),
      ),
  );
  return {
    ...setup,
    properties: setup.properties.map((property): Property & Gives => {
      if (!isFormula(property)) return property;
      const { formula } = formulas.of(property.id);
      const names = formula ? namesOf(formula, all) : [];
      return {
        ...property,
        gives: formula && typeGiven(formula),
        ...(names.length > 0 ? { names } : {}),
      };
    }),
  };
}

/**
 * The values that a text a Formula gives can be meant by. Where two Properties have one of the
 * same name, it is that of the one whose values it gives, or else of the one it reads first.
 */
function namesOf(
  { kind, values, reads, readsInAll }: Formula,
  all: () => ReadonlyMap<string, Property>,
): Option[] {
  if (kind !== "text") return [];
  const from = new Set([
    ...(values === undefined ? [] : [values]),
    ...reads.properties,
    ...readsInAll.properties,
  ]);
  const names = new Map<string, Option>();
  for (const id of from) {
    const property = all().get(id);
    if (!property || !hasOptions(property.type)) continue;
    for (const option of optionsOf(property)) {
      if (!names.has(option.name)) names.set(option.name, option);
    }
  }
  return [...names.values()];
}

/** The value of a Choice, a Status or Tags that what a Formula gives is the name of, if it is one. */
export const optionGiven = (
  { names = [] }: Pick<Property, "type"> & Gives,
  value: StoredValue | null,
): Option | undefined =>
  typeof value === "string" ? names.find(({ name }) => name === value) : undefined;

const isFormula = ({ type }: Pick<Property, "type">): boolean => type === "formula";

/** What of a Page is read here. */
export type PageLooked = Pick<
  Page,
  "id" | "title" | "parentId" | "template" | "createdAt" | "updatedAt"
>;

/** What there is to work Formulas out with. */
export interface ToWorkOut<Setup> {
  /** The Database's. */
  id: string;
  /** Its title. */
  name: string;
  template?: string | undefined;
  setup: Setup;
  /** Every other Database there is, those in the Trash too: any can link here. */
  others: readonly NamedDatabase[];
  /** What a row of one of them holds, as it is kept. */
  valuesOf: (rowId: string, databaseId: string) => RowValues;
  /**
   * Whether the rows of a Database are known. A Formula that reads one that isn't has no
   * value yet, instead of a wrong one.
   */
  isThere?: ((databaseId: string) => boolean) | undefined;
  /** Every Page but those in the Trash. It is asked only once a Formula needs one, or a row's times are. */
  pages: () => Iterable<PageLooked>;
  today: Day;
  /** The day and the time of a moment, by the clock where Loom runs: "2027-01-05T09:00". */
  momentAt: (at: number) => string;
  /** Whether whoever looks may see a Page. What is worked out from any other isn't told. */
  sees?: ((pageId: string) => boolean) | undefined;
}

/** Why a Formula has no value for a row. */
export interface Failure {
  /** Whoever looks doesn't see a Page it is worked out from. */
  hidden?: true;
  /** What it reads isn't known yet. */
  waits?: true;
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
   * What a row holds, and beside it what its Formulas give and when it was made and last
   * changed, each worked out once it is asked for. One that is empty or has an error is undefined.
   */
  valuesOf: (rowId: string) => RowValues;
  failureOf: (rowId: string, propertyId: string) => Failure | undefined;
  /** Whether a Formula waits for the rows of a Database, and so has no value for any row. */
  waits: (propertyId: string) => boolean;
  /**
   * Whether the line of a Formula says a name out of another Database that isn't seen, and
   * whether what is wrong with it could: that can be about any Formula it goes on to read.
   */
  namesUnseen: (propertyId: string) => { line: boolean; problem: boolean };
  /** The same for whoever sees these Pages alone. */
  seenBy: (sees: (pageId: string) => boolean) => WorkedOut<Setup>;
  /** What any line gives for a row, one that isn't kept as well. */
  give: (formula: Formula, rowId: string) => { value: StoredValue | null } | Failure;
}

/** Thrown through a Formula that comes to a Page which may not be seen. */
class NotSeen extends Error {}
const notSeen = (): Failure => ({
  hidden: true,
  error: t("databases.unseen.otherProject"),
  why: t("databases.unseen.otherProjectWhy"),
});
const brokenUnseen = (): Failure => ({
  hidden: true,
  error: t("databases.unseen.broken"),
  why: t("databases.unseen.brokenWhy"),
});
const waiting = (): Failure => ({
  waits: true,
  error: "…",
  why: t("databases.unseen.waits"),
});

/** The Databases whose rows a Formula reads. Of Pages elsewhere it knows only the titles. */
export const databasesRead = ({ readsInAll }: Formula): readonly string[] => readsInAll.databases;

/** Works a Database's Formulas out, and the other sides of links, for as long as what they read stays as it is. */
export function workedOut<Setup extends Pick<DatabaseSetup, "properties" | "titleName">>(
  looked: ToWorkOut<Setup>,
): WorkedOut<Setup> {
  const { id, name, others, isThere = () => true, sees = () => true } = looked;
  const held = (rowId: string) => looked.valuesOf(rowId, id);
  const formulas = formulasAmong([
    ...others,
    {
      id,
      name,
      template: looked.template,
      properties: looked.setup.properties,
      titleName: looked.setup.titleName,
    },
  ]);
  const typed = withGives(looked.setup, formulas, others);
  const there = once(() => new Map([...looked.pages()].map((page) => [page.id, page])));
  const source = sourceOf(looked, there);
  /** What a Property to sprints knows of them; undefined for any other, and while they aren't there. */
  const sprintsOf = (property: Property): SprintsNow | undefined => {
    const { linksTo: home, sprints } = property;
    if (property.deleted || !linksToSprints(property) || !isThere(home!)) return undefined;
    const all =
      home === id ? typed.properties : others.find((each) => each.id === home)?.properties;
    const days = all?.find((each) => each.id === sprints && !each.deleted);
    if (days?.type !== "date") return {};
    const rows = [...there().values()].filter(
      (page) => page.parentId === home && !isTemplate(page) && sees(page.id),
    );
    return sprintsNow(
      rows.map((row) => ({ id: row.id, days: looked.valuesOf(row.id, home!)[days.id] })),
      looked.today,
    );
  };
  const setup = typed.properties.some(linksToSprints)
    ? {
        ...typed,
        properties: typed.properties.map((each): Property & KnowsSprints => {
          const now = sprintsOf(each);
          return now ? { ...each, sprintsNow: now } : each;
        }),
      }
    : typed;
  const own = setup.properties.filter((each) => isReckoned(each) && !each.deleted);
  const stamps = setup.properties.filter((each) => isStamp(each) && !each.deleted);
  const work = workOut(source);
  const isWaiting = (formula: Formula) => !databasesRead(formula).every(isThere);

  const give = (formula: Formula, rowId: string) => {
    if (isWaiting(formula)) return waiting();
    let given: Given;
    try {
      given = work(formula, rowId);
    } catch (error) {
      if (error instanceof NotSeen) return notSeen();
      throw error;
    }
    if (given.error !== undefined) return { error: given.error, why: given.why };
    const { value } = given;
    return { value: typeof value === "object" && value !== null ? [...value] : value };
  };
  const hasUnseen = (all: ReadonlySet<string>) =>
    [...all].some((each) => each !== id && !sees(each));
  const namesUnseen = (propertyId: string) => {
    const { own: line, inAll: problem } = formulas.namesOf(propertyId);
    return { line: hasUnseen(line), problem: hasUnseen(problem) };
  };
  /** The Property that one is the other side of, while that still links here. */
  const mirrored = ({ mirrors, linksTo }: Property): string | undefined => {
    if (mirrors === undefined) return undefined;
    const home = linksTo === id ? undefined : others.find((each) => each.id === linksTo);
    const { properties } = home ?? (linksTo === id ? setup : { properties: [] });
    const found = properties.find((each) => each.id === mirrors);
    const isThat = found && !found.deleted && !home?.deleted && found.linksTo === id;
    return isThat ? mirrors : undefined;
  };
  const linkingTo = (rowId: string, property: Property) => {
    const by = mirrored(property);
    if (by !== undefined && !isThere(property.linksTo!)) return waiting();
    try {
      const links = by === undefined ? [] : source.linksTo(rowId, by);
      return { value: links.length > 0 ? [...links] : null };
    } catch (error) {
      if (error instanceof NotSeen) return notSeen();
      throw error;
    }
  };
  const giveOf = (property: Property, rowId: string) => {
    if (isMirror(property)) return linkingTo(rowId, property);
    const { id: propertyId } = property;
    const { formula, problem } = formulas.of(propertyId);
    if (formula) return give(formula, rowId);
    if (namesUnseen(propertyId).problem) return brokenUnseen();
    return { error: problem.deleted || problem.gone ? "#REF!" : "#VALUE!", why: problem.message };
  };

  const known = new Map<string, RowValues>();
  return {
    setup,
    formulas,
    give,
    seenBy: (alone) => workedOut({ ...looked, sees: alone }),
    namesUnseen,
    waits: (propertyId) => {
      const link = setup.properties.find((each) => each.id === propertyId);
      if (link && !link.deleted && linksToSprints(link)) return !isThere(link.linksTo!);
      const property = own.find((each) => each.id === propertyId);
      if (!property) return false;
      if (isMirror(property))
        return mirrored(property) !== undefined && !isThere(property.linksTo!);
      const { formula } = formulas.of(propertyId);
      return formula ? isWaiting(formula) : false;
    },
    valuesOf: (rowId) => {
      if (own.length + stamps.length === 0) return held(rowId);
      let values = known.get(rowId);
      if (!values) {
        values = { ...held(rowId) };
        for (const property of own) {
          Object.defineProperty(values, property.id, {
            enumerable: true,
            get: () => {
              const given = giveOf(property, rowId);
              return "value" in given ? (given.value ?? undefined) : undefined;
            },
          });
        }
        for (const property of stamps) {
          Object.defineProperty(values, property.id, {
            enumerable: true,
            get: () => stampOf(property, there().get(rowId), looked.momentAt),
          });
        }
        known.set(rowId, values);
      }
      return values;
    },
    failureOf: (rowId, propertyId) => {
      const property = own.find((each) => each.id === propertyId);
      if (!property) return undefined;
      const given = giveOf(property, rowId);
      return "error" in given ? given : undefined;
    },
  };
}

/** When a row was made, or last changed; undefined for one that isn't there. */
const stampOf = (
  { type }: Pick<Property, "type">,
  row: PageLooked | undefined,
  momentAt: (at: number) => string,
): string | undefined => row && momentAt(type === "created" ? row.createdAt : row.updatedAt);

const once = <Made>(make: () => Made): (() => Made) => {
  let kept: { made: Made } | undefined;
  return () => (kept ??= { made: make() }).made;
};

/** Whether a Page counts for one that is elsewhere: outside of Templates, or in the same one. */
const isInReach = (from: Pick<Page, "template"> | undefined, page: Pick<Page, "template">) =>
  page.template === undefined || page.template === from?.template;

function sourceOf(
  {
    id,
    setup,
    others,
    valuesOf,
    today,
    momentAt,
    sees = () => true,
  }: ToWorkOut<Pick<DatabaseSetup, "properties">>,
  there: () => ReadonlyMap<string, PageLooked>,
): Source {
  let rows: Map<string | null, PageLooked[]> | undefined;
  const rowsOf = (databaseId: string) =>
    (rows ??= Map.groupBy(there().values(), ({ parentId }) => parentId)).get(databaseId) ?? [];
  /** Each Property of them all, with the Database it is one of. */
  const known = new Map<string, { property: Property; home: string }>();
  for (const { id: home, properties } of [...others, { id, ...setup }]) {
    for (const property of properties) known.set(property.id, { property, home });
  }
  const see = (pageId: string) => {
    if (!sees(pageId)) throw new NotSeen();
  };
  /** The links a row holds that lead somewhere. */
  const linksOf = (row: string, { id: of, linksTo }: Property, home: string): string[] =>
    listIn(valuesOf(row, home)[of]).filter((pageId) => {
      const page = there().get(pageId);
      if (!page || !isInReach(there().get(row), page)) return false;
      return linksTo === undefined || page.parentId === linksTo;
    });
  /** By Property, the rows that link to each Page. A Template is no row. */
  const incoming = new Map<string, Map<string, string[]>>();
  const linkingBy = (property: Property, home: string) => {
    const before = incoming.get(property.id);
    if (before) return before;
    const found = new Map<string, string[]>();
    for (const row of rowsOf(home)) {
      if (isTemplate(row)) continue;
      for (const to of linksOf(row.id, property, home)) {
        // What is in a Template links to nothing outside, but for its own reckoning.
        if (!isInReach(there().get(to), row)) continue;
        const from = found.get(to);
        if (from) from.push(row.id);
        else found.set(to, [row.id]);
      }
    }
    incoming.set(property.id, found);
    return found;
  };
  return {
    today,
    title: (pageId) => {
      see(pageId);
      return there().get(pageId)?.title ?? null;
    },
    value: (pageId, propertyId) => {
      see(pageId);
      const { property, home } = known.get(propertyId)!;
      if (isStamp(property)) return stampOf(property, there().get(pageId), momentAt);
      return property.type === "pages"
        ? linksOf(pageId, property, home)
        : valuesOf(pageId, home)[propertyId];
    },
    linksTo: (pageId, propertyId) => {
      const { property, home } = known.get(propertyId)!;
      // That none link here is told by a Database that isn't seen too.
      for (const each of [pageId, home]) see(each);
      const from = linkingBy(property, home).get(pageId) ?? [];
      for (const row of from) see(row);
      return from;
    },
    rows: (databaseId) => {
      see(databaseId);
      const own = rowsOf(databaseId).filter((row) => !isTemplate(row));
      return own.map(({ id: row }) => {
        see(row);
        return row;
      });
    },
  };
}

/** The line of a Formula as it reads today, whether it works or not. */
export const lineOf = (formulas: Formulas, propertyId: string): string =>
  formulas.of(propertyId).line;

/** A Formula's line, as it is to be kept. */
export interface LinePutRight {
  databaseId: string;
  propertyId: string;
  formula: string;
}

/**
 * What Formulas are to be kept as once a Property of the Database `changed` has another
 * type: those that would stop working, but say the same when their line is read again. So
 * the name of a value is a text from then on when a Choice becomes one. Those of other
 * Databases that read it are among them. One comes after those it reads.
 */
export function formulasPutRight(
  changed: string,
  was: readonly NamedDatabase[],
  now: readonly NamedDatabase[],
): LinePutRight[] {
  const before = formulasAmong(was);
  // One in the Trash can't be changed there.
  const there = was.filter((database) => !database.deleted);
  const lines = there.flatMap(({ id: databaseId, properties }) =>
    properties.flatMap(({ id: propertyId, type, deleted }) => {
      if (type !== "formula" || deleted) return [];
      if (!before.namesOf(propertyId).inAll.has(changed)) return [];
      const { formula } = before.of(propertyId);
      return formula ? [{ databaseId, propertyId, formula }] : [];
    }),
  );
  const right = new Map<string, LinePutRight>();
  // One may read another that has to be put right first.
  for (let count = -1; right.size > count;) {
    count = right.size;
    const after = formulasAmong(
      now.map((database) => ({
        ...database,
        properties: database.properties.map((each) => ({
          ...each,
          ...(right.has(each.id) ? { formula: right.get(each.id)!.formula } : {}),
        })),
      })),
    );
    for (const { databaseId, propertyId, formula } of lines) {
      if (right.has(propertyId)) continue;
      const again = after.read(formula.line, { database: databaseId, property: propertyId });
      if (again.formula && again.formula.stored !== formula.stored) {
        right.set(propertyId, { databaseId, propertyId, formula: again.formula.stored });
      }
    }
  }
  return [...right.values()];
}

/** What a Property was before it got another type. */
export interface KindBefore {
  property: string;
  kind: PropertyKind;
}

/**
 * What a Formula that stopped working needs back when nothing it reads was deleted: the
 * Property that has another type now, in whichever Database, as what it was when the line
 * worked. Of `before`, which has the newest first, it takes the one that puts the line
 * right; where several have to come back, the first in the line.
 */
export function typeToGiveBack(
  databases: readonly NamedDatabase[],
  formulaId: string,
  before: readonly KindBefore[],
): KindBefore | undefined {
  const { problem } = formulasAmong(databases).of(formulaId);
  if (!problem || problem.deleted) return undefined;
  const atFault = problem.broken ?? formulaId;
  const all = new Map(
    databases.flatMap(({ properties }) => properties.map((each) => [each.id, each] as const)),
  );
  const named = namedIn(all.get(atFault)?.formula ?? "");
  const worksWith = (kinds: readonly KindBefore[]) => {
    // What is in the Trash is another reason, with a way back of its own.
    const again = databases.map((database) => ({
      ...database,
      deleted: database.deleted && !database.properties.some(({ id }) => named.includes(id)),
      properties: database.properties.map((each): Property => {
        const { id, position, name } = each;
        const kind = kinds.find(({ property }) => property === id)?.kind;
        const deleted = each.deleted && !named.includes(id);
        return kind ? { id, position, name, deleted, ...kind } : { ...each, deleted };
      }),
    }));
    return formulasAmong(again).of(atFault).formula !== undefined;
  };
  const changed = named.flatMap((id) =>
    before.filter(({ property, kind }) => property === id && kind.type !== all.get(id)?.type),
  );
  const alone = changed.find((each) => worksWith([each]));
  if (alone) return alone;
  const newest = [...Map.groupBy(changed, ({ property }) => property).values()].map(
    ([first]) => first!,
  );
  return worksWith(newest) ? newest[0] : undefined;
}
