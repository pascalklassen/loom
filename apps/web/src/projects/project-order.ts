// Projects in the person's order (the `projectOrder` setting): the ids it
// lists first, in that order, then every other Project, oldest first as the
// server sends them. Ids of removed Projects are skipped.

import type { Project } from "@loom/contract";
import { moveId } from "../workspaces/workspace-order.ts";

export function orderProjects(projects: readonly Project[], order: readonly string[]): Project[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  const listed = projects
    .filter((project) => rank.has(project.id))
    .toSorted((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  // Sorted here too: one back from the Trash comes in at the list's end.
  const rest = projects
    .filter((project) => !rank.has(project.id))
    .toSorted((a, b) => a.addedAt - b.addedAt || (a.id < b.id ? -1 : 1));
  return [...listed, ...rest];
}

/** The ids after moving one Project a place up (-1) or down (+1). */
export function moveProject(ordered: readonly Project[], id: string, by: -1 | 1): string[] {
  return moveId(
    ordered.map((project) => project.id),
    id,
    by,
  );
}
