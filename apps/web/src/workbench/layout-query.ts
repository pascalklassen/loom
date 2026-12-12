// A Workspace's layout, kept by the server (docs/decisions/frontend-state.md):
// read through Query, written debounced. A save also lands in the cache at
// once, so coming back to the Workspace before the server answers restores
// what the person left. Named layouts are read and written through Query too.

import { workbenchLayout, type NamedLayout, type WorkbenchLayout } from "@loom/contract";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { orpc } from "../rpc/client.ts";

/** How long the layout must hold still before it is saved. */
export const layoutSaveDelayMs = 500;

export function layoutQueryKey(workspaceId: string) {
  return orpc.layout.get.queryKey({ input: { workspaceId } });
}

/**
 * The stored layout of the Workspace, null when it has none, or undefined
 * while it loads. A Project or no place has no stored layout: null at once. A
 * layout that can't be read counts as none, so the default layout opens.
 */
export function useStoredLayout(workspaceId: string | null): WorkbenchLayout | null | undefined {
  const query = useQuery({
    ...orpc.layout.get.queryOptions({ input: { workspaceId: workspaceId ?? "" } }),
    enabled: workspaceId !== null,
    // A layout changes only through this window; another window's arrives on the next visit.
    refetchOnWindowFocus: false,
  });
  if (workspaceId === null || query.isError) return null;
  return query.data;
}

/** The layout as the server stores it, or undefined when dockview's JSON isn't one. */
export function storedLayoutOf(dockview: unknown): WorkbenchLayout | undefined {
  const parsed = workbenchLayout.safeParse({ dockview });
  return parsed.success ? parsed.data : undefined;
}

/**
 * `save(workspaceId, layout)` saves after the layout has held still for a
 * moment; a save for another Workspace, or leaving the workbench, sends the
 * pending one first.
 */
export function useSaveLayout(): (workspaceId: string, layout: WorkbenchLayout) => void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation(orpc.layout.save.mutationOptions());
  const saver = useRef<Saver>({ pending: null, timer: undefined, send: mutate });

  useEffect(() => {
    saver.current.send = mutate;
  }, [mutate]);

  useEffect(() => {
    const state = saver.current;
    const onHide = () => flush(state);
    addEventListener("pagehide", onHide);
    return () => {
      removeEventListener("pagehide", onHide);
      flush(state);
    };
  }, []);

  return (workspaceId, layout) => {
    const state = saver.current;
    if (state.pending && state.pending.workspaceId !== workspaceId) flush(state);
    queryClient.setQueryData(layoutQueryKey(workspaceId), layout);
    state.pending = { workspaceId, layout };
    clearTimeout(state.timer);
    state.timer = setTimeout(() => flush(state), layoutSaveDelayMs);
  };
}

interface Saver {
  pending: { workspaceId: string; layout: WorkbenchLayout } | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  send: (input: { workspaceId: string; layout: WorkbenchLayout }) => void;
}

/** Sends the pending save now, if there is one. */
function flush(state: Saver): void {
  clearTimeout(state.timer);
  const next = state.pending;
  state.pending = null;
  if (next) state.send(next);
}

/** The named layouts' cache key. */
export function namedLayoutsKey() {
  return orpc.layout.listNamed.queryKey();
}

/** The named layouts, by name; undefined while they load. */
export function useNamedLayouts(): NamedLayout[] | undefined {
  return useQuery(orpc.layout.listNamed.queryOptions()).data;
}

/** Saves or deletes a named layout; the list follows once the server has it. */
export function useNamedLayoutChanges() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: namedLayoutsKey() });
  const save = useMutation({ ...orpc.layout.saveNamed.mutationOptions(), onSuccess: refresh });
  const remove = useMutation({ ...orpc.layout.deleteNamed.mutationOptions(), onSuccess: refresh });
  return { save, remove };
}
