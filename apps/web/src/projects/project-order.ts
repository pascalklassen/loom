// Projects in the person's order (the `projectOrder` setting): the ids it
// lists first, in that order, then every other Project as the server sends
// them, oldest first. Ids of removed Projects are skipped.

import type { Project } from "@loom/contract";

export function orderProjects(projects: readonly Project[], order: readonly string[]): Project[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  const listed = projects
    .filter((project) => rank.has(project.id))
    .toSorted((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return [...listed, ...projects.filter((project) => !rank.has(project.id))];
}

/** The ids after moving one Project a place up (-1) or down (+1). */
export function moveProject(ordered: readonly Project[], id: string, by: -1 | 1): string[] {
  const ids = ordered.map((project) => project.id);
  const from = ids.indexOf(id);
  const to = from + by;
  if (from === -1 || to < 0 || to >= ids.length) return ids;
  [ids[from], ids[to]] = [ids[to]!, ids[from]!];
  return ids;
}
