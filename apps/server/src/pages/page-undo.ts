// What has to change in a Page so that the changes of some turns are taken back,
// worked out from the single changes kept of it. The text goes by the words the
// turns wrote (`takenBack` in @loom/pages). Everything else a Page has, its title,
// its icon or where it is, is one value in place of another: it goes back to what it
// was if nobody else gave it another one since.

import type { Node } from "@tiptap/pm/model";
import type { Step } from "@tiptap/pm/transform";
import {
  titleColumn,
  type LeftAlone,
  type MoveTarget,
  type PageEdit,
  type Property,
  type View,
  type ViewCondition,
  type ViewSort,
} from "@loom/contract";
import { isWorkedOut, neededBy } from "@loom/databases";
import { namedIn, valuesNamedIn } from "@loom/formula";
import { everyViewIn, takenBack, type NameOf, type WrittenRun } from "@loom/pages";
import type { SetupChange } from "../databases/database-table.ts";
import type { Edit } from "./pages.ts";

/** A Page from one of its changes on. */
export interface PageSince {
  /** What the text said before it; null when that isn't kept any more. */
  text: Node | null;
  changes: { id: number; edit: PageEdit; steps: readonly Step[]; ours: boolean }[];
}

export interface PageTakenBack {
  edits: Edit[];
  /** Where it goes back to: last, once the other Pages are where they belong. */
  move: Extract<Edit, { type: "moved" }> | null;
  left: LeftAlone[];
  /** The change that each setting goes back to before, by its id: what the rows held then is theirs again. */
  from: Map<string, number>;
}

/** What else has to be known to take back what was done to a Page, and to name what is left. */
export interface AboutPage {
  /** What a link shows. */
  linkName: NameOf;
  /** What a Property is called now, by its id. */
  /** Of `titleColumn` it is what the column of the titles is called. */
  nameOf: (propertyId: string) => string;
  /** What one of a Property's options is called now, by both their ids. */
  optionNameOf: (propertyId: string, optionId: string) => string;
  /** What a View of this Database is called now; "" for one that is gone. */
  viewNameOf: (viewId: string) => string;
  /** The Views it has as a Database. */
  views: () => readonly View[];
  /** The Properties it has as a Database, those in the Trash too. */
  properties: () => readonly Property[];
  /** Whether it has Templates as a Database. */
  hasTemplates: () => boolean;
  /** Whether anyone else gave a row its value for this Property, or this one of its options. */
  othersFilledIn: (propertyId: string, optionId?: string) => boolean;
}

/** What there is beside the Pages an Undo is about, asked for only once a Property or a value would go. */
export interface Elsewhere {
  /** Every Database that isn't in the Trash. */
  databases: () => readonly { id: string; properties: readonly Property[] }[];
  /** The texts that may name one of these Properties or values, of Pages that aren't in the Trash. */
  textsNaming: (ids: readonly string[]) => readonly { id: string; text: Node }[];
  /** Which Pages go into the Trash with the same Undo, once these have moved back. */
  going: (moves: ReadonlyMap<string, MoveTarget>) => ReadonlySet<string>;
}

/**
 * What has to change in all the Pages of one Undo. A Property or a value stays where a
 * Formula of any Database or a View in any text needs it, unless that goes along; one that
 * stays may be a Formula itself, so this goes on until nothing more has to stay.
 */
export function takenBackTogether(
  pages: ReadonlyMap<string, { since: PageSince; about: AboutPage }>,
  elsewhere: Elsewhere,
): Map<string, PageTakenBack> {
  const backs = new Map(
    [...pages].map(([id, { since, about }]) => [id, pageTakenBack(since, about)]),
  );
  const goes = [...backs.values()].flatMap(goneWith);
  if (goes.length === 0) return backs;
  const moves = [...backs].flatMap(([id, { move }]) => (move ? [[id, move.to] as const] : []));
  const going = elsewhere.going(new Map(moves));
  const stay = <Each extends { id: string }>(all: readonly Each[]) =>
    all.filter(({ id }) => !going.has(id));
  const editsOf = (id: string) => backs.get(id)?.edits ?? [];
  const texts = stay(elsewhere.textsNaming(goes)).flatMap(({ id, text }) =>
    everyViewIn(textOnceBack(text, editsOf(id))).flatMap(neededBy),
  );
  const databases = stay(elsewhere.databases());
  const asked = [...texts];
  for (;;) {
    for (const { id, properties } of databases) {
      const edits = editsOf(id);
      asked.push(...readOnceBack(properties, edits, new Set(goneWith({ edits }))));
    }
    const needed = new Set(
      asked.flatMap((each) => [each.property, ...("value" in each ? [each.value] : [])]),
    );
    const again = [...backs].filter(([, back]) => goneWith(back).some((id) => needed.has(id)));
    if (again.length === 0) return backs;
    for (const [id] of again) {
      const { since, about } = pages.get(id)!;
      backs.set(id, pageTakenBack(since, about, asked));
    }
  }
}

