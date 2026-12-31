// What an agent is told once it has changed how a Database is set up: the parts it changed,
// as they are now, and what the change did beyond them. A View that lost a filter shows
// other rows, and a Formula may work no more; neither says so by itself.

import { isTemplate, type DatabaseSetup, type LoomToolInput, type Page } from "@loom/contract";
import {
  waitsOf,
  becomesInWords,
  dueDateOf,
  eachIn,
  eachOf,
  followedBy,
  lostFrom,
  propertiesOf,
  repeatDateOf,
  repeatOf,
  setsOf,
  setupChanges,
  viewsThatLost,
  type WorkedOut,
} from "@loom/databases";
import { everyViewIn, newRowsIn, viewsIn } from "@loom/pages";
import { asContent, linkToPage } from "./content.ts";
import { formulaTold } from "./formula-lines.ts";
import { propertyForAgent, templatesForAgent } from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";
import { viewForAgent } from "./view-words.ts";
import { newRowReadsOtherwise } from "./new-row-in-text.ts";
import { readsOtherwise } from "./views-in-text.ts";

type Worked = WorkedOut<DatabaseSetup>;
type Changes = { was: Worked; now: Worked };

/** What of a Button or a rule is skipped as a Database is set up, each with why. */
const skippedOf = (setup: DatabaseSetup, sets: Parameters<typeof setsOf>[1]) =>
  setsOf(setup, sets).flatMap(({ property, skipped }) =>
    skipped ? `${property?.name ?? "a Property"} ${skipped}` : [],
  );

/** How many Pages are named that have a View of the Database. */
const pagesNamed = 50;

/**
 * What is told of a change, after which Database it was: what was done (`did`, a line for
 * each), how those parts are now, and what else came of it. "" where nothing was changed.
 */
export function changedForAgent(
  tools: Pick<SessionTools, "sight" | "known" | "databases" | "pages">,
  page: Page,
  {
    did,
    views,
    ...changes
  }: Changes & { did: readonly string[] } & Pick<LoomToolInput<"change_database">, "views">,
): string {
  if (did.length === 0) return "";
  const seen = tools.sight.pages();
  const isNow = asItIsNow(tools, page, seen, { ...changes, isAboutViews: Boolean(views?.length) });
  const besides = sideEffects(tools, page, seen, changes);
  return [
    `\n${asContent([...did.map((each) => `- ${each}`), ...isNow].join("\n"))}`,
    ...(besides.length > 0
      ? [
          `This changed too, so see whether it is right, and tell the person of what they will miss:\n${asContent(besides.map((each) => `- ${each}`).join("\n"))}`,
        ]
      : []),
  ].join("\n");
}

/** The parts that were changed, but for those that only have another name or place. */
function asItIsNow(
  tools: Pick<SessionTools, "sight" | "databases">,
  page: Page,
  seen: readonly Page[],
  { was, now, isAboutViews }: Changes & { isAboutViews: boolean },
): string[] {
  const properties = new Set<string>();
  const views = new Set<string>();
  const templates = new Set<string>();
  for (const edit of setupChanges(was.setup, now.setup)) {
    const { of, field, id } = edit;
    if (field === "name" || field === "position" || field === "deleted") continue;
    if (of === "option") properties.add(edit.in);
    else if (of === "property") properties.add(id);
    else if (of === "template") templates.add(id);
    // One that shows a new Property is as good as unchanged.
    else if (of === "view" && (field !== "shown" || isAboutViews)) views.add(id);
    else if (field === "everyTemplate" && edit.to !== null) templates.add(edit.to);
  }
  const told = propertiesOf(now.setup).filter(({ id }) => properties.has(id));
  const words = told.map((each) => propertyForAgent(now, each, seen, { line: false }));
  return [
    ...(words.length > 0 ? [`Properties, as they are now: ${words.join(", ")}`] : []),
    ...now.setup.views
      .filter(({ id }) => views.has(id))
      .map((view) => `The View ${viewForAgent(now.setup, view)}`),
    templatesForAgent(tools, now.setup, page, (id) => templates.has(id)).trim(),
  ].filter(Boolean);
}

