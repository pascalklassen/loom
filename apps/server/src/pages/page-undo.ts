// What has to change in a Page so that the changes of some turns are taken back,
// worked out from the single changes kept of it. The text goes by the words the
// turns wrote (`takenBack` in @loom/pages). Everything else a Page has, its title,
// its icon or where it is, is one value in place of another: it goes back to what it
// was if nobody else gave it another one since.

import type { Node } from "@tiptap/pm/model";
import type { Step } from "@tiptap/pm/transform";
import type { LeftAlone, PageEdit } from "@loom/contract";
import { takenBack, type WrittenRun } from "@loom/pages";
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

/** `nameOf` says what a link to a Page shows, to name what is left. */
export function pageTakenBack(
  { text, changes }: PageSince,
  nameOf: (pageId: string) => string,
): PageTakenBack {
  const did: PageTakenBack = { edits: [], move: null, left: [] };
  if (changes.some(({ edit, ours }) => ours && edit.type === "steps")) {
    if (text) {
      const { steps, left } = takenBack(text, runsOf(text, changes), nameOf);
      if (steps.length > 0) did.edits.push({ type: "steps", steps });
      did.left.push(...left.map((words) => ({ what: "text", words }) as const));
    } else did.left.push({ what: "text", words: "" });
  }
  for (const all of valuesIn(changes).values()) {
    const back = valueBack(all);
    if (back === "left") did.left.push(all[0]!.left);
    else if (back?.type === "moved") did.move = back;
    else if (back) did.edits.push(back);
  }
  return did;
}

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
  /** How it is named when it stays. */
  left: LeftAlone;
}

/**
 * What a change did to one of the values a Page has beside its text; null for the text.
 * A new kind of value (a Property's, #87) is one more case, with a key for each of
 * them, and is undone, done again and left alone like the others.
 */
function valueIn(edit: PageEdit): (Omit<ValueChange, "ours"> & { key: string }) | null {
  switch (edit.type) {
    case "title":
      return {
        key: "title",
        was: edit.before,
        is: edit.title,
        back: { type: "title", title: edit.before },
        left: { what: "title" },
      };
    case "icon":
      return {
        key: "icon",
        was: edit.before ?? "",
        is: edit.icon ?? "",
        back: { type: "icon", icon: edit.before },
        left: { what: "icon" },
      };
    case "moved":
      return {
        key: "place",
        was: JSON.stringify(edit.before),
        is: JSON.stringify(edit.to),
        back: { type: "moved", to: { at: edit.before } },
        left: { what: "place" },
      };
    case "made":
    case "steps":
      return null;
  }
}

function valuesIn(changes: PageSince["changes"]): Map<string, ValueChange[]> {
  const values = new Map<string, ValueChange[]>();
  for (const { edit, ours } of changes) {
    const value = valueIn(edit);
    if (value) values.set(value.key, [...(values.get(value.key) ?? []), { ...value, ours }]);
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
  return now === last || now.is === last.is ? first.back : "left";
}