/** The Properties and the values that go. */
const goneWith = ({ edits }: Pick<PageTakenBack, "edits">): string[] =>
  edits.flatMap((edit) =>
    edit.type === "setup" && (edit.of === "property" || edit.of === "option") && takesAway(edit)
      ? edit.id
      : [],
  );

const textOnceBack = (text: Node, edits: readonly Edit[]): Node =>
  edits
    .flatMap((edit) => (edit.type === "steps" ? edit.steps : []))
    .reduce((doc, step) => step.apply(doc).doc!, text);

/** The same for one Page; `elsewhere` is what others need of it. */
function pageTakenBack(
  { text, changes }: PageSince,
  about: AboutPage,
  elsewhere: readonly Asked[] = [],
): PageTakenBack {
  const did: PageTakenBack = { edits: [], move: null, left: [], from: new Map() };
  if (changes.some(({ edit, ours }) => ours && edit.type === "steps")) {
    if (text) {
      const { steps, left } = takenBack(text, runsOf(text, changes), about.linkName);
      if (steps.length > 0) did.edits.push({ type: "steps", steps });
      did.left.push(...left.map((words) => ({ what: "text", words }) as const));
    } else did.left.push({ what: "text", words: "" });
  }
  /** The Properties that go again: what they are called goes with them. */
  const goes = new Set<string>();
  /** The Views that go again or stay whole, so nothing in them is taken back by itself. */
  const wholeViews = new Set<string>();
  const values = [...valuesIn(changes)];
  /** Whether anyone else set up one of these things, or one of a Property's options. */
  const othersSetUp = (id: string) =>
    values.some(([, all]) => {
      const { back } = all[0]!;
      if (back.type !== "setup") return false;
      return (back.id === id || (back.of === "option" && back.in === id)) && othersChanged(all);
    });
  const isList = ([key]: (typeof values)[number]) => key.endsWith(":shown");
  for (const [, all] of values.filter((each) => !isList(each))) {
    const undone = valueBack(all);
    if (undone === null) continue;
    if (undone === "left") {
      did.left.push(leftOf(all[0]!.back, about));
      continue;
    }
    const { back, filter } = undone;
    if (filter) did.edits.push(...filterBack(back, filter, all.at(-1)!.is));
    else if (back.type === "moved") did.move = back;
    else {
      did.edits.push(back);
      if (back.type === "setup") did.from.set(keyOf(back), undone.id);
      if (back.type === "setup" && back.of === "property" && takesAway(back)) goes.add(back.id);
    }
  }
  did.edits = withoutThoseOfLaterTypes(changes, did.edits);
  const stays = new Set<string>();
  // What a Property was before another type is in its copy, so that stays while the type does.
  for (const edit of did.edits) {
    if (edit.type !== "setup" || edit.field !== "there" || !("copies" in edit)) continue;
    const typeStays = values.some(
      ([key, all]) => key === `property:${edit.copies}:type` && valueBack(all) === "left",
    );
    if (!takesAway(edit) || !typeStays) continue;
    did.edits = did.edits.filter((each) => each !== edit);
    goes.delete(edit.id);
    stays.add(edit.id);
  }
  // What was set up in one that goes needs no way back.
  did.edits = did.edits.filter(
    (edit) =>
      edit.type !== "setup" ||
      edit.of !== "property" ||
      !goes.has(edit.id) ||
      edit.field === "there" ||
      edit.field === "name",
  );
  // One that came and went in the turns has nothing to go back to.
  for (const { edit, ours } of changes) {
    if (!ours || edit.type !== "setup" || edit.of !== "view" || !takesAway(edit)) continue;
    if (did.edits.some((each) => each.type === "setup" && each.id === edit.id && isThere(each))) {
      continue;
    }
    did.edits = did.edits.filter((each) => !(each.type === "setup" && each.id === edit.id));
    if (about.viewNameOf(edit.id) === "") wholeViews.add(edit.id);
  }
  // A View goes whole, unless anyone else changed it: then all of it stays as it is.
  for (const edit of did.edits) {
    if (edit.type !== "setup" || edit.of !== "view" || !takesAway(edit)) continue;
    const isChanged = othersSetUp(edit.id);
    did.edits = did.edits.filter(
      (each) => !(each.type === "setup" && each.id === edit.id) || (each === edit && !isChanged),
    );
    did.left = did.left.filter(
      (each) => each.what !== "view" || each.view !== about.viewNameOf(edit.id),
    );
    if (isChanged) did.left.push(leftOf(edit, about));
    wholeViews.add(edit.id);
  }
  const asked = [...askedOnceBack(about.views(), did.edits), ...elsewhere];
  /** What the Formulas read that don't go. */
  const read = () => readOnceBack(about.properties(), did.edits, goes);
  // One that stays may be a Formula, and then what it reads stays too.
  const kept: string[] = [];
  for (let more = [...goes]; more.length > 0; kept.push(...more)) {
    const named = [...asked, ...read()];
    more = [...goes].filter(
      (id) =>
        named.some(({ property }) => property === id) ||
        othersSetUp(id) ||
        about.othersFilledIn(id),
    );
    for (const id of more) goes.delete(id);
  }
  asked.push(...read());
  // The same for one of a Property's options, but for those that go with their Property.
  for (const edit of did.edits) {
    if (edit.type !== "setup" || edit.of !== "option" || !takesAway(edit)) continue;
    const isAsked = asked.some((each) => "value" in each && each.value === edit.id);
    if (!isAsked && !othersSetUp(edit.id) && !about.othersFilledIn(edit.in, edit.id)) continue;
    did.edits = did.edits.filter((each) => !(each.type === "setup" && each.id === edit.id));
    did.left.push(leftOf(edit, about));
  }
  for (const id of kept) {
    // It stays with the options it was given: they are a board's columns, for one.
    did.edits = did.edits.filter(
      (edit) =>
        edit.type !== "setup" ||
        (edit.id !== id && !(edit.of === "option" && edit.in === id && takesAway(edit))),
    );
    did.left = did.left.filter(
      (each) => each.what !== "name" || each.property !== about.nameOf(id),
    );
    did.left.push({ what: "property", property: about.nameOf(id) });
    stays.add(id);
  }
  // What goes with its Property needs no edit of its own.
  did.edits = did.edits.filter(
    (edit) => !(edit.type === "setup" && edit.of === "option" && goes.has(edit.in)),
  );
  for (const [, all] of values.filter(isList)) {
    const of = all[0]!.back as Extract<SetupChange, { of: "view" }>;
    if (wholeViews.has(of.id)) continue;
    const { now, orderStays } = shownBack(all, stays);
    if (now) did.edits.push({ ...of, field: "shown", to: now });
    if (orderStays) did.left.push(leftOf(of, about));
  }
  const plainAgain = did.edits.find(
    (edit) => edit.type === "setup" && edit.of === "database" && takesAway(edit),
  );
  const stay = about.properties().filter(({ id }) => !goes.has(id));
  if (plainAgain && stay.length > 0) {
    // It came with these, so it goes with them, unless anyone else has a use for it by now.
    const cameAlong = new Set(changes.flatMap(({ edit, ours }) => (ours ? broughtBy(edit) : [])));
    const isTheirs =
      about.hasTemplates() ||
      values.some(([, all]) => all[0]!.back.type === "setup" && othersChanged(all)) ||
      stay.some(({ id }) => !cameAlong.has(id) || about.othersFilledIn(id)) ||
      elsewhere.some(({ property }) => cameAlong.has(property));
    if (isTheirs) {
      did.edits = did.edits.filter((edit) => edit !== plainAgain);
      did.left.push({ what: "database" });
    } else {
      const property = { type: "setup", of: "property", field: "there", to: null } as const;
      did.edits.push(...stay.map(({ id }) => ({ ...property, id })));
    }
  }
  return did;
}

