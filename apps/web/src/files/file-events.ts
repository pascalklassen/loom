// A Workspace's files, kept fresh by its watcher (plan step 8.7,
// docs/decisions/frontend-state.md, "Pushed events keep Query fresh"): file
// events from `workspace.subscribe` are applied to the checkout's queries. The
// tree takes them with `setQueryData`; a deleted file reads as deleted at
// once; a created or changed file is read again, since an event doesn't carry
// its content. After a gap in the stream, everything is read again.

import type { CheckoutRef, FileChange, FileContent } from "@loom/contract";
import { useQueryClient, type Query, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { observeLive } from "../live/live-store.ts";
import { readAgain, readAgainIfReading } from "../live/read-again.ts";
import { orpc } from "../rpc/client.ts";
import { workspaceSource } from "../workspaces/workspaces-query.ts";
import { checkoutKey, fileKey, fileTreeKey } from "./files-query.ts";

/** Applies one batch of file events to the checkout's tree and files. */
export function applyFileChanges(
  queryClient: QueryClient,
  checkout: CheckoutRef,
  changes: readonly FileChange[],
): void {
  const treeKey = fileTreeKey(checkout);
  queryClient.setQueryData(treeKey, (tree) =>
    tree ? { paths: changedPaths(tree.paths, changes) } : tree,
  );
  // A read of the tree that runs now may have started before these changes.
  readAgainIfReading(queryClient, treeKey);
  const files = fileQueries(queryClient, checkout);
  for (const change of changes) {
    if (change.kind === "deleted") {
      for (const path of files) {
        if (path !== change.path && !path.startsWith(`${change.path}/`)) continue;
        queryClient.setQueryData(fileKey(checkout, path), deleted(path));
      }
    } else if (files.has(change.path)) {
      void queryClient.invalidateQueries({ queryKey: fileKey(checkout, change.path), exact: true });
    }
  }
}

/** Reads the checkout's tree and open files again: events may have been missed. */
export function refreshCheckout(queryClient: QueryClient, checkout: CheckoutRef): void {
  readAgain(queryClient, fileTreeKey(checkout));
  void queryClient.invalidateQueries({
    queryKey: orpc.files.read.key(),
    predicate: (query) => sameCheckout(query, checkout),
  });
}

/**
 * Follows the Workspace's file events into Query while mounted. Its stream is
 * shared with whatever else reads the Workspace live.
 */
export function useFileEvents(workspaceId: string | null): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!workspaceId) return;
    const checkout: CheckoutRef = { workspaceId };
    return observeLive(workspaceSource(workspaceId), {
      // The first snapshot too: the watch may start after the tree was read.
      snapshot: () => refreshCheckout(queryClient, checkout),
      delta: (delta) => {
        if (delta.type === "files") applyFileChanges(queryClient, checkout, delta.changes);
        // Changes from before the watch was up were never told.
        if (delta.type === "watching") refreshCheckout(queryClient, checkout);
      },
    });
  }, [queryClient, workspaceId]);
}

/** The tree's paths after the changes, in git's order (by code unit). */
function changedPaths(paths: readonly string[], changes: readonly FileChange[]): string[] {
  const next = new Set(paths);
  for (const change of changes) {
    if (change.kind !== "deleted") {
      next.add(change.path);
      continue;
    }
    next.delete(change.path);
    for (const path of next) if (path.startsWith(`${change.path}/`)) next.delete(path);
  }
  return [...next].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function deleted(path: string): FileContent {
  return { path, content: null, unshown: "deleted", hash: null };
}

/** The paths of the checkout's files in the cache. */
function fileQueries(queryClient: QueryClient, checkout: CheckoutRef): Set<string> {
  const paths = new Set<string>();
  for (const query of queryClient.getQueryCache().findAll({ queryKey: orpc.files.read.key() })) {
    const input = inputOf(query);
    if (input && checkoutKey(input.checkout) === checkoutKey(checkout)) paths.add(input.path);
  }
  return paths;
}

function sameCheckout(query: Query, checkout: CheckoutRef): boolean {
  const input = inputOf(query);
  return input !== undefined && checkoutKey(input.checkout) === checkoutKey(checkout);
}

/** A file query's input, read from its key: `[path, { input }]`. */
function inputOf(query: Query): { checkout: CheckoutRef; path: string } | undefined {
  const options = query.queryKey[1] as { input?: { checkout: CheckoutRef; path: string } };
  return options?.input;
}
