// Loom's tab (docs/decisions/ui-and-editor.md, Tabs): dockview draws the strip
// and moves tabs; this draws one tab's face and owns its menu. A preview tab's
// title is italic, and a double-click keeps it. A pinned tab shows a pin in
// place of its close button. The menu opens on right-click or the keyboard's
// menu key (Shift+F10) on the focused tab.

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@loom/ui/components/context-menu";
import { cn } from "@loom/ui/lib/class-names";
import type { IDockviewPanel, IDockviewPanelHeaderProps } from "dockview-react";
import { Pin, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { panelParamsOf } from "./panel-kinds.ts";
import {
  closeOtherTabs,
  closeTabsToTheRight,
  hasOtherTabs,
  hasTabsToTheRight,
  keepTab,
  pinTab,
  unpinTab,
} from "./tabs.ts";

export function LoomTab({ api, containerApi, params }: IDockviewPanelHeaderProps) {
  const own = panelParamsOf(params);
  const preview = own?.preview === true;
  const pinned = own?.pinned === true;
  const face = useRef<HTMLSpanElement>(null);
  const close = useRef<HTMLSpanElement>(null);
  const panel = () => containerApi.getPanel(api.id);

  // The close mark acts before dockview's tab sees the press, so the tab isn't activated first.
  useEffect(() => {
    const mark = close.current;
    if (!mark) return;
    const press = (event: Event) => event.preventDefault();
    const click = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      api.close();
    };
    mark.addEventListener("pointerdown", press);
    mark.addEventListener("click", click);
    return () => {
      mark.removeEventListener("pointerdown", press);
      mark.removeEventListener("click", click);
    };
  }, [api, pinned]);

  // The menu key on the focused tab reaches dockview's element, not this face: hand it on.
  useEffect(() => {
    const document = face.current?.ownerDocument;
    if (!document) return;
    const onMenu = (event: MouseEvent) => {
      const tab = event.target;
      const mine = face.current;
      if (!(tab instanceof HTMLElement) || !tab.classList.contains("dv-tab")) return;
      if (!mine || !tab.contains(mine)) return;
      event.preventDefault();
      const box = tab.getBoundingClientRect();
      mine.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: box.left,
          clientY: box.bottom,
        }),
      );
    };
    document.addEventListener("contextmenu", onMenu);
    return () => document.removeEventListener("contextmenu", onMenu);
  }, []);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <span
          ref={face}
          className="flex h-full items-center gap-1.5 pr-1.5 pl-3"
          onDoubleClick={() => {
            const target = panel();
            if (target) keepTab(target);
          }}
        >
          <span className={cn("truncate", preview && "italic")}>{api.title}</span>
          {pinned ? (
            <Pin aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            // Not focusable: a control inside a tab breaks the tab pattern; Delete closes a tab.
            <span
              ref={close}
              aria-hidden
              title="Close"
              className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <X className="size-3.5" />
            </span>
          )}
        </span>
      </ContextMenuTrigger>
      <ContextMenuContent aria-label={`${api.title ?? "Tab"} menu`}>
        <TabMenuItems panel={panel()} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The tab menu's items, read from the group as it is when the menu opens. */
function TabMenuItems({ panel }: { panel: IDockviewPanel | undefined }) {
  if (!panel) return null;
  const own = panelParamsOf(panel.params);
  const pinned = own?.pinned === true;
  return (
    <>
      <ContextMenuItem onSelect={() => (pinned ? unpinTab(panel) : pinTab(panel))}>
        {pinned ? "Unpin tab" : "Pin tab"}
      </ContextMenuItem>
      {own?.preview && (
        <ContextMenuItem onSelect={() => keepTab(panel)}>Keep tab open</ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => panel.api.close()}>Close</ContextMenuItem>
      <ContextMenuItem disabled={!hasOtherTabs(panel)} onSelect={() => closeOtherTabs(panel)}>
        Close others
      </ContextMenuItem>
      <ContextMenuItem
        disabled={!hasTabsToTheRight(panel)}
        onSelect={() => closeTabsToTheRight(panel)}
      >
        Close to the right
      </ContextMenuItem>
    </>
  );
}