/** The Properties a Database was made with. */
const broughtBy = (edit: PageEdit): string[] =>
  edit.type === "setup" && edit.of === "database" && edit.field === "there" && edit.to !== null
    ? edit.to.properties.map(({ id }) => id)
    : [];

/** A Property that a View or a Formula needs, or one of its options. */
type Asked =
  | Pick<ViewCondition, "property" | "value">
  | Pick<ViewSort, "property">
  | { property: string; value: string };

/**
 * What the Views ask for once these are made, a board for its columns too: what of it
 * isn't the turns' own, or is of a View that stays whole. A Property or a value that goes
 * would take it along unseen.
 */
function askedOnceBack(views: readonly View[], edits: readonly Edit[]): Asked[] {
  const setTo = edits.filter((edit) => edit.type === "setup").filter(({ of }) => of === "view");
  const back = setTo.flatMap(({ field, to }) => (field === "there" && to ? [to as View] : []));
  return [...views, ...back].flatMap((view) => {
    const own = setTo.filter(({ id }) => id === view.id);
    if (own.some(takesAway)) return [];
    return neededBy(
      Object.assign(
        { ...view },
        ...own.filter(({ field }) => field !== "there").map(({ field, to }) => ({ [field]: to })),
      ) as View,
    );
  });
}

