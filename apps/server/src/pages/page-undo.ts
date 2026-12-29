// What has to change in a Page so that the changes of some turns are taken back,
// worked out from the single changes kept of it. The text goes by the words the
// turns wrote (`takenBack` in @loom/pages). Everything else a Page has, its title,
// its icon or where it is, is one value in place of another: it goes back to what it
// was if nobody else gave it another one since.

import type { Node } from "@tiptap/pm/model";
import type { Step } from "@tiptap/pm/transform";
import type { LeftAlone, PageEdit } from "@loom/contract";
import { takenBack, type NameOf, type WrittenRun } from "@loom/pages";
import type { SetupChange } from "../databases/database-table.ts";
import type { Edit } from "./pages.ts";

/** A Page from one of its changes on. */
export interface PageSince {
  /** What the text said before it; null when that isn't kept any more. */
  text: Node | null;
  changes: { edit: PageEdit; steps: readonly Step[]; ours: boolean }[];
}

export interface PageTakenBack {
  edits: Edit[];
  /** Where it goes back to: last, once the other Pages are where they belong. */
  move: Extract<Edit, { type: "moved" }> | null;
  left: LeftAlone[];
}

/** What else has to be known to take back what was done to a Page, and to name what is left. */
export interface AboutPage {
  /** What a link shows. */
  linkName: NameOf;
  /** What a Property is called now, by its id. */
  nameOf: (propertyId: string) => string;
  /** What one of a Property's options is called now, by both their ids. */
  optionNameOf: (propertyId: string, optionId: string) => string;
  /** What a View of this Database is called now; "" for one that is gone. */
  viewNameOf: (viewId: string) => string;
  /** The ids of the Properties it has as a Database. */
  properties: () => string[];
  /** Whether anyone else gave a row its value for this Property, or this one of its options. */
  othersFilledIn: (propertyId: string, optionId?: string) => boolean;
}

export function pageTakenBack({ text, changes }: PageSince, about: AboutPage): PageTakenBack {
  const did: PageTakenBack = { edits: [], move: null, left: [] };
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
  const isList = ([key]: (typeof values)[number]) => key.endsWith(":shown");
  for (const [, all] of values.filter((each) => !isList(each))) {
    const back = valueBack(all);
    if (back === null) continue;
    if (back === "left") did.left.push(leftOf(all[0]!.back, about));
    else if (back.type === "moved") did.move = back;
    else {
      did.edits.push(back);
      if (back.type === "setup" && back.of === "property" && takesAway(back)) goes.add(back.id);
    }
  }
  // The same for one of a Property's options, but for those that go with their Property.
  for (const edit of did.edits) {
    if (edit.type !== "setup" || edit.of !== "option" || !takesAway(edit)) continue;
    const changedToo = changes.some(
      (each) => !each.ours && each.edit.type === "setup" && each.edit.id === edit.id,
    );
    if (!changedToo && !about.othersFilledIn(edit.in, edit.id)) continue;
    did.edits = did.edits.filter((each) => !(each.type === "setup" && each.id === edit.id));
    did.left.push(leftOf(edit, about));
  }
  const stays = new Set<string>();
  for (const id of goes) {
    const setUpToo = changes.some(
      ({ edit, ours }) =>
        !ours &&
        edit.type === "setup" &&
        (edit.id === id || (edit.of === "option" && edit.in === id)),
    );
    if (!setUpToo && !about.othersFilledIn(id)) continue;
    did.edits = did.edits.filter((edit) => !(edit.type === "setup" && edit.id === id));
    did.left = did.left.filter(
      (each) => each.what !== "name" || each.property !== about.nameOf(id),
    );
    did.left.push({ what: "property", property: about.nameOf(id) });
    goes.delete(id);
    stays.add(id);
  }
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
    const isChanged = changes.some(
      (each) => !each.ours && each.edit.type === "setup" && each.edit.id === edit.id,
    );
    did.edits = did.edits.filter(
      (each) => !(each.type === "setup" && each.id === edit.id) || (each === edit && !isChanged),
    );
    did.left = did.left.filter(
      (each) => each.what !== "view" || each.view !== about.viewNameOf(edit.id),
    );
    if (isChanged) did.left.push(leftOf(edit, about));
    wholeViews.add(edit.id);
  }
  // What goes with its Property needs no edit of its own.
  did.edits = did.edits.filter(
    (edit) => !(edit.type === "setup" && edit.of === "option" && goes.has(edit.in)),
  );
  for (const [, all] of values.filter(isList)) {
    const back = shownBack(all, stays);
    if (back?.type === "setup" && !wholeViews.has(back.id)) did.edits.push(back);
  }
  const plainAgain = did.edits.find(
    (edit) => edit.type === "setup" && edit.of === "database" && takesAway(edit),
  );
  if (plainAgain && about.properties().some((id) => !goes.has(id))) {
    did.edits = did.edits.filter((edit) => edit !== plainAgain);
    did.left.push({ what: "database" });
  }
  return did;
}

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
    if (key === "place") return false;
    return all.some((value, at) => {
      if (value.ours || all[at - 1]?.ours === false) return false;
      const until = all.findIndex(({ ours }, index) => index > at && ours);
      return all.at(until === -1 ? -1 : until - 1)!.is !== value.was;
    });
  });
}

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
  ours: boolean;
  /** The value before it and after it, to be compared. */
  was: string;
  is: string;
  /** What gives the Page the value from before it again. */
  back: Exclude<Edit, { type: "steps" }>;
}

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
    case "moved":
      return "place";
    case "value":
      return `value:${edit.property}`;
    case "setup":
      return `${edit.of}:${edit.id}:${edit.field}`;
  }
}

