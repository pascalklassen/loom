// Loom's tab, a soft pill: dockview draws the strip and moves tabs; this draws
// one tab's face and owns its menu. A preview tab's title is italic, and a
// double-click keeps it. The close mark, a middle click and Delete close it. A
// pinned tab shows a pin in place of its close mark. The menu opens on
// right-click or the keyboard's menu key (Shift+F10) on the focused tab. A dot
// marks a file with a draft, and closing it asks first. A file's tab carries its
// git status letter. The menu also does what dragging a tab does: split it off,
// join another group, move it along the strip, add it to the agent's context.

import { t } from "@loom/language";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@loom/ui/components/context-menu";
import { cn } from "@loom/ui/lib/class-names";
import type { DockviewApi, IDockviewPanel, IDockviewPanelHeaderProps } from "dockview-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Pin, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { gitBadgeWords, GitStatusBadge } from "../git/git-badge.tsx";
import { gitBadgeOf, useReadableGitStatus } from "../git/git-query.ts";
import { tabChipOf } from "../chats/context-drop.ts";
import { addToAgentContext } from "./agent-context.ts";
import { useCloseTabs } from "./close-tabs.tsx";
import {
  canSplit,
  groupOnSide,
  isFocused,
  joinGroup,
  moveTabBy,
  sides,
  splitTab,
  toggleFocus,
} from "./docking.ts";
import { capitalized } from "../words.ts";
import { copyFileLink } from "./file-link.ts";
import { panelParamsOf, showsFile } from "./panel-kinds.ts";
import { useWorkbenchPlace } from "./place.ts";
import { DraftDot, useTabDraft } from "./tab-draft.tsx";
import { keepTab, otherTabs, pinTab, tabsToTheRight, unpinTab } from "./tabs.ts";

export function LoomTab({ api, containerApi, params }: IDockviewPanelHeaderProps) {
  const own = panelParamsOf(params);
  const [title, setTitle] = useState(api.title);
  useEffect(() => {
    setTitle(api.title);
    const subscription = api.onDidTitleChange((event) => setTitle(event.title));
    return () => subscription.dispose();
  }, [api]);
  const preview = own?.preview === true;
  const pinned = own?.pinned === true;
  const { workspaceId } = useWorkbenchPlace();
  const status = useReadableGitStatus(workspaceId).data;
  // A diff tab is about the change already; its file's own tab carries the letter.
  const badge = own?.path && own.kind !== "diff" ? gitBadgeOf(status, own.path) : null;
  const face = useRef<HTMLSpanElement>(null);
  const close = useRef<HTMLSpanElement>(null);
  const panel = () => containerApi.getPanel(api.id);
  const draft = useTabDraft(face, panel, own);
  const closeTabs = useCloseTabs();

  // dockview names the tab by its title; the rest is its description, as Relay reads it:
  // "Modified · Unsaved changes".
  const description = [
    badge && capitalized(gitBadgeWords(badge)),
    draft && t("files.draft.unsaved"),
  ]
    .filter(Boolean)
    .join(" · ");
  useEffect(() => {
    const tab = face.current?.closest(".dv-tab");
    if (!tab) return;
    if (description) tab.setAttribute("aria-description", description);
    else tab.removeAttribute("aria-description");
  }, [description]);

  // The close mark acts before dockview's tab sees the press, so the tab isn't activated first.
  useEffect(() => {
    const mark = close.current;
    if (!mark) return;
    const press = (event: Event) => event.preventDefault();
    const click = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      const target = containerApi.getPanel(api.id);
      if (target) void closeTabs([target]);
    };
    mark.addEventListener("pointerdown", press);
    mark.addEventListener("click", click);
    return () => {
      mark.removeEventListener("pointerdown", press);
      mark.removeEventListener("click", click);
    };
  }, [api, containerApi, pinned, closeTabs]);

  // dockview looks for tabs that don't fit when a tab comes or the strip's width changes,
  // and this face is drawn after that, or gets wider by itself: a longer name, a letter.
  useEffect(() => {
    const observer = new ResizeObserver(() => api.group.model.header.refreshOverflow());
    observer.observe(face.current!);
    return () => observer.disconnect();
  }, [api]);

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
          title={own?.path}
          className="flex h-full items-center gap-1.5 pl-1"
          // A middle press would start the browser's own scrolling.
          onMouseDown={(event) => event.button === 1 && event.preventDefault()}
          onAuxClick={(event) => {
            const target = panel();
            if (event.button === 1 && target) void closeTabs([target]);
          }}
          onDoubleClick={() => {
            const target = panel();
            if (target) keepTab(target);
          }}
        >
          <span className={cn("truncate", preview && "italic")}>{title}</span>
          {badge && <GitStatusBadge badge={badge} />}
          {pinned ? (
            <>
              {draft && <DraftDot />}
              <Pin aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </>
          ) : (
            // Not focusable: a control inside a tab breaks the tab pattern; Delete closes a tab.
            <span
              ref={close}
              aria-hidden
              title={t("common.close")}
              className="group/close -mr-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              {/* A draft's dot stands where the close mark is, until the pointer is over it. */}
              {draft && (
                <span className="group-hover/close:hidden">
                  <DraftDot />
                </span>
              )}
              <X className={cn("size-3.5", draft && "hidden group-hover/close:block")} />
            </span>
          )}
        </span>
      </ContextMenuTrigger>
      <ContextMenuContent
        aria-label={t("workbench.menuOf", { name: api.title ?? t("workbench.tab") })}
      >
        <TabMenuItems panel={panel()} containerApi={containerApi} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The tab menu's items, read from the group as it is when the menu opens. */