/** The same for the lines of the Formulas, what Buttons and rules set and what Dates follow, but for those of Properties that go and those in the Trash. */
function readOnceBack(
  properties: readonly Property[],
  edits: readonly Edit[],
  goes: ReadonlySet<string>,
): Asked[] {
  const asked = new Map(
    properties.flatMap((each) => (each.deleted ? [] : [[each.id, askedByProperty(each)]])),
  );
  for (const edit of edits) {
    if (edit.type !== "setup" || edit.of !== "property") continue;
    if (edit.field === "formula") asked.set(edit.id, askedByProperty({ formula: edit.to }));
    if (edit.field === "sets") asked.set(edit.id, askedByProperty({ sets: edit.to }));
    if (edit.field === "todayWhen") {
      asked.set(edit.id, askedByProperty({ todayWhen: edit.to ?? undefined }));
    }
    if (edit.field === "rules") {
      asked.set(edit.id, askedByProperty({ id: edit.id, rules: edit.to }));
    }
    if (edit.field === "there" && edit.to) asked.set(edit.id, askedByProperty(edit.to));
    if (edit.field === "deleted" && !edit.to) {
      const back = properties.find(({ id }) => id === edit.id);
      if (back) asked.set(edit.id, askedByProperty(back));
    }
  }
  return [...asked].flatMap(([id, each]) => (goes.has(id) ? [] : each));
}

function askedByProperty({
  id = "",
  formula = "",
  sets = [],
  todayWhen,
  rules = [],
  mirrors,
}: Partial<
  Pick<Property, "id" | "formula" | "sets" | "todayWhen" | "rules" | "mirrors">
>): Asked[] {
  return [
    ...(mirrors === undefined ? [] : [{ property: mirrors }]),
    ...namedIn(formula).map((property) => ({ property })),
    ...valuesNamedIn(formula),
    ...(todayWhen?.changed ?? []).map((property) => ({ property })),
    ...rules.map(({ becomes }) => ({ property: id, value: String(becomes) })),
    ...[...sets, ...rules.flatMap((rule) => rule.sets)].flatMap(({ property, to }) => [
      { property },
      // Whatever is no option's id is none that could go.
      ...(isWorkedOut(to) ? [] : [to].flat().map((value) => ({ property, value: String(value) }))),
    ]),
  ];
}

/**
 * Those without what the turns set up in a Property after they gave it another type: its
 * old type brings back all that belonged to that.
 */
