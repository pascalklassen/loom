// The Trash in words: what went along, who deleted it, where something is back.

import {
  hasRepository,
  isTemplate,
  pageTitle,
  type Page,
  type PageAuthor,
  type Restored,
  type Session,
  type TrashEntry,
} from "@loom/contract";
import { listed, t } from "@loom/language";
import { thingOf } from "../shell/things.tsx";
import { step, type Known } from "../shell/trail.ts";

/** "5 Pages, 2 chats and 1 Workspace": what is there; empty when nothing is. */
function amounts(things: { pages: number; chats?: number; workspaces?: number }): string {
  const { pages, chats = 0, workspaces = 0 } = things;
  return listed([
    ...(pages > 0 ? [t("trash.pages", { count: pages })] : []),
    ...(chats > 0 ? [t("trash.chats", { count: chats })] : []),
    ...(workspaces > 0 ? [t("trash.workspaces", { count: workspaces })] : []),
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
  if (entry.kind === "property")
    return entry.values > 0 ? t("trash.values", { count: entry.values }) : "";
  if (entry.kind === "rows") return amounts({ pages: entry.pages.length - entry.rows });
  return entry.kind === "page"
    ? onlyRows(entry.pages) && entry.pages.length > 1
      ? t("trash.rows", { count: entry.pages.length - 1 })
      : amounts({ pages: entry.pages.length - 1 })
    : projectHolds(entry.id, entry.pages.length, known);
}

/** "the 5 Pages inside it", which went with a Page; empty when none did. */
export const pagesInside = (count: number): string =>
  count > 0 ? t("trash.pagesInside", { count }) : "";

/**
 * The same for an entry, or "its 5 rows". What else is in the rows of a Database, and
 * its Templates, make all of them Pages.
 */
export function pagesInIt({ pages }: TrashEntry): string {
  const inside = pages.length - 1;
  if (inside < 1 || !onlyRows(pages)) return pagesInside(inside);
  return t("trash.itsRows", { count: inside });
}
const onlyRows = ([first, ...inside]: readonly Page[]) =>
  Boolean(first?.database) &&
  inside.every((page) => page.parentId === first!.id && !isTemplate(page));

export function entryTitle(entry: TrashEntry): string {
  if (entry.kind === "page") return pageTitle(entry.pages[0]!);
  if (entry.kind === "rows") return t("trash.rows", { count: entry.rows });
  return entry.kind === "project" ? entry.project.name : entry.property.name;
}

/** What a Property's Database is called; it may be in the Trash as well. */
export function databaseTitle(databaseId: string, { pages }: Pick<Known, "pages">): string {
  const database = pages.find(({ id }) => id === databaseId);
  return database ? pageTitle(database) : t("trash.aDatabase");
}

/** "you", "Claude in “Plan the beds”", "Loom". */
export function authorWords(by: PageAuthor, sessions: readonly Session[]): string {
  if (by.kind === "person") return t("trash.you");
  if (by.kind === "loom") return "Loom";
  const chat = sessions.find(({ id }) => id === by.sessionId);
  return chat ? t("trash.claudeIn", { chat: chat.title }) : "Claude";
}

/** "“Beds” is back in Garden, and so is the Project “Garden”.", "“Length” is back in Boats." */
export function backWords({ page, project, property, rows }: Restored, known: Known): string {
  if (property || rows) {
    const database = databaseTitle((property ?? rows)!.databaseId, known);
    const others = [
      ...(page ? [t("common.quoted", { title: pageTitle(page) })] : []),
      ...(project ? [t("trash.theProject", { project: project.name })] : []),
    ];
    const also = listed(others);
    if (property) {
      const { name } = property;
      if (others.length === 0) return t("trash.propertyBack", { property: name, database });
      return others.length === 1
        ? t("trash.propertyBackWith", { property: name, database, also })
        : t("trash.propertyBackWithBoth", { property: name, database, also });
    }
    const { count } = rows!;
    if (others.length === 0) return t("trash.rowsBack", { count, database });
    return others.length === 1
      ? t("trash.rowsBackWith", { count, database, also })
      : t("trash.rowsBackWithBoth", { count, database, also });
  }
  if (!page) return t("trash.projectBack", { project: project?.name ?? "" });
  const title = pageTitle(page);
  const place = (thingOf(step.page(page.id), known)?.within ?? []).join(" › ");
  if (project) {
    return place
      ? t("trash.pageBackInWithProject", { title, place, project: project.name })
      : t("trash.pageBackWithProject", { title, project: project.name });
  }
  return place ? t("trash.pageBackIn", { title, place }) : t("trash.pageBack", { title });
}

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
    ...(length > 0 ? [t("trash.rowsLeft", { count: length })] : []),
    ...along.map((count) => t("trash.undoneRows", { count })),
  ];
}

/** What deleting one of them for good takes along, and what it leaves. */
export function forGoodWords(entry: TrashEntry, trash: readonly TrashEntry[], known: Known) {
  if (entry.kind === "page") {
    const inside = pagesInIt(entry);
    return [
      inside ? t("trash.alsoWithHistory", { inside }) : t("trash.alsoHistory"),
      ...rowsLeft(entry, trash),
      t("trash.inBackups"),
    ].join(" ");
  }
  if (entry.kind === "property") {
    const values = wentAlong(entry, known);
    return [
      values ? t("trash.alsoItsValues", { values }) : t("trash.noValues"),
      t("trash.inBackups"),
    ].join(" ");
  }
  if (entry.kind === "rows") {
    const inside = wentAlong(entry, known);
    return [
      inside ? t("trash.alsoInsideThem", { inside }) : t("trash.alsoTheirHistory"),
      t("trash.inBackups"),
    ].join(" ");
  }
  // Those deleted before it have an entry of their own, and go with it all the same.
  const pages = trash.flatMap((each) => each.pages).filter((page) => page.projectId === entry.id);
  const holds = projectHolds(entry.id, pages.length, known);
  return [
    holds ? t("trash.alsoItsWithHistory", { holds }) : t("trash.alsoHistory"),
    ...(hasRepository(entry.project) ? [t("trash.filesStay")] : []),
    t("trash.inBackups"),
  ].join(" ");
}

export function emptyWords(entries: readonly TrashEntry[]): string {
  const files = entries.some((entry) => entry.kind === "project" && hasRepository(entry.project));
  return [
    t("trash.everything"),
    ...(files ? [t("trash.allFilesStay")] : []),
    t("trash.inBackups"),
  ].join(" ");
}
