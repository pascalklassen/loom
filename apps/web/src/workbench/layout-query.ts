// A Workspace's layout, kept by the server (docs/decisions/frontend-state.md):
// read through Query, written debounced. A save also lands in the cache at
// once, so coming back to the Workspace before the server answers restores
// what the person left; a refused save rolls it back. Named layouts are read
// and written through Query too.

import { workbenchLayout, type NamedLayout, type WorkbenchLayout } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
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
 * pending one first. A save the server refuses rolls the cache back and says
 * so.
 */
export function useSaveLayout(): (workspaceId: string, layout: WorkbenchLayout) => void {
  const queryClient = useQueryClient();
  const { mutateAsync } = useMutation(orpc.layout.save.mutationOptions());
  const send = useRef(mutateAsync);
  const [saver] = useState(() =>
    layoutSaver(
      queryClient,
      (input) => send.current(input),
      () => toast.error("Couldn't save the layout"),
    ),
  );

  useEffect(() => {
    send.current = mutateAsync;
  }, [mutateAsync]);

  useEffect(() => {
    const onHide = () => saver.flush();
    addEventListener("pagehide", onHide);
    return () => {
      removeEventListener("pagehide", onHide);
      saver.flush();
    };
  }, [saver]);

  return saver.save;
}

export interface LayoutSaver {
  /** Puts the layout in the cache now, and sends it once it has held still. */
  save: (workspaceId: string, layout: WorkbenchLayout) => void;
  /** Sends the pending save now, if there is one. */
  flush: () => void;
}

interface PendingSave {
  workspaceId: string;
  layout: WorkbenchLayout;
  /** The layout as the cache holds it (Query may share parts of the one before). */
  cached: unknown;
  /** What the cache held before this run of saves: what a refusal rolls back to. */
  before: WorkbenchLayout | null | undefined;
}

/**
 * The debounced layout save, apart from React. `send` saves on the server;
 * `failed` tells the person when it refuses.
 */
export function layoutSaver(
  queryClient: QueryClient,
  send: (input: { workspaceId: string; layout: WorkbenchLayout }) => Promise<unknown>,
  failed: () => void,
): LayoutSaver {
  let pending: PendingSave | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    clearTimeout(timer);
    const next = pending;
    pending = null;
    if (!next) return;
    const { workspaceId, layout, cached, before } = next;
    send({ workspaceId, layout }).catch(() => {
      const key = layoutQueryKey(workspaceId);
      // A later layout already in the cache stays; it rolls back to the same place.
      if (queryClient.getQueryData(key) === cached) {
        if (before === undefined) void queryClient.invalidateQueries({ queryKey: key });
        else queryClient.setQueryData(key, before);
      } else if (pending?.workspaceId === workspaceId && pending.before === cached) {
        pending.before = before;
      }
      failed();
    });
  };

  const save = (workspaceId: string, layout: WorkbenchLayout) => {
    if (pending && pending.workspaceId !== workspaceId) flush();
    const key = layoutQueryKey(workspaceId);
    const before = pending ? pending.before : queryClient.getQueryData<WorkbenchLayout | null>(key);
    const cached = queryClient.setQueryData(key, layout);
    pending = { workspaceId, layout, cached, before };
    clearTimeout(timer);
    timer = setTimeout(flush, layoutSaveDelayMs);
  };

  return { save, flush };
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
  const remove = useMutation({
    ...orpc.layout.deleteNamed.mutationOptions(),
    onSuccess: refresh,
    onError: (_error, { name }) => toast.error(`Couldn't delete the layout ${name}`),
  });
  return { save, remove };
}