function withoutThoseOfLaterTypes(changes: PageSince["changes"], edits: readonly Edit[]): Edit[] {
  const firstOf = (key: string) =>
    changes.findIndex(({ edit, ours }) => ours && partOf(edit) === key);
  const types = new Map(
    edits.flatMap((edit) =>
      edit.type === "setup" && edit.field === "type" ? [[edit.id, firstOf(keyOf(edit))]] : [],
    ),
  );
  return edits.filter((edit) => {
    if (edit.type !== "setup" || (edit.of !== "property" && edit.of !== "option")) return true;
    if (edit.of === "property" && !ofItsType.has(edit.field)) return true;
    const typed = types.get(edit.of === "option" ? edit.in : edit.id);
    return typed === undefined || firstOf(keyOf(edit)) < typed;
  });
}
const ofItsType: ReadonlySet<string> = new Set([
  "linksTo",
  "single",
  "sprints",
  "look",
  "decimals",
  "bar",
  "prefix",
]);
export const keyOf = ({ of, id, field }: SetupChange) => `${of}:${id}:${field}`;

/** Each thing once, whatever of it stays. */
export const eachOnce = (left: readonly LeftAlone[]): LeftAlone[] => [
  ...new Map(left.map((each) => [JSON.stringify(each), each])).values(),
];

const isSettled = (edit: PageEdit) => edit.type === "value" && edit.settled === true;
const isThere = (edit: Edit | PageEdit) => edit.type === "setup" && edit.field === "there";
const takesAway = (edit: Edit | PageEdit) =>
  edit.type === "setup" && edit.field === "there" && edit.to === null;

/** Whether anyone else changed what the Page says: it isn't the turns' alone any more. */
export function othersWrote({ text, changes }: PageSince): boolean {
  if (!text) return true;
  let before = text;
  for (const { ours, after } of runsOf(text, changes)) {
    if (!ours && !after.eq(before)) return true;
    before = after;
  }
  return [...valuesIn(changes)].some(([key, all]) => {
    return key !== "place" && othersChanged(all);
  });
}

/** Whether anyone else gave it another value, and didn't take that back again. */
const othersChanged = (all: readonly ValueChange[]): boolean =>
  all.some((value, at) => {
    if (value.ours || all[at - 1]?.ours === false) return false;
    const until = all.findIndex(({ ours }, index) => index > at && ours);
    return all.at(until === -1 ? -1 : until - 1)!.is !== value.was;
  });

function runsOf(text: Node, changes: PageSince["changes"]): WrittenRun[] {
  const runs: WrittenRun[] = [];
  let doc = text;
  for (const { steps, ours } of changes) {
    if (steps.length === 0) continue;
    for (const step of steps) doc = step.apply(doc).doc!;
    const last = runs.at(-1);
    if (last?.ours === ours) last.after = doc;
    else runs.push({ ours, after: doc });
  }
  return runs;
}

/** One change of something a Page has beside its text. */
interface ValueChange {
  id: number;
  ours: boolean;
  /** The value before it and after it, to be compared. */
  was: string;
  is: string;
  /** What gives the Page the value from before it again. */
  back: Exclude<Edit, { type: "steps" }>;
  /** Of a View's filter: all of it from before, which `was` holds too. */
  filter?: Filter;
}

type Filter = Partial<Pick<View, "match" | "filters">>;

/**
 * Which part of a Page a change was to: "text", or one of the values it has
 * beside its text, each of which is undone, done again and left alone by itself.
 */
export function partOf(edit: PageEdit): string {
  switch (edit.type) {
    case "made":
    case "steps":
      return "text";
    case "title":
    case "icon":
      return edit.type;
    case "style":
      return `style:${edit.part}`;
    case "moved":
      return "place";
    case "value":
      return `value:${edit.property}`;
    case "setup":
      return isOfFilter(edit) ? `view:${edit.id}:filter` : keyOf(edit);
  }
}

/** A View's conditions, and whether all or any of them have to be true: neither says anything alone. */
const isOfFilter = (
  edit: SetupChange,
): edit is Extract<SetupChange, { field: "match" | "filters" }> =>
  edit.field === "match" || edit.field === "filters";