/** What a change did to one of the values a Page has beside its text; null for the text. */
function valueIn(edit: PageEdit): Omit<ValueChange, "ours"> | null {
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
        return { what: back.field === "dueDate" ? "due-date" : "database" };
      }
      return { what: leftOfProperty[back.field], property: nameOf(back.id) };
  }
}

const leftOfProperty = {
  there: "property",
  name: "name",
  linksTo: "limit",
  single: "limit",
} as const;

function valuesIn(changes: PageSince["changes"]): Map<string, ValueChange[]> {
  const values = new Map<string, ValueChange[]>();
  for (const { edit, ours } of changes) {
    const value = valueIn(edit);
    // What only followed from someone else's change to the Database is nobody's word.
    if (!value || (!ours && isSettled(edit))) continue;
    const key = partOf(edit);
    values.set(key, [...(values.get(key) ?? []), { ...value, ours }]);
  }
  return values;
}

/** What puts a value back, "left" when someone gave it another one since, null when there's nothing to do. */
function valueBack(all: readonly ValueChange[]): ValueChange["back"] | "left" | null {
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
  return first.back.type === "value" && theirs.some(({ back }) => !("settled" in back))
    ? { type: "value", property: first.back.property, value: first.back.value }
    : first.back;
}

/**
 * What a View shows is a list, and its parts are taken back one by one: what the
 * turns put in goes, what they took out comes back where it was, and what others
 * did to the rest stays. So do those that aren't taken back themselves.
 */
function shownBack(
  all: readonly ValueChange[],
  stays: ReadonlySet<string>,
): ValueChange["back"] | null {
  let now = listIn(all.at(-1)!.is);
  for (const change of all.filter(({ ours }) => ours).toReversed()) {
    const [was, is] = [listIn(change.was), listIn(change.is)];
    now =
      now.join() === is.join() && !is.some((id) => stays.has(id))
        ? was
        : now.filter((id) => was.includes(id) || !is.includes(id) || stays.has(id));
    for (const id of was) {
      if (now.includes(id) || is.includes(id)) continue;
      const before = was.slice(0, was.indexOf(id)).findLast((each) => now.includes(each));
      now = now.toSpliced(before === undefined ? 0 : now.indexOf(before) + 1, 0, id);
    }
  }
  if (now.join() === listIn(all.at(-1)!.is).join()) return null;
  return { ...all[0]!.back, to: now } as SetupChange;
}

const listIn = (json: string) => JSON.parse(json) as string[];
