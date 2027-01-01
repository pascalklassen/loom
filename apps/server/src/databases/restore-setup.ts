// How a Database was set up, brought back, and what a row held: by the same changes the
// person makes by hand, inside a `together`. So what a Property's rows hold that its old
// kind can't is asked for first, and kept in the Trash; a Property that came since goes
// there too. What was deleted for good stays gone, and is named.

import {
  isTemplate,
  titleColumn,
  type DatabaseSetup,
  type Day,
  type LeftAlone,
  type OpenedVersion,
  type Page,
  type Property,
  type RestoreAsks,
  type StoredValue,
  type View,
} from "@loom/contract";
import {
  broughtBack,
  dueDateOf,
  filtersWhere,
  isMirror,
  freeName,
  freeViewName,
  kindAgain,
  kindOf,
  kindTrouble,
  listIn,
  oneCalled,
  propertiesOf,
  repeatOf,
  ruleTrouble,
  setTrouble,
  takesFill,
  takesRules,
  todayWhenTrouble,
  setupChanges,
  titleNameOf,
  viewTrouble,
} from "@loom/databases";
import { isTakenDay } from "../daily-notes/daily-table.ts";
import { PageError } from "../pages/page-error.ts";
import type { BringingPages, TogetherPages } from "../pages/pages.ts";
import { stillRefused } from "../pages/still-refused.ts";
import { giveKind } from "./change-type.ts";
import {
  changeSettings,
  changeViewOf,
  removePropertyOf,
  removeViewOf,
  renameTitleOf,
  setDueDateOf,
  setWaitsOf,
  setQuickEntryOf,
  setRepeatOf,
} from "./databases.ts";
import {
  isTemplateOf,
  givesIn,
  linkTrouble,
  noSuchProperty,
  oneStatus,
  propertyOf,
  setupOf,
  valueOf,
  type Reader,
} from "./database-table.ts";

/** One thing to bring back, and what to name when it can't be. */
interface Step {
  bring: () => void;
  left: LeftAlone;
}

const waitingAfter = (steps: readonly Step[]) => stillRefused(steps, ({ bring }) => bring());
const leftAfter = (steps: readonly Step[]) => waitingAfter(steps).map(({ left }) => left);

const byId = <Each extends { id: string }>(all: readonly Each[], id: string) =>
  all.find((each) => each.id === id);

interface Asked {
  /** How many of a Property's values may be empty then, by its id. */
  emptying: Readonly<Record<string, number>>;
  today: Day;
}

/** While it asks, some of it is done already: whoever calls takes all of it back then. */
export function restoreSetup(
  db: Reader,
  pages: TogetherPages,
  databaseId: string,
  then: DatabaseSetup,
  asked: Asked,
): { asks: RestoreAsks[]; left: LeftAlone[] } {
  const had = propertiesOf(then);
  for (const { id } of propertiesOf(pages.setup(databaseId))) {
    if (!byId(had, id)) removePropertyOf(pages, databaseId, id);
  }
  const isGone = ({ id }: Property) => propertyOf(db, id)?.databaseId !== databaseId;
  const left = had
    .filter(isGone)
    .map(({ name }): LeftAlone => ({ what: "property", property: name }));
  const kept = had.filter((each) => !isGone(each));
  const asks: RestoreAsks[] = [];
  left.push(
    ...leftAfter(
      kept.flatMap((each) => [
        {
          bring: () => bringProperty(db, pages, databaseId, each.id),
          left: { what: "property", property: each.name },
        },
        ...kindSteps(db, pages, databaseId, each, asked, asks),
        {
          bring: () => changeSettings(pages, databaseId, each.id, { hidden: each.hidden ?? false }),
          left: { what: "hidden", property: each.name },
        },
      ]),
    ),
  );
  if (asks.length > 0) return { asks, left };
  const nowOf = (id: string) => byId(propertiesOf(pages.setup(databaseId)), id);
  // The titles' column can have swapped its name with a Property.
  bringNames(
    [{ id: titleColumn, name: titleNameOf(then) }, ...kept.filter(({ id }) => nowOf(id))],
    {
      nowOf: (id) => (id === titleColumn ? titleNameOf(pages.setup(databaseId)) : nowOf(id)!.name),
      free: (name) => freeName(name, pages.setup(databaseId)),
      give: (id, to) => {
        if (id === titleColumn) renameTitleOf(pages, databaseId, to);
        else pages.setUp(databaseId, { type: "setup", of: "property", id, field: "name", to });
      },
    },
  );
  left.push(...restoreViews(db, pages, databaseId, then.views));
  left.push(...restoreEveryTemplate(db, pages, databaseId, then));
  left.push(...bringDueDate(db, pages, databaseId, then));
  left.push(...restoreRepeats(db, pages, databaseId, then));
  setQuickEntryOf(pages, databaseId, then.quickEntry ?? null);
  left.push(...restoreWaits(pages, databaseId, then));
  return { asks, left };
}

