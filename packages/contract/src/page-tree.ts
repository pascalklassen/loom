// Where Pages are: what a place holds, what a Page is in, and what a move makes
// of them (docs/adr/0005-pages-have-one-place.md). The server and a window work
// it out the same way, so a window shows a move before the server has answered.

import type { Page, PagePlace, PageSpot, PageTarget } from "./page.ts";

/** What holds a place's Pages, by its id: a Page, a Workspace, or the Project. */
export function pageHolder({ projectId, workspaceId, parentId }: PagePlace): string {
  return parentId ?? workspaceId ?? projectId;
}

/** The place directly in a Project: in no Workspace and no other Page. */
export function directlyIn(projectId: string): PagePlace {
  return { projectId, workspaceId: null, parentId: null };
}

/** The place inside a Page. */
export function insideOf({ id, projectId, workspaceId }: Page): PagePlace {
  return { projectId, workspaceId, parentId: id };
}

/** Every place's Pages in the person's order, by what holds them (`pageHolder`). */
export function pagesByHolder(pages: readonly Page[]): Map<string, Page[]> {
  const held = Map.groupBy(pages, pageHolder);
  for (const each of held.values()) each.sort((a, b) => a.position - b.position);
  return held;
}

/** The Pages directly in a place, in the person's order. */
export function pagesIn(pages: readonly Page[], place: PagePlace): Page[] {
  const holder = pageHolder(place);
  return pages
    .filter((page) => pageHolder(page) === holder)
    .toSorted((a, b) => a.position - b.position);
}

/**
 * Some Pages as the tree has them: each before those inside it, with how deep it is
 * among them. One whose parent isn't among them is at the top.
 */
export function pagesFromTheTop(pages: readonly Page[]): { page: Page; depth: number }[] {
  const ids = new Set(pages.map(({ id }) => id));
  const held = pagesByHolder(pages);
  const withInside = (page: Page, depth: number): { page: Page; depth: number }[] => [
    { page, depth },
    ...(held.get(page.id) ?? []).flatMap((inside) => withInside(inside, depth + 1)),
  ];
  return pages
    .filter(({ parentId }) => parentId === null || !ids.has(parentId))
    .toSorted((a, b) => a.position - b.position)
    .flatMap((page) => withInside(page, 0));
}

/** The rows of a Database, in the order they were put in by hand. */
export function rowsIn(pages: readonly Page[], database: Pick<Page, "id">): Page[] {
  return pages
    .filter(({ parentId }) => parentId === database.id)
    .toSorted((a, b) => a.position - b.position);
}

/** The Database a Page is a row of; undefined for any other Page. */
export function databaseOf(
  pages: readonly Page[],
  { parentId }: Pick<Page, "parentId">,
): Page | undefined {
  if (parentId === null) return undefined;
  const parent = pages.find(({ id }) => id === parentId);
  return parent?.database ? parent : undefined;
}

/** The Pages a Page is in, the outermost first. */
export function pagesAbove(pages: readonly Page[], page: Page): Page[] {
  const above: Page[] = [];
  let at = page.parentId;
  while (at !== null) {
    const parent = pages.find(({ id }) => id === at);
    // A window that shows a move ahead of the server may hold a loop for a moment.
    if (!parent || parent.id === page.id || above.includes(parent)) break;
    above.unshift(parent);
    at = parent.parentId;
  }
  return above;
}

/** Everything inside a Page, however deep. */
export function pagesUnder(pages: readonly Page[], pageId: string): Page[] {
  const held = pagesByHolder(pages);
  const found = new Map<string, Page>();
  const look = (id: string) => {
    for (const page of held.get(id) ?? []) {
      if (page.id === pageId || found.has(page.id)) continue;
      found.set(page.id, page);
      look(page.id);
    }
  };
  look(pageId);
  return [...found.values()];
}

/** Where a move leads: where the person or an agent says, or right to where a Page was once. */
export type MoveTarget = PageTarget | { at: PageSpot };

/** The place a move leads to; undefined when the Page it names isn't there. */
export function placeOfTarget(pages: readonly Page[], to: MoveTarget): PagePlace | undefined {
  if (!("beside" in to)) {
    const { projectId, workspaceId, parentId } = "at" in to ? to.at : to.in;
    if (parentId === null) return { projectId, workspaceId, parentId };
    const parent = pages.find(({ id }) => id === parentId);
    // Where a Page is, is its own to say.
    return parent && insideOf(parent);
  }
  const beside = pages.find(({ id }) => id === to.beside);
  return (
    beside && {
      projectId: beside.projectId,
      workspaceId: beside.workspaceId,
      parentId: beside.parentId,
    }
  );
}

/** Where a new thing goes among its like: on top. */
export function positionOnTop(like: readonly Pick<Page, "position">[]): number {
  return Math.min(1, ...like.map(({ position }) => position)) - 1;
}

/**
 * What a move changes: the Page as it is then, first, everything in it, and
 * those beside it that had to make room. `not-found` when the Page or where it
 * goes isn't there, `inside-itself` when it would end up in itself.
 */
export function movePage(
  pages: readonly Page[],
  pageId: string,
  to: MoveTarget,
): Page[] | "not-found" | "inside-itself" {
  const page = pages.find(({ id }) => id === pageId);
  const place = placeOfTarget(pages, to);
  if (!page || !place) return "not-found";
  const under = pagesUnder(pages, pageId);
  if (
    [page, ...under].some(({ id }) => id === place.parentId || ("beside" in to && id === to.beside))
  )
    return "inside-itself";

  const like = pagesIn(pages, place).filter(({ id }) => id !== pageId);
  const at = indexIn(like, to);
  const [before, after] = [like[at - 1]?.position, like[at]?.position];
  const { projectId, workspaceId } = place;
  const carried = under
    .filter((each) => each.projectId !== projectId || each.workspaceId !== workspaceId)
    .map((each) => ({ ...each, projectId, workspaceId }));
  const position = "at" in to && after !== to.at.position ? to.at.position : between(before, after);
  if (position !== undefined) return [{ ...page, ...place, position }, ...carried];
  // No number is left between the two: all of them are counted anew.
  const counted = like.map((each, index) => ({
    ...each,
    position: index < at ? index : index + 1,
  }));
  return [{ ...page, ...place, position: at }, ...carried, ...counted];
}

/** How many of a place's Pages, in their order, stand before the one that comes. */
function indexIn(like: readonly Page[], to: MoveTarget): number {
  if ("in" in to) return 0;
  if ("at" in to) return like.filter(({ position }) => position < to.at.position).length;
  return like.findIndex(({ id }) => id === to.beside) + (to.edge === "after" ? 1 : 0);
}

/** A number between two that may be missing; undefined when none is left. */
export function between(before: number | undefined, after: number | undefined): number | undefined {
  if (before === undefined) return after === undefined ? 0 : after - 1;
  if (after === undefined) return before + 1;
  const middle = (before + after) / 2;
  return before < middle && middle < after ? middle : undefined;
}