function TabMenuItems({
  panel,
  containerApi,
}: {
  panel: IDockviewPanel | undefined;
  containerApi: DockviewApi;
}) {
  const closeTabs = useCloseTabs();
  const queryClient = useQueryClient();
  const router = useRouter();
  const place = useWorkbenchPlace();
  const { workspaceId } = place;
  if (!panel) return null;
  const own = panelParamsOf(panel.params);
  const chip = own ? tabChipOf(own, queryClient, workspaceId) : null;
  const others = otherTabs(panel);
  const toTheRight = tabsToTheRight(panel);
  const pinned = own?.pinned === true;
  const group = panel.group;
  const index = group.panels.indexOf(panel);
  const focused = isFocused(group);
  const joinable = sides.filter((side) => groupOnSide(containerApi, group, side));
  return (
    <>
      <ContextMenuItem onSelect={() => (pinned ? unpinTab(panel) : pinTab(panel))}>
        {t(pinned ? "workbench.unpin" : "workbench.pin")}
      </ContextMenuItem>
      {own?.preview && (
        <ContextMenuItem onSelect={() => keepTab(panel)}>{t("workbench.keep")}</ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem disabled={!canSplit(panel)} onSelect={() => splitTab(panel, "right")}>
        {t("workbench.splitRight")}
      </ContextMenuItem>
      <ContextMenuItem disabled={!canSplit(panel)} onSelect={() => splitTab(panel, "down")}>
        {t("workbench.splitDown")}
      </ContextMenuItem>
      <ContextMenuSub>
        <ContextMenuSubTrigger disabled={joinable.length === 0}>
          {t("workbench.toGroup")}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent>
          {sides.map((side) => {
            const target = groupOnSide(containerApi, group, side);
            return (
              <ContextMenuItem
                key={side}
                disabled={!target}
                onSelect={() => target && joinGroup(panel, target)}
              >
                {t(`workbench.groupAt.${side}`)}
              </ContextMenuItem>
            );
          })}
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuItem disabled={index <= 0} onSelect={() => moveTabBy(panel, -1)}>
        {t("workbench.left")}
      </ContextMenuItem>
      <ContextMenuItem
        disabled={index >= group.panels.length - 1}
        onSelect={() => moveTabBy(panel, 1)}
      >
        {t("workbench.right")}
      </ContextMenuItem>
      <ContextMenuItem
        disabled={!focused && containerApi.groups.length < 2}
        onSelect={() => toggleFocus(containerApi, group)}
      >
        {t(focused ? "workbench.leaveFocus" : "workbench.focusGroup")}
      </ContextMenuItem>
      {own?.path && showsFile(own.kind) && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() => copyFileLink(router, place, { path: own.path!, lines: null })}
          >
            {t("shell.copyLink")}
          </ContextMenuItem>
        </>
      )}
      {chip && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => addToAgentContext([chip])}>
            {t("files.addToContext")}
          </ContextMenuItem>
        </>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => void closeTabs([panel])}>
        {t("workbench.close")}
      </ContextMenuItem>
      <ContextMenuItem disabled={others.length === 0} onSelect={() => void closeTabs(others)}>
        {t("workbench.closeOthers")}
      </ContextMenuItem>
      <ContextMenuItem
        disabled={toTheRight.length === 0}
        onSelect={() => void closeTabs(toTheRight)}
      >
        {t("workbench.closeRight")}
      </ContextMenuItem>
    </>
  );
}
