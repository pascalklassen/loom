// A tab's draft (plan phase 8, editing): a dot marks a file tab whose file
// has unsaved edits, and a screen reader hears "Unsaved changes" with the
// tab (its description, set in `tab.tsx`). dockview closes a focused tab on Delete itself; with a draft, the
// close asks first (`close-tabs.tsx`).

import type { PanelParams } from "@loom/contract";
import type { IDockviewPanel } from "dockview-react";
import { useEffect, useRef, type RefObject } from "react";
import { useDraft } from "../files/drafts.ts";
import { useCloseTabs } from "./close-tabs.tsx";
import { editsFile } from "./panel-kinds.ts";
import { useWorkbenchPlace } from "./place.ts";

/**
 * Whether the tab's file has a draft; looks after Delete. The tab says it in
 * its description, beside its git status (`tab.tsx`).
 */
export function useTabDraft(
  face: RefObject<HTMLElement | null>,
  panel: () => IDockviewPanel | undefined,
  params: PanelParams | undefined,
): boolean {
  const { workspaceId } = useWorkbenchPlace();
  const path = params && editsFile(params.kind) ? params.path : undefined;
  const draft = useDraft(workspaceId, path) !== undefined;
  const closeTabs = useCloseTabs();
  // The tab's panel as the key listener needs it now, without subscribing again on each render.
  const latest = useRef(panel);
  useEffect(() => {
    latest.current = panel;
  });

  // Before dockview's own listener on the strip: a tab with a draft asks instead.
  useEffect(() => {
    const document = face.current?.ownerDocument;
    if (!document || !draft) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      const tab = event.target;
      const mine = face.current;
      if (!(tab instanceof HTMLElement) || !tab.classList.contains("dv-tab")) return;
      if (!mine || !tab.contains(mine)) return;
      const target = latest.current();
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      void closeTabs([target]);
    };
    document.addEventListener("keydown", onKey, { capture: true });
    return () => document.removeEventListener("keydown", onKey, { capture: true });
  }, [face, draft, closeTabs]);

  return draft;
}

/** The mark of a draft, where the close mark is until the pointer is over it. */
export function DraftDot() {
  return <span aria-hidden data-draft-dot className="size-2 shrink-0 rounded-full bg-strong" />;
}
