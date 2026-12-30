// What a View goes by no longer once a Property or a value was deleted, or became another
// type. It is skipped from then on, so the View shows other rows than before: whoever makes
// such a change is told here which Views that is, and what each has lost.

import type { DatabaseSetup, ViewSettings } from "@loom/contract";
import { columnsFrom } from "./boards.ts";
import { daysFrom } from "./calendars.ts";
import { colourNames } from "./colours.ts";
import { groupsFrom } from "./groups.ts";
import { totalInFull, totalsShown } from "./setup-words.ts";
import { conditionInWords, skippedBecause, viewsOf } from "./views.ts";

/**
 * What of a View counted in the setup `before` and is skipped in the one `after`, each as
 * it goes on from the View's name: "is no longer filtered by “Due is empty”".
 */
export function lostFrom(
  view: ViewSettings,
  { before, after }: { before: DatabaseSetup; after: DatabaseSetup },
): string[] {
  const isLost = (asked: Parameters<typeof skippedBecause>[1]) =>
    skippedBecause(before, asked) === null && skippedBecause(after, asked) !== null;
  const nameOf = (id: string) => before.properties.find((each) => each.id === id)?.name ?? "";
  const lost = view.filters
    .filter(isLost)
    .map((each) => `is no longer filtered by “${conditionInWords(before, each)}”`);
  for (const each of view.sorts.filter(isLost)) {
    lost.push(`is no longer sorted by ${nameOf(each.property)}`);
  }
  for (const each of view.colours.filter(isLost)) {
    const colour = colourNames[each.colour].toLowerCase();
    lost.push(`no longer has the colour ${colour} for “${conditionInWords(before, each)}”`);
  }
  if (view.layout === "table" || view.layout === "chart") {
    const { by } = groupsFrom(before, view);
    if (by && !groupsFrom(after, view).by) lost.push(`has no groups by ${by.name} any more`);
  }
  if (view.layout === "board") {
    const { by } = columnsFrom(before, view);
    if (by && !columnsFrom(after, view).by) lost.push(`has no columns from ${by.name} any more`);
  }
  if (view.layout === "calendar") {
    const { on } = daysFrom(before, view);
    if (on && !daysFrom(after, view).on) lost.push(`has no days from ${on.name} any more`);
  }
  const left = new Set(totalsShown(after, view).map(({ property }) => property?.id));
  for (const total of totalsShown(before, view)) {
    if (total.property && !left.has(total.property.id)) {
      lost.push(`has no total “${totalInFull(total)}” any more`);
    }
  }
  return lost;
}

/** The same for every View a Database has before and after: only those that lost something. */
export function viewsThatLost(
  before: DatabaseSetup,
  after: DatabaseSetup,
): { name: string; lost: string[] }[] {
  const now = new Map(viewsOf(after).map((view) => [view.id, view]));
  return viewsOf(before).flatMap((was) => {
    const view = now.get(was.id);
    // What was taken out of it on purpose isn't lost.
    const lost = view ? lostFrom(view, { before, after }) : [];
    return view && lost.length > 0 ? [{ name: view.name, lost }] : [];
  });
}