/** What the change did beyond what it is about. */
function sideEffects(
  { sight, known, databases, pages }: Pick<SessionTools, "sight" | "known" | "databases" | "pages">,
  page: Page,
  seen: readonly Page[],
  { was, now }: Changes,
): string[] {
  const [before, after] = [was.setup, now.setup];
  const lines = viewsThatLost(before, after).map(
    ({ name, lost }) => `The View “${name}” ${lost.join(", ")}`,
  );

  const gone = setupChanges(before, after).flatMap((edit) =>
    edit.of === "property" || edit.of === "option" ? edit.id : [],
  );
  const toRead: Page[] = [];
  const naming = new Set(databases.textsNaming(gone));
  for (const other of seen.filter(({ id }) => naming.has(id))) {
    const text = pages.read(other.id);
    const views = viewsIn(text).filter(({ database }) => database === page.id);
    const buttons = newRowsIn(text).filter(({ database }) => database === page.id);
    for (const view of everyViewIn(text).filter(({ database }) => database === page.id)) {
      const lost = lostFrom(view, { before, after });
      if (lost.length > 0) {
        const called = view.name === null ? "A View" : `The View “${view.name}”`;
        lines.push(`${called} in ${linkToPage(other)} ${lost.join(", ")}`);
      }
    }
    const isOther =
      views.some((view) => readsOtherwise(view, { before, after })) ||
      buttons.some((button) => newRowReadsOtherwise(button, { before, after }));
    if (isOther && known.get(other.id)?.text) toRead.push(other);
  }
  if (toRead.length > 0) {
    const named = toRead.slice(0, pagesNamed).map(linkToPage).join(", ");
    const more = toRead.length - pagesNamed;
    lines.push(
      `The text of a View or a button reads otherwise now in ${named}${more > 0 ? ` and ${more} more` : ""}: read the Page again before you change it there`,
    );
  }

  for (const { id: home, properties, unseen } of databases.everyOne(sight.seeing(), page.id)) {
    if (unseen !== undefined) continue;
    for (const { id, name, type, deleted } of properties) {
      if (type !== "formula" || deleted || !was.formulas.of(id).formula) continue;
      const { problem } = formulaTold(now, id);
      if (problem === undefined) continue;
      const other = home === page.id ? undefined : seen.find((each) => each.id === home);
      lines.push(
        `The Formula ${name}${other ? ` in ${linkToPage(other)}` : ""} doesn't work anymore: ${problem}`,
      );
    }
  }
  /** What one no longer sets that it did before. */
  const lostBy = (sets: Parameters<typeof setsOf>[1]) => {
    const had = skippedOf(before, sets);
    return skippedOf(after, sets).filter((each) => !had.includes(each));
  };
  for (const property of propertiesOf(after)) {
    const old = propertiesOf(before).find(({ id }) => id === property.id);
    const skipped = property.type === "button" ? lostBy(property) : [];
    if (skipped.length > 0) lines.push(`The Button ${property.name}: ${skipped.join(", ")}`);
    for (const rule of property.rules ?? []) {
      const became = old ? becomesInWords(old, rule) : null;
      const becomes = becomesInWords(property, rule);
      if (becomes === null) {
        // A rule that was already without its value says nothing new.
        if (became !== null) lines.push(`What ${property.name} set as it became ${became} is over`);
        continue;
      }
      const lost = lostBy(rule);
      if (lost.length > 0)
        lines.push(`When ${property.name} becomes ${becomes}: ${lost.join(", ")}`);
    }
  }
  for (const date of propertiesOf(before)) {
    const isNow = propertiesOf(after).find(({ id }) => id === date.id);
    const left = isNow && followedBy(after, isNow).map(({ id }) => id);
    const lost = followedBy(before, date).filter(
      ({ id }) => isNow?.todayWhen?.changed.includes(id) && !left?.includes(id),
    );
    if (lost.length > 0) {
      const names = lost.map(({ name }) => name).join(", ");
      lines.push(`${date.name} is no longer set to today when ${names} changes`);
    }
  }
  const due = dueDateOf(before);
  if (due && after.dueDate === due.id && !dueDateOf(after)) {
    lines.push(`No Date is the due date anymore, which ${due.name} was`);
  }
  const waited = waitsOf(before, page.id);
  const waits = waitsOf(after, page.id);
  if (waited && after.waits?.by === waited.by.id && !waits) {
    lines.push(`Rows no longer wait for others, which they did by ${waited.by.name}`);
  }
  if (waited?.moves && after.waits?.moves && waits && !waits.moves) {
    lines.push(
      `Rows that wait for others no longer move along, as ${waited.moves.from.name} had their days`,
    );
  }
  for (const template of seen) {
    const repeat = repeatOf(after, template.id);
    if (stopsForEach(databases, template, { page, before, after })) {
      lines.push(
        `${linkToPage(template)} makes no more rows for each of another Database, as what it goes by is gone or of another type`,
      );
    }
    const date = repeat && repeatDateOf(before, repeat);
    if (date && !repeatDateOf(after, repeat)) {
      lines.push(
        `The rows that ${linkToPage(template)} makes by itself get no day anymore, as ${date.name} had it`,
      );
    }
  }
  return lines;
}

/** Whether a Template's repeat went by something in a Database, for what each row is for, that it can't any more. */
function stopsForEach(
  databases: Pick<SessionTools["databases"], "setup" | "gives">,
  template: Page,
  { page, before, after }: { page: Page; before: DatabaseSetup; after: DatabaseSetup },
): boolean {
  const homeId = isTemplate(template) ? template.parentId : null;
  const kept = homeId ? databases.setup(homeId) : null;
  if (!homeId || !kept) return false;
  const repeat = repeatOf(kept, template.id);
  if (!repeat?.each) return false;
  const [worked, works] = [before, after].map((now) => {
    const setup = homeId === page.id ? now : kept;
    const thereId = eachIn(setup, repeat);
    const other = thereId === undefined || thereId === page.id ? null : databases.setup(thereId);
    const there = thereId === page.id ? now : other && databases.gives(thereId!, other);
    return !("trouble" in eachOf(setup, repeat, there ?? undefined));
  });
  return worked === true && works === false;
}
