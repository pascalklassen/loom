// The layout of a checkout's code, kept by the server: read through Query,
// written debounced. A save also lands in the cache at once, so coming back to
// the checkout before the server answers restores what the person left; a
// refused save rolls it back.

import { workbenchLayout, type CheckoutRef, type WorkbenchLayout } from "@loom/contract";
import { t } from "@loom/language";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { sayWithReason } from "../failure.ts";
import { checkoutKey } from "../files/files-query.ts";
import { orpc } from "../rpc/client.ts";

/** How long the layout must hold still before it is saved. */
export const layoutSaveDelayMs = 500;

export function layoutQueryKey(checkout: CheckoutRef) {
  return orpc.layout.get.queryKey({ input: { checkout } });
}

/**
 * The checkout's stored layout, null when it has none, or undefined while it
 * loads. A layout that can't be read counts as none.
 */
export function useStoredLayout(checkout: CheckoutRef): WorkbenchLayout | null | undefined {
  const query = useQuery({
    ...orpc.layout.get.queryOptions({ input: { checkout } }),
    // A layout changes only through this window; another window's arrives on the next visit.
    refetchOnWindowFocus: false,
  });
  return query.isError ? null : query.data;
}

/** The layout as the server stores it, or undefined when dockview's JSON isn't one. */
export function storedLayoutOf(dockview: unknown): WorkbenchLayout | undefined {
  const parsed = workbenchLayout.safeParse({ dockview });
  return parsed.success ? parsed.data : undefined;
}

/**
 * `save(checkout, layout)` saves after the layout has held still for a
 * moment; a save for another checkout, or leaving the workbench, sends the
 * pending one first. A save the server refuses rolls the cache back and says
 * so.
 */
export function useSaveLayout(): (checkout: CheckoutRef, layout: WorkbenchLayout) => void {
  const queryClient = useQueryClient();
  const { mutateAsync } = useMutation(orpc.layout.save.mutationOptions());
  const send = useRef(mutateAsync);
  const [saver] = useState(() =>
    layoutSaver(
      queryClient,
      (input) => send.current(input),
      (error: unknown) => sayWithReason(t("workbench.layoutFailed"), error),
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
  save: (checkout: CheckoutRef, layout: WorkbenchLayout) => void;
  /** Sends the pending save now, if there is one. */
  flush: () => void;
}

interface PendingSave {
  checkout: CheckoutRef;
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
  send: (input: { checkout: CheckoutRef; layout: WorkbenchLayout }) => Promise<unknown>,
  failed: (error: unknown) => void,
): LayoutSaver {
  let pending: PendingSave | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    clearTimeout(timer);
    const next = pending;
    pending = null;
    if (!next) return;
    const { checkout, layout, cached, before } = next;
    send({ checkout, layout }).catch((error: unknown) => {
      const key = layoutQueryKey(checkout);
      // A later layout already in the cache stays; it rolls back to the same place.
      if (queryClient.getQueryData(key) === cached) {
        if (before === undefined) void queryClient.invalidateQueries({ queryKey: key });
        else queryClient.setQueryData(key, before);
      } else if (pending && sameCheckout(pending.checkout, checkout) && pending.before === cached) {
        pending.before = before;
      }
      failed(error);
    });
  };

  const save = (checkout: CheckoutRef, layout: WorkbenchLayout) => {
    if (pending && !sameCheckout(pending.checkout, checkout)) flush();
    const key = layoutQueryKey(checkout);
    const before = pending ? pending.before : queryClient.getQueryData<WorkbenchLayout | null>(key);
    const cached = queryClient.setQueryData(key, layout);
    pending = { checkout, layout, cached, before };
    clearTimeout(timer);
    timer = setTimeout(flush, layoutSaveDelayMs);
  };

  return { save, flush };
}

function sameCheckout(a: CheckoutRef, b: CheckoutRef): boolean {
  return checkoutKey(a) === checkoutKey(b);
}