/** What a change did to one of the values a Page has beside its text; null for the text. */
function valueIn(edit: PageEdit): Omit<ValueChange, "id" | "ours"> | null {
  switch (edit.type) {
    case "title":
      return {
        was: edit.before,
        is: edit.title,
        back: { type: "title", title: edit.before },
      };
    case "icon":
      return {
        was: edit.before ?? "",
        is: edit.icon ?? "",
        back: { type: "icon", icon: edit.before },
      };
    case "style":
      return {
        was: JSON.stringify(edit.before),
        is: JSON.stringify(edit.to),
        back: { type: "style", part: edit.part, to: edit.before } as Extract<
          Edit,
          { type: "style" }
        >,
      };
    case "moved":
      return {
        was: JSON.stringify(edit.before),
        is: JSON.stringify(edit.to),
        back: { type: "moved", to: { at: edit.before } },
      };
    case "value":
      return {
        was: JSON.stringify(edit.before),
        is: JSON.stringify(edit.value),
        back: {
          type: "value",
          property: edit.property,
          value: edit.before,
          ...(edit.settled ? { settled: true } : {}),
        },
      };
    case "setup": {
      // Of a thing that came or went, only whether it is there.
      const word = (value: unknown) =>
        edit.field === "there" ? String(value !== null) : JSON.stringify(value);
      const { before, ...setting } = edit;
      return {
        was: word(before),
        is: word(edit.to),
        back: { ...setting, to: before } as SetupChange,
      };
    }
    case "made":
    case "steps":
      return null;
  }
}

/** How something is named that stays as it is. */
export function leftOf(
  back: Edit,
  { nameOf, optionNameOf, viewNameOf }: Pick<AboutPage, "nameOf" | "optionNameOf" | "viewNameOf">,
): LeftAlone {
  switch (back.type) {
    case "steps":
      return { what: "text", words: "" };
    case "title":
    case "icon":
      return { what: back.type };
    case "style":
      return back.part === "cover" ? { what: "cover" } : { what: "style", part: back.part };
    case "moved":
      return { what: "place" };
    case "value":
      return { what: "value", property: nameOf(back.property) };
    case "setup":
      if (back.of === "option") {
        const option = optionNameOf(back.in, back.id);
        return { what: "option", property: nameOf(back.in), option };
      }
      if (back.of === "view") return { what: "view", view: viewNameOf(back.id) };
      if (back.of === "database") {
        if (back.field === "titleName") return { what: "name", property: nameOf(titleColumn) };
        return { what: leftOfDatabase[back.field] };
      }
      if (back.of === "template") return { what: "repeat" };
      return { what: leftOfProperty[back.field], property: nameOf(back.id) };
  }
}

const leftOfDatabase = {
  there: "database",
  everyTemplate: "every-template",
  dueDate: "due-date",
  quickEntry: "quick-entry",
  waits: "waits",
} as const;

const leftOfProperty = {
  there: "property",
  deleted: "property",
  name: "name",
  type: "type",
  look: "look",
  decimals: "look",
  bar: "look",
  prefix: "look",
  linksTo: "limit",
  single: "limit",
  sprints: "limit",
  formula: "formula",
  sets: "sets",
  remind: "remind",
  todayWhen: "today-when",
  rules: "rules",
  fill: "fill",
  hidden: "hidden",
} as const;

/** The edits that give a View its filter from before, of the parts that are another by now. */
function filterBack(of: ValueChange["back"], filter: Filter, now: string): Edit[] {
  const { match, filters } = JSON.parse(now) as Filter;
  const { id } = of as Extract<SetupChange, { of: "view" }>;
  const view = { type: "setup", of: "view", id } as const;
  const edits: Edit[] = [];
  if (filter.filters && JSON.stringify(filter.filters) !== JSON.stringify(filters)) {
    edits.push({ ...view, field: "filters", to: filter.filters });
  }
  if (filter.match && filter.match !== match) {
    edits.push({ ...view, field: "match", to: filter.match });
  }
  return edits;
}

