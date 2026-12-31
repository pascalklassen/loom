// What a View goes by no longer once a Property or a value was deleted, or became another
// type. It is skipped from then on, so the View shows other rows than before: whoever makes
// such a change is told here which Views that is, and what each has lost.

import type { DatabaseSetup, ViewSettings } from "@loom/contract";
import { t } from "@loom/language";
import { columnsFrom } from "./boards.ts";
import { daysFrom } from "./calendars.ts";
import { tilesOf } from "./dashboards.ts";
import { conditionsIn } from "./filters.ts";
import { groupsFrom } from "./groups.ts";
import { hasDays, hasGroups } from "./layout-kinds.ts";
import { totalInFull, totalsShown } from "./setup-words.ts";
import { underOf } from "./sub-items.ts";
import { untilOf } from "./timelines.ts";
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
  const lost: string[] = conditionsIn(view.filters)
    .filter(isLost)
    .map((each) => t("databases.lost.filter", { asked: conditionInWords(before, each) }));
  for (const each of view.sorts.filter(isLost)) {
    lost.push(t("databases.lost.sort", { property: nameOf(each.property) }));
  }
  for (const each of view.colours.filter(isLost)) {
    const colour = t(`databases.colorsWithin.${each.colour}`);
    lost.push(t("databases.lost.color", { color: colour, asked: conditionInWords(before, each) }));
  }
  if (hasGroups(view.layout)) {
    const { by } = groupsFrom(before, view);
    if (by && !groupsFrom(after, view).by)
      lost.push(t("databases.lost.groups", { property: by.name }));
  }
  const under = underOf(before, view);
  if (under && !underOf(after, view)) {
    lost.push(t("databases.lost.under", { property: under.name }));
  }
  if (view.layout === "board") {
    const { by } = columnsFrom(before, view);
    if (by && !columnsFrom(after, view).by)
      lost.push(t("databases.lost.columns", { property: by.name }));
  }
  if (view.layout === "timeline") {
    const until = untilOf(before, view);
    if (until && !untilOf(after, view))
      lost.push(t("databases.lost.until", { property: until.name }));
  }
  if (hasDays(view.layout)) {
    const { on } = daysFrom(before, view);
    if (on && !daysFrom(after, view).on) lost.push(t("databases.lost.days", { property: on.name }));
  }
  if (view.layout === "dashboard") {
    const still = new Set(tilesOf(after, view).map((each) => each.view.id));
    for (const { view: tile } of tilesOf(before, view)) {
      if (!still.has(tile.id)) lost.push(t("databases.lost.tile", { view: tile.name }));
    }
  }
  const left = new Set(totalsShown(after, view).map(({ property }) => property?.id));
  for (const total of totalsShown(before, view)) {
    if (total.property && !left.has(total.property.id)) {
      lost.push(t("databases.lost.total", { total: totalInFull(total) }));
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
