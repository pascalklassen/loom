// The Project and Workspace the person is at, for what acts from outside a
// page: the palette, a shortcut, the New menu.

import type { Project } from "@loom/contract";
import type { AnyRouter } from "@tanstack/react-router";
import { projectsQuery } from "../projects/projects-query.ts";
import type { Checkout } from "./links.ts";

/** The checkout the person's page belongs to; null on a page of no Project. */
export function checkoutHere(router: AnyRouter): Checkout | null {
  const params = (router.state.matches.at(-1)?.params ?? {}) as Partial<Checkout>;
  return params.projectId
    ? { projectId: params.projectId, workspaceId: params.workspaceId ?? null }
    : null;
}

export function workspaceIdHere(router: AnyRouter): string | null {
  return checkoutHere(router)?.workspaceId ?? null;
}

/** The Project something new goes in: the one the person is at, or else their first. */
export function projectHere(router: AnyRouter): string | null {
  const projects: Project[] | undefined = router.options.context.queryClient.getQueryData(
    projectsQuery.queryKey,
  );
  return checkoutHere(router)?.projectId ?? projects?.[0]?.id ?? null;
}