/** Which Template every new row starts from, or none, as long as that is one of the Database's. */
function restoreEveryTemplate(
  db: Reader,
  pages: TogetherPages,
  databaseId: string,
  then: DatabaseSetup,
): LeftAlone[] {
  const everyTemplate = then.everyTemplate ?? null;
  if (everyTemplate === (pages.setup(databaseId).everyTemplate ?? null)) return [];
  if (everyTemplate !== null && !isTemplateOf(db, everyTemplate, databaseId)) {
    return [{ what: "every-template" }];
  }
  const setting = { type: "setup", of: "database", id: databaseId } as const;
  pages.setUp(databaseId, { ...setting, field: "everyTemplate", to: everyTemplate });
  return [];
}

/** The Date that said when its Tasks are due, or none; a mark that didn't count then isn't brought back. */
function bringDueDate(
  db: Reader,
  pages: TogetherPages,
  databaseId: string,
  then: DatabaseSetup,
): LeftAlone[] {
  const markedIn = (setup: DatabaseSetup) => dueDateOf(givesIn(db, databaseId, setup))?.id ?? null;
  const due = markedIn(then);
  if (due === markedIn(pages.setup(databaseId))) return [];
  const bring = () => setDueDateOf(pages, databaseId, due);
  return leftAfter([{ bring, left: { what: "due-date" } }]);
}

/** How its rows waited for each other. */
function restoreWaits(
  pages: TogetherPages,
  databaseId: string,
  { waits }: DatabaseSetup,
): LeftAlone[] {
  return leftAfter([
    { bring: () => setWaitsOf(pages, databaseId, waits ?? null), left: { what: "waits" } },
  ]);
}

/** Which of its Templates made rows by themselves, and when. */
function restoreRepeats(
  db: Reader,
  pages: TogetherPages,
  databaseId: string,
  then: DatabaseSetup,
): LeftAlone[] {
  const all = [then, pages.setup(databaseId)].flatMap(({ repeats = [] }) =>
    repeats.map(({ template }) => template),
  );
  return leftAfter(
    [...new Set(all)].map((template) => ({
      bring: () => setRepeatOf(db, pages, databaseId, template, repeatOf(then, template)),
      left: { what: "repeat" },
    })),
  );
}

/** Has a Property there again that is in the Trash, or was taken back. */
function bringProperty(db: Reader, pages: TogetherPages, databaseId: string, id: string): void {
  const { property, takenBack } = propertyOf(db, id)!;
  const setting = { type: "setup", of: "property", id } as const;
  if (takenBack) pages.setUp(databaseId, { ...setting, field: "there", to: property });
  else if (property.deleted) pages.setUp(databaseId, { ...setting, field: "deleted", to: false });
}

