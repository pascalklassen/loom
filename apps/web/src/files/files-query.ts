// A checkout's files through Query: its tree, and one file's content. The
// place says which checkout: a Workspace's Worktree, or a Project's main
// checkout; nowhere has none.

import type { CheckoutRef, CodeSearchInput } from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";
import type { WorkbenchPlace } from "../workbench/place.ts";

/** The checkout the place shows, or null when nothing is chosen. */
export function checkoutOf(place: WorkbenchPlace): CheckoutRef | null {
  if (place.workspaceId) return { workspaceId: place.workspaceId };
  if (place.projectId) return { projectId: place.projectId };
  return null;
}

/** One string per checkout, for keys and Monaco's model paths. */
export function checkoutKey(checkout: CheckoutRef): string {
  return "workspaceId" in checkout
    ? `workspace/${checkout.workspaceId}`
    : `project/${checkout.projectId}`;
}

/**
 * A checkout file's model path in Monaco, which also keys its editor's status:
 * the checkout in it keeps two checkouts' copies of a file apart.
 */
export function fileModelPath(checkout: CheckoutRef, path: string): string {
  return `${checkoutKey(checkout)}/${path}`;
}

export function fileTreeKey(checkout: CheckoutRef) {
  return orpc.files.tree.queryKey({ input: { checkout } });
}

export function fileKey(checkout: CheckoutRef, path: string) {
  return orpc.files.read.queryKey({ input: { checkout, path } });
}

export function codeSearchKey(input: CodeSearchInput) {
  return orpc.files.search.queryKey({ input });
}

export function useFileTree(checkout: CheckoutRef | null) {
  return useQuery({
    ...orpc.files.tree.queryOptions({ input: { checkout: checkout ?? { projectId: "none" } } }),
    enabled: checkout !== null,
  });
}

export function useFile(checkout: CheckoutRef | null, path: string) {
  return useQuery({
    ...orpc.files.read.queryOptions({
      input: { checkout: checkout ?? { projectId: "none" }, path },
    }),
    enabled: checkout !== null,
  });
}
