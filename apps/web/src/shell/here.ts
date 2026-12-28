// The Project and Workspace the person is at, for what acts from outside a
// page: the palette, a shortcut, the New menu.

import { hasRepository, type Project } from "@loom/contract";
import type { AnyRouter } from "@tanstack/react-router";
import { projectsQuery } from "../projects/projects-query.ts";
import type { Checkout } from "./links.ts";

const projectsOf = (router: AnyRouter): Project[] | undefined =>
  router.options.context.queryClient.getQueryData(projectsQuery.queryKey);

/** The checkout the person's page belongs to; null on a page of no Project, or of one without a repository. */
export function checkoutHere(router: AnyRouter): Checkout | null {
  const { projectId, workspaceId } = (router.state.matches.at(-1)?.params ??
    {}) as Partial<Checkout>;
  if (!projectId) return null;
  const project = projectsOf(router)?.find(({ id }) => id === projectId);
  if (project && !hasRepository(project)) return null;
  return { projectId, workspaceId: workspaceId ?? null };
}

export function workspaceIdHere(router: AnyRouter): string | null {
  return checkoutHere(router)?.workspaceId ?? null;
}

/**
 * The Project a new chat or Workspace goes in: the one the person is at, or
 * else their first with a repository.
 */
export function projectHere(router: AnyRouter): string | null {
  return checkoutHere(router)?.projectId ?? projectsOf(router)?.find(hasRepository)?.id ?? null;
}