/** What makes a Property the kind it was: a type with its values, or the limits of one for Pages. */
function kindSteps(
  db: Reader,
  pages: TogetherPages,
  databaseId: string,
  then: Property,
  { emptying, today }: Asked,
  asks: RestoreAsks[],
): Step[] {
  const { id, name } = then;
  if (then.type === "pages") {
    const { linksTo = null, single = false, sprints = null } = then;
    const limit: LeftAlone = { what: "limit", property: name };
    return [{ linksTo }, { single }, { sprints }].map((to) => ({
      bring: () => changeSettings(pages, databaseId, id, to),
      left: limit,
    }));
  }
  if (then.type === "formula") {
    const { look = null, decimals = null, bar = null, formula, remind = [] } = then;
    return [
      { to: { formula }, left: { what: "formula", property: name } },
      { to: { look, decimals, bar }, left: { what: "look", property: name } },
      { to: { remind }, left: { what: "remind", property: name } },
    ].map(({ to, left }) => ({
      bring: () => changeSettings(pages, databaseId, id, to),
      left: left as LeftAlone,
    }));
  }
  if (then.type === "id") {
    const { prefix = null } = then;
    const bring = () => changeSettings(pages, databaseId, id, { prefix });
    return [{ bring, left: { what: "look", property: name } }];
  }
  if (then.type === "button") {
    // What is gone for good is named by nothing any more.
    const bring = () => {
      const setup = pages.setup(databaseId);
      const sets = (then.sets ?? []).filter((each) => setTrouble(setup, each) === null);
      changeSettings(pages, databaseId, id, { sets });
    };
    return [{ bring, left: { what: "sets", property: name } }];
  }
  const giveBack = () => {
    const { properties } = pages.setup(databaseId);
    const now = byId(properties, id);
    if (!now || now.deleted) throw noSuchProperty();
    // What it sets by itself comes after its values.
    if (isSameKind({ ...then, rules: now.rules, fill: now.fill }, now)) return;
    if (then.type === "date" && now.type === "date") {
      const setup = pages.setup(databaseId);
      const { made = false, changed = [] } = then.todayWhen ?? {};
      // What is gone for good is followed no more.
      const left = changed.filter(
        (each) => todayWhenTrouble(setup, now, { made, changed: [each] }) === null,
      );
      changeSettings(pages, databaseId, id, {
        remind: then.remind ?? [],
        todayWhen: { made, changed: left },
      });
      return;
    }
    // Known before a copy of it is made.
    if (kindTrouble(now, then.type, properties) !== null) {
      throw new PageError("conflict", oneStatus);
    }
    const { asks: fit } = giveKind(db, pages, {
      databaseId,
      propertyId: id,
      to: () => kindAgain(kindOf({ ...then, rules: undefined, fill: undefined }), kindOf(now)),
      emptying: emptying[id] ?? 0,
      today,
    });
    if (fit) asks.push({ propertyId: id, property: now.name, type: then.type, ...fit });
  };
  const giveRules = () => {
    const setup = pages.setup(databaseId);
    const now = byId(setup.properties, id);
    if (!now || now.deleted || now.type !== then.type) throw noSuchProperty();
    // What is gone for good is named by nothing any more.
    const rules = (then.rules ?? []).flatMap((rule) => {
      const sets = rule.sets.filter((each) => setTrouble(setup, each) === null);
      return ruleTrouble(setup, now, { ...rule, sets }) === null ? [{ ...rule, sets }] : [];
    });
    changeSettings(pages, databaseId, id, { rules });
  };
  const giveFill = () => {
    const now = byId(pages.setup(databaseId).properties, id);
    if (!now || now.deleted || now.type !== then.type) throw noSuchProperty();
    changeSettings(pages, databaseId, id, { fill: then.fill ?? null });
  };
  return [
    { bring: giveBack, left: { what: "type", property: name } },
    ...(takesRules(then)
      ? [{ bring: giveRules, left: { what: "rules", property: name } as const }]
      : []),
    ...(takesFill(then)
      ? [{ bring: giveFill, left: { what: "fill", property: name } as const }]
      : []),
  ];
}

/** Whether nothing of a Property's kind is to be changed; its name is another matter. */
const isSameKind = (then: Property, now: Property): boolean =>
  setupChanges(
    { properties: [now], views: [] },
    { properties: [{ ...then, name: now.name }], views: [] },
  ).length === 0;

/** Gives things the names they had, no two of which are the same. */
function bringNames(
  had: readonly { id: string; name: string }[],
  {
    nowOf,
    free,
    give,
  }: {
    nowOf: (id: string) => string;
    free: (name: string) => string;
    give: (id: string, name: string) => unknown;
  },
): void {
  const otherwise = had.filter(({ id, name }) => nowOf(id) !== name);
  const stepOf = ({ id, name }: { id: string; name: string }): Step => ({
    bring: () => void give(id, name),
    left: { what: "name", property: name },
  });
  const waiting = waitingAfter(otherwise.map(stepOf));
  if (waiting.length === 0) return;
  // Those that swapped their names each need another one on the way.
  const swapped = otherwise.filter(({ id, name }) => nowOf(id) !== name);
  for (const { id } of swapped) give(id, free(nowOf(id)));
  waitingAfter(swapped.map(stepOf));
}

/** The Views as they were: one that is gone comes back, one that came since goes. */
function restoreViews(
  db: Reader,
  pages: TogetherPages,
  databaseId: string,
  then: readonly View[],
): LeftAlone[] {
  const now = () => pages.setup(databaseId).views;
  for (const view of then) {
    if (byId(now(), view.id)) continue;
    const { id } = view;
    pages.setUp(databaseId, { type: "setup", of: "view", id, field: "there", to: view });
  }
  for (const { id } of now()) if (!byId(then, id)) removeViewOf(pages, databaseId, id);
  bringNames(then, {
    nowOf: (id) => byId(now(), id)!.name,
    free: (name) => freeViewName(name, pages.setup(databaseId)),
    give: (id, to) => pages.setUp(databaseId, { type: "setup", of: "view", id, field: "name", to }),
  });
  return leftAfter(
    then.map((view) => ({
      bring: () => bringSettings(db, pages, databaseId, view),
      left: { what: "view", view: view.name },
    })),
  );
}

