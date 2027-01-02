// A copy of a Page with everything inside it, for Templates and for a duplicate. What is copied gets ids of
// its own, and whatever names one of those, a link, a View in a text, a value or a
// filter, names the copy; what names anything else stays.

import { randomUUID } from "node:crypto";
import { isTemplate, type DatabaseSetup, type Page, type RowValues } from "@loom/contract";
import { propertiesOf, withoutGone } from "@loom/databases";
import { readPage, type PageDoc } from "@loom/pages";
import type { KeptPart } from "./page-parts.ts";
import type { NewPage } from "./pages.ts";

/** One Page as it is kept, to be copied. */
export interface ToCopy {
  page: Page;
  doc: PageDoc;
  values: RowValues;
  /** A Database's. */
  setup: DatabaseSetup | null;
  /** The blocks of its text that links lead to. */
  parts: readonly KeptPart[];
}

/** What one Page of a copy is made of; `copied` is what the Page held that it is a copy of. */
export interface CopiedPage extends Pick<ToCopy, "doc" | "setup" | "parts"> {
  id: string;
  page: Page;
  copied: RowValues;
}

/** The id that each thing in a copy has, by the one of what it was copied from. */
export type IdsInCopy = ReadonlyMap<string, string>;

/**
 * The same Pages with ids of their own, but that the first one gets `id`. `all` has each
 * Page before those inside it.
 */
export const withIdsOfTheirOwn = (all: readonly ToCopy[], id?: string): CopiedPage[] =>
  copiesOf(all, id).copies;

/** The same, with those ids. */
export function copiesOf(
  all: readonly ToCopy[],
  id: string = randomUUID(),
): { copies: CopiedPage[]; ids: IdsInCopy } {
  const properties = new Set(
    all.flatMap(({ setup }) => (setup ? propertiesOf(setup).map(({ id: each }) => each) : [])),
  );
  const isCopied = (propertyId: string) => properties.has(propertyId);
  const clean = all.map(({ setup, ...each }) => ({
    ...each,
    setup: setup && withoutTrash(setup, isCopied),
  }));
  const ids = new Map<string, string>([[all[0]!.page.id, id]]);
  const give = (each: { id: string }) => {
    if (!ids.has(each.id)) ids.set(each.id, randomUUID());
  };
  for (const { page, setup, parts } of clean) {
    give(page);
    parts.forEach(give);
    for (const property of setup?.properties ?? []) {
      give(property);
      property.options?.forEach(give);
    }
    setup?.views.forEach(give);
  }
  const copies = clean.map(({ page, doc, values, setup, parts }) => ({
    id: ids.get(page.id)!,
    page: { ...page, parentId: page.parentId && (ids.get(page.parentId) ?? page.parentId) },
    doc: renamed(doc, ids),
    copied: renamed(values, ids),
    setup: renamed(setup, ids),
    parts: parts.map((part) => ({ ...part, id: ids.get(part.id)! })),
  }));
  return { copies, ids };
}

/**
 * What a duplicate is called: "Plan (2)", or the next number that no other in its place
 * has. One of "Plan (2)" is "Plan (3)". A year in brackets is part of a name.
 */
export function titleOfCopy(title: string, others: readonly string[]): string {
  if (title.trim() === "") return title;
  const [, name = title, number = "1"] = /^(.*\S) \((\d{1,2})\)$/.exec(title) ?? [];
  const taken = new Set(others);
  let next = Number(number) + 1;
  while (taken.has(`${name} (${next})`)) next += 1;
  return `${name} (${next})`;
}

/** How one inside the first is made, where that is now. */
export const insideCopy = (
  { id, page, doc, copied, setup, parts }: CopiedPage,
  { projectId, workspaceId }: Pick<Page, "projectId" | "workspaceId">,
): NewPage => ({
  id,
  projectId,
  workspaceId,
  parentId: page.parentId,
  position: page.position,
  title: page.title,
  icon: page.icon,
  wide: page.wide,
  block: page.block,
  style: page.style,
  template: isTemplate(page),
  doc: readPage(doc),
  copied,
  setup: setup ?? undefined,
  parts,
});

/** An id is written the same way wherever it stands, and nothing else looks like one. */
const anyId = /\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/g;
/** Every id that stands in a text. */
export const uuidsIn = (text: string): string[] => text.match(anyId) ?? [];
export const renamed = <Thing>(thing: Thing, ids: IdsInCopy): Thing =>
  JSON.parse(JSON.stringify(thing).replaceAll(anyId, (id) => ids.get(id) ?? id)) as Thing;

/** A setup without the Properties in the Trash, which stay with the Database they are of. */
export function withoutTrash(
  setup: DatabaseSetup,
  /** Whether a Property is one of what is copied together. */
  isCopied: (propertyId: string) => boolean,
): DatabaseSetup {
  const properties = setup.properties
    .filter(({ deleted }) => !deleted)
    // What it is the other side of links to the one that is copied, and to no copy.
    .map(({ mirrors, ...property }) =>
      mirrors === undefined || !isCopied(mirrors) ? property : { ...property, mirrors },
    );
  const there = new Set(properties.map(({ id }) => id));
  const views = setup.views.map((view) => withoutGone(view, there));
  const { dueDate, repeats, quickEntry, waits, ...others } = setup;
  const isDueThere = dueDate !== undefined && there.has(dueDate);
  return {
    ...others,
    ...(isDueThere ? { dueDate } : {}),
    ...(quickEntry ? { quickEntry: quickEntry.filter((id) => there.has(id)) } : {}),
    ...(waits && there.has(waits.by) ? { waits } : {}),
    ...(repeats
      ? {
          repeats: repeats.flatMap(({ date, ...repeat }) => {
            // Without what says which row each is for, it would make other rows.
            if (repeat.each && !there.has(repeat.each.by)) return [];
            return date !== undefined && there.has(date) ? { ...repeat, date } : repeat;
          }),
        }
      : {}),
    properties,
    views,
  };
}
