// A Project's Workspaces in the person's order (the `workspaceOrder` setting):
// the ones it doesn't list yet (new ones) on top, newest first, then the
// listed ones in that order. Closed Workspaces leave the order for the
// Project's Closed group, closed most recently first.

import { workspaceStateFacts, type Workspace } from "@loom/contract";

/** The live Workspaces in order, and the ended ones for the Closed group. */
export function orderWorkspaces(
  workspaces: readonly Workspace[],
  order: readonly string[] = [],
): { live: Workspace[]; closed: Workspace[] } {
  const live = workspaces.filter((workspace) => !workspaceStateFacts[workspace.state].ended);
  const rank = new Map(order.map((id, index) => [id, index]));
  const unlisted = live
    .filter((workspace) => !rank.has(workspace.id))
    .toSorted((a, b) => b.createdAt - a.createdAt);
  const listed = live
    .filter((workspace) => rank.has(workspace.id))
    .toSorted((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  const closed = workspaces
    .filter((workspace) => workspaceStateFacts[workspace.state].ended)
    .toSorted((a, b) => b.updatedAt - a.updatedAt);
  return { live: [...unlisted, ...listed], closed };
}

/** The ids after moving `id` a place up (-1) or down (+1); unchanged at either end. */
export function moveId(ids: readonly string[], id: string, by: -1 | 1): string[] {
  const next = [...ids];
  const from = next.indexOf(id);
  const to = from + by;
  if (from === -1 || to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/** The ids after dropping `id` just before or after `target`. */
export function placeId(
  ids: readonly string[],
  id: string,
  target: string,
  edge: "before" | "after",
): string[] {
  if (id === target || !ids.includes(id) || !ids.includes(target)) return [...ids];
  const rest = ids.filter((candidate) => candidate !== id);
  const at = rest.indexOf(target) + (edge === "after" ? 1 : 0);
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}