/** What a View asks for and shows, but for what names a Property or a value that is gone. */
function bringSettings(
  db: Reader,
  pages: TogetherPages,
  databaseId: string,
  { id, name, position, ...then }: View,
): void {
  const setup = givesIn(db, databaseId, pages.setup(databaseId));
  const now = byId(setup.views, id)!;
  const isThere = (propertyId: string) => byId(setup.properties, propertyId) !== undefined;
  changeViewOf(pages, databaseId, id, {
    name,
    ...then,
    filters: filtersWhere(
      then.filters,
      (each) => viewTrouble(setup, now, { filters: [each] }) === null,
    ),
    sorts: then.sorts.filter((each) => viewTrouble(setup, now, { sorts: [each] }) === null),
    groups: viewTrouble(setup, now, { groups: then.groups }) === null ? then.groups : null,
    under: viewTrouble(setup, now, { under: then.under }) === null ? then.under : null,
    timeline:
      viewTrouble(setup, now, { timeline: then.timeline }) === null
        ? then.timeline
        : { ...then.timeline, until: null },
    tiles: then.tiles.filter((each) => viewTrouble(setup, now, { tiles: [each] }) === null),
    colours: then.colours.filter((each) => viewTrouble(setup, now, { colours: [each] }) === null),
    totals: then.totals.filter((each) => viewTrouble(setup, now, { totals: [each] }) === null),
    shown: then.shown.filter(isThere),
  });
  if (position === now.position) return;
  pages.setUp(databaseId, { type: "setup", of: "view", id, field: "position", to: position });
}

/**
 * What a row held, brought back where its Property is still there: the same one, or once
 * the row is elsewhere or that is gone for good, one of the same name and type. What came
 * since the Version is left as it is; what has no place is named.
 */
export function restoreValues(
  db: Reader,
  pages: BringingPages,
  page: Page,
  { content: { values: held = {} }, properties: then = [] }: OpenedVersion,
  today: Day,
): LeftAlone[] {
  const { id: pageId, parentId } = page;
  const home = parentId === null ? null : setupOf(db, parentId);
  const left = new Set(Object.keys(held));
  const names: LeftAlone[] = [];
  const leave = (property: string) => names.push({ what: "value", property });
  for (const property of home ? propertiesOf(home) : []) {
    // It holds nothing itself, so the Version doesn't say what it showed.
    if (isMirror(property)) continue;
    const was =
      byId(then, property.id) ??
      oneCalled(
        then.filter(
          (each) => each.type === property.type && propertyOf(db, each.id)?.databaseId !== parentId,
        ),
        property.name,
      );
    if (!was) continue;
    left.delete(was.id);
    // The number of a row stays, whatever it was in another Database.
    if (property.type === "id") continue;
    const value = held[was.id] ?? null;
    // A Task always has a status, but a Template may be without one.
    if (value === null && property.type === "status" && !isTemplate(page)) continue;
    const back =
      value === null ? { value, whole: true } : backIn(db, page, was, property, value, today);
    const taken = isTakenDay(db, page, property.id, back.value);
    if (!back.whole || taken) leave(property.name);
    if (taken) continue;
    if (back.whole || back.value !== null) pages.setValue(pageId, property.id, back.value);
  }
  for (const id of left) leave(byId(then, id)?.name ?? "");
  return names;
}

/** What of a value a Property can hold by now; a link has to lead to a Page that is there. */
function backIn(
  db: Reader,
  page: Page,
  was: Property,
  now: Property,
  value: StoredValue,
  today: Day,
): { value: StoredValue | null; whole: boolean } {
  if (now.type !== "pages") return broughtBack(kindOf(was), kindOf(now), value, today);
  const links = listIn(value);
  const linked = listIn(valueOf(db, page.id, now.id));
  const there = links.filter(
    (id) => linked.includes(id) || linkTrouble(db, now, [id], page) === null,
  );
  const some = now.single ? there.slice(0, 1) : there;
  return { value: some.length > 0 ? some : null, whole: some.length === links.length };
}