function valuesIn(changes: PageSince["changes"]): Map<string, ValueChange[]> {
  const values = new Map<string, ValueChange[]>();
  /** The filter of each View as it was at first: what of it never changed is left out. */
  const filters = new Map<string, Filter>();
  for (const { edit } of changes) {
    if (edit.type !== "setup" || !isOfFilter(edit)) continue;
    filters.set(edit.id, { [edit.field]: edit.before, ...filters.get(edit.id) });
  }
  for (const { id, edit, ours } of changes) {
    const value = valueIn(edit);
    // What only followed from someone else's change to the Database is nobody's word.
    if (!value || (!ours && isSettled(edit))) continue;
    const key = partOf(edit);
    let change: ValueChange = { ...value, id, ours };
    if (edit.type === "setup" && isOfFilter(edit)) {
      const filter = filters.get(edit.id)!;
      const to = { ...filter, [edit.field]: edit.to };
      filters.set(edit.id, to);
      change = { ...change, filter, was: JSON.stringify(filter), is: JSON.stringify(to) };
    }
    values.set(key, [...(values.get(key) ?? []), change]);
  }
  return values;
}

/** What puts a value back, "left" when someone gave it another one since, null when there's nothing to do. */
function valueBack(all: readonly ValueChange[]): ValueChange | "left" | null {
  /** What the turns did to it in one go: from the first to the last of theirs. */
  let first: ValueChange | null = null;
  let last: ValueChange | null = null;
  let now: ValueChange | null = null;
  for (const change of all) {
    if (change.ours) {
      // Someone changed it in between: it goes back to what they made of it.
      if (!first || (now !== last && change.was !== last?.is)) first = change;
      last = change;
    }
    now = change;
  }
  if (!first || !last || !now || first.was === last.is || first.was === now.is) return null;
  if (now !== last && now.is !== last.is) return "left";
  // What only followed goes back as no more than that, unless the turns gave a value themselves.
  const theirs = all.slice(all.indexOf(first)).filter(({ ours }) => ours);
  if (first.back.type !== "value" || theirs.every(({ back }) => "settled" in back)) return first;
  const { type, property, value } = first.back;
  return { ...first, back: { type, property, value } };
}

/**
 * What a View shows is a list, and its parts are taken back one by one: what the
 * turns put in goes, what they took out comes back where it was, and what others
 * did to the rest stays. So do those that aren't taken back themselves. The order
 * of the others goes back too, unless someone else put them in another one since.
 */
function shownBack(
  all: readonly ValueChange[],
  stays: ReadonlySet<string>,
): { now: string[] | null; orderStays: boolean } {
  const ours = all.filter((change) => change.ours);
  const last = listIn(all.at(-1)!.is);
  let now = last;
  let isMoved = false;
  for (const change of ours.toReversed()) {
    const [was, is] = [listIn(change.was), listIn(change.is)];
    now = now.filter((id) => was.includes(id) || !is.includes(id) || stays.has(id));
    if (!inSameOrder(was, is)) {
      if (inSameOrder(now, is)) now = inOrderOf(was, now, is);
      else isMoved = true;
    }
    for (const id of was) {
      if (now.includes(id) || is.includes(id)) continue;
      const before = was.slice(0, was.indexOf(id)).findLast((each) => now.includes(each));
      now = now.toSpliced(before === undefined ? 0 : now.indexOf(before) + 1, 0, id);
    }
  }
  const first = listIn(ours[0]?.was ?? "[]");
  const isAnother = !inSameOrder(first, listIn(ours.at(-1)?.is ?? "[]"));
  return {
    now: now.join() === last.join() ? null : now,
    orderStays: isMoved && isAnother && !inSameOrder(now, first),
  };
}

/** Whether what is in both comes in the same order in each. */
const inSameOrder = (a: readonly string[], b: readonly string[]): boolean =>
  a.filter((id) => b.includes(id)).join() === b.filter((id) => a.includes(id)).join();

/** The list with those that are in all three as they come in `was`; the rest keep their places. */
function inOrderOf(was: readonly string[], list: readonly string[], is: readonly string[]) {
  const isInAll = (id: string) => was.includes(id) && list.includes(id) && is.includes(id);
  const next = was.filter(isInAll).values();
  return list.map((id) => (isInAll(id) ? next.next().value! : id));
}

const listIn = (json: string) => JSON.parse(json) as string[];
