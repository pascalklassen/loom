// Where Pages are: what a place holds, what a Page is in, and what a move makes
// of them (docs/adr/0005-pages-have-one-place.md). The server and a window work
// it out the same way, so a window shows a move before the server has answered.

import type { DatabaseSetup } from "./database-setup.ts";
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

/** Whether a Page is a Template itself, and not just in one. */
export const isTemplate = ({ id, template }: Pick<Page, "id" | "template">): boolean =>
  template === id;

/**
 * The Pages that are no Template and in none. Whatever lists Pages, counts them or
 * reckons with them asks here, but for what is about Templates.
 */
export const outsideTemplates = <Each extends Pick<Page, "template">>(
  pages: readonly Each[],
): Each[] => pages.filter(({ template }) => template === undefined);

/**
 * The Pages one can link to or show the rows of: those in no Template, and those in the
 * same one, as what is made from it gets its own of them.
 */
export const pagesInReachOf = (
  { template: own }: Pick<Page, "template">,
  pages: readonly Page[],
): Page[] => pages.filter(({ template }) => template === undefined || template === own);

/** The Templates of a Database, or of a Project, in their order. */
export function templatesOf(
  pages: readonly Page[],
  of: { databaseId: string } | { projectId: string },
): Page[] {
  return pages
    .filter(isTemplate)
    .filter(({ parentId, projectId }) =>
      "databaseId" in of
        ? parentId === of.databaseId
        : parentId === null && projectId === of.projectId,
    )
    .toSorted((a, b) => a.position - b.position);
}

/** The Template every new row of a Database starts from, if it has one that is there. */
export const everyTemplateOf = (
  pages: readonly Page[],
  databaseId: string,
  { everyTemplate }: Pick<DatabaseSetup, "everyTemplate">,
): Page | undefined => templatesOf(pages, { databaseId }).find(({ id }) => id === everyTemplate);

/** The rows of a Database, in the order they were put in by hand; its Templates are none. */
export function rowsIn(pages: readonly Page[], database: Pick<Page, "id">): Page[] {
  return rowsAndTemplatesIn(pages, database).filter((page) => !isTemplate(page));
}

/** All that holds values for a Database's Properties: its rows, and its Templates among them. */
export function rowsAndTemplatesIn(pages: readonly Page[], database: Pick<Page, "id">): Page[] {
  return pages
    .filter(({ parentId }) => parentId === database.id)
    .toSorted((a, b) => a.position - b.position);
}

/** The Database whose Properties a Page has, as its row or its Template; undefined for any other Page. */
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
 * goes isn't there, `inside-itself` when it would end up in itself, `template` when it
 * is one and would be neither a Database's nor a Project's.
 */
export function movePage(
  pages: readonly Page[],
  pageId: string,
  to: MoveTarget,
): Page[] | "not-found" | "inside-itself" | "template" {
  const page = pages.find(({ id }) => id === pageId);
  const place = placeOfTarget(pages, to);
  if (!page || !place) return "not-found";
  const under = pagesUnder(pages, pageId);
  if (
    [page, ...under].some(({ id }) => id === place.parentId || ("beside" in to && id === to.beside))
  )
    return "inside-itself";
  const holder = pages.find(({ id }) => id === place.parentId);
  if (isTemplate(page) && !(holder ? holder.database : place.workspaceId === null)) {
    return "template";
  }

  const like = pagesIn(pages, place).filter(({ id }) => id !== pageId);
  const at = indexIn(like, to);
  const [before, after] = [like[at - 1]?.position, like[at]?.position];
  const { projectId, workspaceId } = place;
  /** The Template each is in then, by its id. Of those inside, whatever holds one comes before it. */
  const templates = new Map([[page.id, isTemplate(page) ? page.id : holder?.template]]);
  for (const each of under) {
    templates.set(each.id, isTemplate(each) ? each.id : templates.get(each.parentId!));
  }
  const inTemplate = ({ template: _was, ...rest }: Page): Page => {
    const template = templates.get(rest.id);
    return template === undefined ? rest : { ...rest, template };
  };
  const carried = under
    .filter(
      (each) =>
        each.projectId !== projectId ||
        each.workspaceId !== workspaceId ||
        each.template !== templates.get(each.id),
    )
    .map((each) => ({ ...inTemplate(each), projectId, workspaceId }));
  const position = "at" in to && after !== to.at.position ? to.at.position : between(before, after);
  if (position !== undefined) return [{ ...inTemplate(page), ...place, position }, ...carried];
  // No number is left between the two: all of them are counted anew.
  const counted = like.map((each, index) => ({
    ...each,
    position: index < at ? index : index + 1,
  }));
  return [{ ...inTemplate(page), ...place, position: at }, ...carried, ...counted];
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
