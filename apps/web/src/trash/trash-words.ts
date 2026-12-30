// The Trash in words: what went along, who deleted it, where something is back.

import {
  counted,
  hasRepository,
  isTemplate,
  pageTitle,
  type Page,
  type PageAuthor,
  type Restored,
  type Session,
  type TrashEntry,
} from "@loom/contract";
import { thingOf } from "../shell/things.tsx";
import { step, type Known } from "../shell/trail.ts";

const listed = new Intl.ListFormat("en-GB");

/** "5 Pages, 2 chats and 1 Workspace": what is there; empty when nothing is. */
function amounts(things: { pages: number; chats?: number; workspaces?: number }): string {
  const { pages, chats = 0, workspaces = 0 } = things;
  return listed.format([
    ...(pages > 0 ? [counted(pages, "Page")] : []),
    ...(chats > 0 ? [counted(chats, "chat")] : []),
    ...(workspaces > 0 ? [counted(workspaces, "Workspace")] : []),
  ]);
}

/** What a Project holds: these Pages, its chats and its Workspaces, whose own chats are part of them. */
export function projectHolds(projectId: string, pages: number, known: Known): string {
  return amounts({
    pages,
    chats: known.sessions.filter((chat) => chat.projectId === projectId && !chat.workspaceId)
      .length,
    workspaces: known.workspaces.filter((workspace) => workspace.projectId === projectId).length,
  });
}

/** What went into the Trash along with an entry; empty when nothing did. */
export function wentAlong(entry: TrashEntry, known: Known): string {
  if (entry.kind === "property") return entry.values > 0 ? counted(entry.values, "value") : "";
  if (entry.kind === "rows") return amounts({ pages: entry.pages.length - entry.rows });
  return entry.kind === "page"
    ? onlyRows(entry.pages) && entry.pages.length > 1
      ? counted(entry.pages.length - 1, "row")
      : amounts({ pages: entry.pages.length - 1 })
    : projectHolds(entry.id, entry.pages.length, known);
}

/** "the 5 Pages inside it", which went with a Page; empty when none did. */
export const pagesInside = (count: number): string =>
  count > 1 ? `the ${counted(count, "Page")} inside it` : count === 1 ? "the Page inside it" : "";

/**
 * The same for an entry, or "its 5 rows". What else is in the rows of a Database, and
 * its Templates, make all of them Pages.
 */
export function pagesInIt({ pages }: TrashEntry): string {
  const inside = pages.length - 1;
  if (inside < 1 || !onlyRows(pages)) return pagesInside(inside);
  return inside === 1 ? "its row" : `its ${counted(inside, "row")}`;
}
const onlyRows = ([first, ...inside]: readonly Page[]) =>
  Boolean(first?.database) &&
  inside.every((page) => page.parentId === first!.id && !isTemplate(page));

export function entryTitle(entry: TrashEntry): string {
  if (entry.kind === "page") return pageTitle(entry.pages[0]!);
  if (entry.kind === "rows") return counted(entry.rows, "row");
  return entry.kind === "project" ? entry.project.name : entry.property.name;
}

/** What a Property's Database is called; it may be in the Trash as well. */
export function databaseTitle(databaseId: string, { pages }: Pick<Known, "pages">): string {
  const database = pages.find(({ id }) => id === databaseId);
  return database ? pageTitle(database) : "a Database";
}

/** "you", "Claude in “Plan the beds”", "Loom". */
export function authorWords(by: PageAuthor, sessions: readonly Session[]): string {
  if (by.kind === "person") return "you";
  if (by.kind === "loom") return "Loom";
  const chat = sessions.find(({ id }) => id === by.sessionId);
  return chat ? `Claude in “${chat.title}”` : "Claude";
}

/** "“Beds” is back in Garden, and so is the Project “Garden”.", "“Length” is back in Boats." */
export function backWords({ page, project, property, rows }: Restored, known: Known): string {
  const inDatabase = property
    ? { ...property, what: `“${property.name}” is` }
    : rows && { ...rows, what: `${counted(rows.count, "row")} ${rows.count > 1 ? "are" : "is"}` };
  if (inDatabase) {
    const also = [
      ...(page ? [`“${pageTitle(page)}”`] : []),
      ...(project ? [`the Project “${project.name}”`] : []),
    ];
    const back = `${inDatabase.what} back in ${databaseTitle(inDatabase.databaseId, known)}`;
    return also.length > 0
      ? `${back}, and so ${also.length > 1 ? "are" : "is"} ${listed.format(also)}.`
      : `${back}.`;
  }
  if (!page) return `The Project “${project?.name}” is back.`;
  const within = thingOf(step.page(page.id), known)?.within ?? [];
  const place = within.length > 0 ? ` in ${within.join(" › ")}` : "";
  const also = project ? `, and so is the Project “${project.name}”` : "";
  return `“${pageTitle(page)}” is back${place}${also}.`;
}

const inBackups = "Backups keep it for up to 12 months.";

/**
 * That rows deleted before their Database lose what they held in it: a Page outside one has
 * no Properties. Those that went as one have no place without it.
 */
function rowsLeft({ id, pages }: TrashEntry, trash: readonly TrashEntry[]): string[] {
  const databases = new Set(pages.flatMap((page) => (page.database ? [page.id] : [])));
  const { length } = trash.filter(
    (each) => each.kind === "page" && each.id !== id && databases.has(each.pages[0]!.parentId!),
  );
  const along = trash.flatMap((each) =>
    each.kind === "rows" && databases.has(each.databaseId) ? each.rows : [],
  );
  return [
    ...(length > 0
      ? [
          length === 1
            ? "A row deleted before it stays in the Trash, without its values."
            : `${counted(length, "row")} deleted before it stay in the Trash, without their values.`,
        ]
      : []),
    ...along.map((rows) => `The ${counted(rows, "row")} taken back by an Undo go as well.`),
  ];
}

/** What deleting one of them for good takes along, and what it leaves. */
export function forGoodWords(entry: TrashEntry, trash: readonly TrashEntry[], known: Known) {
  if (entry.kind === "page") {
    const inside = pagesInIt(entry);
    return [
      inside ? `This also deletes ${inside}, with all history.` : "This also deletes its history.",
      ...rowsLeft(entry, trash),
      inBackups,
    ].join(" ");
  }
  if (entry.kind === "property") {
    const values = wentAlong(entry, known);
    return `${values ? `This also deletes its ${values}.` : "None of the rows has a value for it."} ${inBackups}`;
  }
  if (entry.kind === "rows") {
    const inside = wentAlong(entry, known);
    return `This also deletes ${inside ? `the ${inside} inside them, with all` : "their"} history. ${inBackups}`;
  }
  // Those deleted before it have an entry of their own, and go with it all the same.
  const pages = trash.flatMap((each) => each.pages).filter((page) => page.projectId === entry.id);
  const holds = projectHolds(entry.id, pages.length, known);
  return [
    holds ? `This also deletes its ${holds}, with all history.` : "This also deletes its history.",
    ...(hasRepository(entry.project) ? ["Its files and branches stay."] : []),
    inBackups,
  ].join(" ");
}

export function emptyWords(entries: readonly TrashEntry[]): string {
  const files = entries.some((entry) => entry.kind === "project" && hasRepository(entry.project));
  return [
    "This deletes everything in it for good, with all history.",
    ...(files ? ["The files and branches of its Projects stay."] : []),
    inBackups,
  ].join(" ");
}
