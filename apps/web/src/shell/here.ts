// The Project and Workspace the person is at, for what acts from outside a
// page: the palette, a shortcut, the New menu.

import {
  databaseOf,
  directlyIn,
  hasRepository,
  workspaceStateFacts,
  type Page,
  type PagePlace,
  type Project,
  type Workspace,
} from "@loom/contract";
import type { AnyRouter } from "@tanstack/react-router";
import { rowBesideOf } from "../databases/rows-beside.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import type { Checkout } from "./links.ts";

const projectsOf = (router: AnyRouter): Project[] | undefined =>
  router.options.context.queryClient.getQueryData(projectsQuery.queryKey);

const pagesOf = (router: AnyRouter): Page[] | undefined =>
  router.options.context.queryClient.getQueryData(pagesQuery.queryKey);

/** The Page that shows, if it is in Loom, or the row beside it that the person is in. */
export function pageIdHere(router: AnyRouter): string | null {
  const { pageId } = (router.state.matches.at(-1)?.params ?? {}) as { pageId?: string };
  if (!pageId || !openIn(router)) return null;
  return rowBesideOf(document.activeElement) ?? pageId;
}

export function pageHere(router: AnyRouter): Page | undefined {
  const id = pageIdHere(router);
  return pagesOf(router)?.find((page) => page.id === id);
}

/** The Database the person is at: its own page, or that of one of its rows. */
export function databaseIdHere(router: AnyRouter): string | null {
  const pages = pagesOf(router) ?? [];
  const page = pageHere(router);
  if (!page) return null;
  return page.database ? page.id : (databaseOf(pages, page)?.id ?? null);
}

/** What the person's page is in, by its address, or by where the Page that shows is. */
function openIn(router: AnyRouter): PagePlace | null {
  const { projectId, workspaceId, pageId } = (router.state.matches.at(-1)?.params ?? {}) as Partial<
    Checkout & { pageId: string }
  >;
  if (projectId) return { projectId, workspaceId: workspaceId ?? null, parentId: null };
  return pagesOf(router)?.find(({ id }) => id === pageId) ?? null;
}

/** The checkout the person's page belongs to; null on a page of no Project, or of one without a repository. */
export function checkoutHere(router: AnyRouter): Checkout | null {
  const open = openIn(router);
  if (!open) return null;
  const { projectId, workspaceId } = open;
  const project = projectsOf(router)?.find(({ id }) => id === projectId);
  if (project && !hasRepository(project)) return null;
  return { projectId, workspaceId };
}

export function workspaceIdHere(router: AnyRouter): string | null {
  return checkoutHere(router)?.workspaceId ?? null;
}

/** Where a new chat goes: the Workspace or Project the person is at, or else their first Project. */
export function chatPlaceHere(router: AnyRouter): Checkout | null {
  const open = openIn(router);
  if (open) return { projectId: open.projectId, workspaceId: open.workspaceId };
  const first = projectsOf(router)?.[0];
  return first ? { projectId: first.id } : null;
}

/**
 * The Project a new Workspace goes in: the one the person is at, or else their
 * first with a repository.
 */
export function projectHere(router: AnyRouter): string | null {
  return checkoutHere(router)?.projectId ?? projectsOf(router)?.find(hasRepository)?.id ?? null;
}

/**
 * Where a new Page goes: beside the Page that shows, or beside its Database when that
 * is a row, or in the Workspace the person is at; once that is closed, or anywhere
 * else, in the Project they are at, else their first. Null without any Project.
 */
export function pagePlaceHere(router: AnyRouter): PagePlace | null {
  let open = openIn(router);
  const pages = pagesOf(router) ?? [];
  // A row is made in its Database, by its own New.
  for (let home = open && databaseOf(pages, open); home; home = databaseOf(pages, home)) {
    open = home;
  }
  const projectId = open?.projectId ?? projectsOf(router)?.[0]?.id;
  if (!projectId) return null;
  const workspaces: Workspace[] | undefined = router.options.context.queryClient.getQueryData(
    workspacesQuery.queryKey,
  );
  const workspace = workspaces?.find(({ id }) => id === open?.workspaceId);
  const closed = workspace && workspaceStateFacts[workspace.state].ended;
  if (!open || closed) return directlyIn(projectId);
  return { projectId, workspaceId: open.workspaceId, parentId: open.parentId };
}
