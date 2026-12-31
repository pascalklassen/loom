// The workbench: Code's page, the files and changes of one checkout. The
// address names the checkout and the active tab; the layout around it is the
// checkout's own, kept by the server. The person arranges it by dragging tabs,
// groups and dividers, by menu or by keyboard. Files, Changes and Search are in
// the right sidebar, whose place a chat takes that Ask Claude opened, and a status
// line lies below the tabs. Below `md` there is no
// docking: a phone shows a list, or one file (`phone-workbench.tsx`). A touch
// screen drags nothing; menus do what drags do.

import { t } from "@loom/language";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { Button } from "@loom/ui/components/button";
import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type DockviewTheme,
} from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import { PanelRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFileTree } from "../files/files-query.ts";
import { useCheckoutReadable } from "../git/git-query.ts";
import type { CodeSearch } from "../search.ts";
import { Beside } from "../shell/beside.tsx";
import type { Checkout } from "../shell/links.ts";
import { useTouchScreen, useWideScreen } from "../shell/use-wide-screen.ts";
import { useContextOpensChat } from "./agent-context.ts";
import { leaveChat } from "./ask-claude.ts";
import { ChatBeside } from "./chat-beside.tsx";
import { ClosePrompt } from "./close-tabs.tsx";
import { CodeActions } from "./code-actions.tsx";
import { normalizeLayout, openPanel } from "./dock.ts";
import { useDockApi } from "./dock-api.ts";
import { equalizeAt } from "./docking.ts";
import {
  acceptUnhandledDrag,
  dropIntoLayout,
  keepOffOwnDrops,
  markGroupDrag,
  markTabDrag,
} from "./drops.ts";
import { GroupActions, GroupGrip } from "./group-header.tsx";
import { storedLayoutOf, useSaveLayout, useStoredLayout } from "./layout-query.ts";
import { toggleRightSidebar } from "./open-tab.ts";
import { useLinesAsked } from "./lines-asked.ts";
import { fileTabOf, panelId, panelParamsOf, tabParams } from "./panel-kinds.ts";
import { dockComponents, NothingOpen } from "./panels.tsx";
import { PhoneWorkbench } from "./phone-workbench.tsx";
import { ActiveTabContext, placeKey, WorkbenchPlaceContext, type CodePlace } from "./place.ts";
import { RightSidebar } from "./right-sidebar.tsx";
import { useRightSidebar, type SideSection } from "./right-sidebar-store.ts";
import { StatusBar } from "./status-bar.tsx";
import { LoomTab } from "./tab.tsx";
import { TabOpenerContext, type TabOpener } from "./tab-opener.ts";
import { openTabIn } from "./tabs.ts";

export function Workbench({
  projectId,
  workspaceId = null,
  tab,
  lines,
  rewritten,
  panel,
  chat,
}: Checkout & CodeSearch) {
  const place = useMemo<CodePlace>(() => ({ projectId, workspaceId }), [projectId, workspaceId]);
  const wide = useWideScreen();
  useContextOpensChat({ projectId, workspaceId });
  return (
    <WorkbenchPlaceContext value={place}>
      <ActiveTabContext value={tab}>
        <h1 className="sr-only">{t("things.code")}</h1>
        {wide ? (
          <WideWorkbench
            place={place}
            tab={tab}
            lines={lines}
            rewritten={rewritten}
            panel={panel}
            chat={chat}
          />
        ) : (
          <PhoneWorkbench
            place={place}
            tab={tab}
            lines={lines}
            rewritten={rewritten}
            panel={panel}
            chat={chat}
          />
        )}
        <ClosePrompt />
      </ActiveTabContext>
    </WorkbenchPlaceContext>
  );
}

const theme: DockviewTheme = {
  name: "loom",
  className: "dockview-theme-loom",
  // A gap between tabs shows a line where the tab would go (docs/STYLEGUIDE.md, Dragging).
  dndTabIndicator: "line",
};

function WideWorkbench({
  place,
  tab,
  lines,
  rewritten,
  panel: askedSection,
  chat,
}: {
  place: CodePlace;
  tab: string | undefined;
  /** The lines of the tab's file a link asked for (`?lines=L40-L52`). */
  lines: string | undefined;
  /** Those are only near the ones it meant, which have changed. */
  rewritten: true | undefined;
  /** The section of the right sidebar a link asked for (`?panel=changes`). */
  panel: SideSection | undefined;
  /** The chat beside the code (`?chat=`), if one shows. */
  chat: string | undefined;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [appliedKey, setAppliedKey] = useState<string | null>(null);
  // The place whose layout dockview holds. Until the new place's layout is
  // restored, the tabs go on showing the old place: else they would show
  // the new one for a moment in panels the restore then makes afresh, and a
  // press in that moment went nowhere.
  const [appliedPlace, setAppliedPlace] = useState<CodePlace | null>(null);
  const checkout = place.workspaceId
    ? { workspaceId: place.workspaceId }
    : { projectId: place.projectId };
  const stored = useStoredLayout(checkout);
  const save = useSaveLayout();
  const key = placeKey(place);
  const panelPlace = appliedKey === key || appliedPlace === null ? place : appliedPlace;
  const readme = useReadme(place, stored === null);
  // A finger scrolls and taps; it doesn't drag tabs and groups. Menus do what drags do.
  const touch = useTouchScreen();

  // What the layout's listeners need to know now, without re-subscribing.
  const current = useRef({
    key,
    checkout,
    tab,
    /** The place whose layout dockview holds. */
    applied: "",
    /** The place and tab last opened from the URL. */
    opened: "",
    /** True while a layout is restored, and until dockview has reported it. */
    applying: false,
    /** The container's size at the last layout change: a change of it is the window's, not the person's. */
    size: "",
  });
  useEffect(() => {
    current.current.key = key;
    current.current.checkout = checkout;
    current.current.tab = tab;
  });

  /**
   * Puts a tab in the URL: a new tab is a step Back can undo; a closed one is
   * replaced, and so is an address that named none.
   */
  const showTab = (next: string | undefined, replace: boolean) => {
    const { tab: shown } = current.current;
    if (next === shown) return;
    current.current.tab = next;
    const replaces = replace || shown === undefined;
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, tab: next }),
      replace: replaces,
      // The step is still the one that opened the chat, if it was.
      ...(replaces ? { state: true } : {}),
    });
  };

  // A section a link asked for shows, and leaves the address: from here on the
  // sidebar is as the person has it, after a reload too.
  useEffect(() => {
    if (!askedSection) return;
    useRightSidebar.getState().show(askedSection);
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, panel: undefined }),
      replace: true,
    });
  }, [askedSection, navigate]);

  // The place's layout, once it has loaded; then the tab the URL names.
  useEffect(() => {
    if (!api || stored === undefined) return;
    const state = current.current;
    if (state.applied !== key) {
      state.applying = true;
      try {
        restore(api, stored?.dockview);
      } finally {
        // dockview reports the restore in a microtask; what follows is the person's.
        setTimeout(() => (state.applying = false));
      }
      state.applied = key;
      setAppliedKey(key);
      setAppliedPlace(place);
    }
    // The URL names the active tab, whichever way led here: one that names none gets it.
    const active = tab ? undefined : activeTab(api);
    if (active) showTab(active, true);
    // Only when the URL's tab changes: a save that refreshes `stored` mustn't steal focus.
    const wanted = `${key}|${tab ?? ""}`;
    if (state.opened === wanted) return;
    state.opened = wanted;
    const params = tab ? tabParams(tab) : undefined;
    if (params) openPanel(api, params);
  }, [api, key, stored, tab]);

  // Its lines, once the tab is open.
  useLinesAsked(
    place,
    { tab, lines, rewritten },
    api && appliedKey === key ? (params) => openTabIn(api, { ...params, view: "source" }) : null,
  );

  // The first time, the README, once the files are known.
  useEffect(() => {
    if (!api || !readme || appliedKey !== key || tab || api.panels.length > 0) return;
    const params = fileTabOf(readme);
    showTab(panelId(params), true);
    openTabIn(api, { ...params, preview: true });
  }, [api, readme, appliedKey, key, tab]);

  // Keyboard actions reach the layout through the store while this workbench shows.
  useEffect(() => {
    if (!api) return;
    useDockApi.getState().setApi(api);
    return () => {
      if (useDockApi.getState().api === api) useDockApi.getState().setApi(null);
    };
  }, [api]);

  // The layout's own changes: the active tab goes to the URL, the layout to the server.
  useEffect(() => {
    if (!api) return;
    const state = current.current;
    const listeners = [
      // Drags carry Loom's types, so targets outside the layout (the composer) know them.
      api.onWillDragPanel(({ nativeEvent, panel }) => markTabDrag(nativeEvent, panel)),
      api.onWillDragGroup(({ nativeEvent, group }) => markGroupDrag(nativeEvent, group)),
      api.onUnhandledDragOver(acceptUnhandledDrag),
      api.onWillShowOverlay(keepOffOwnDrops),
      api.onDidActivePanelChange(({ panel }) => {
        if (state.applying) return;
        const params = panelParamsOf(panel?.params);
        if (params) showTab(panelId(params), false);
      }),
      api.onDidRemovePanel((panel) => {
        if (state.applying) return;
        const params = panelParamsOf(panel.params);
        const removed = params && panelId(params);
        // Once the move or close that removed it has finished: a moved tab is back by then.
        queueMicrotask(() => {
          if (removed && removed === state.tab && !api.getPanel(removed)) {
            showTab(activeTab(api), true);
          }
        });
      }),
      api.onDidLayoutChange(({ reasons }) => {
        const size = `${api.width}x${api.height}`;
        const resized = size !== state.size;
        state.size = size;
        // Only the person's changes are saved: not a restore, nor the window resizing it.
        if (resized && [...reasons].every((reason) => reason === "geometry")) return;
        if (state.applying || state.applied !== state.key) return;
        const layout = storedLayoutOf(api.toJSON());
        if (layout) save(state.checkout, layout);
      }),
    ];
    return () => {
      for (const listener of listeners) listener.dispose();
    };
  }, [api]);

  // Files, Changes and Search open tabs through Loom's tab rules, so a preview replaces the last one.
  const openTab: TabOpener = (params) => {
    if (api) openTabIn(api, params);
  };

  return (
    <section
      aria-label={t("things.code")}
      aria-busy={appliedKey !== key ? true : undefined}
      className="relative flex h-full min-h-0"
    >
      <CodeActions place={place} tab={tab} chatShown={chat !== undefined}>
        <RightSidebarToggle covered={chat !== undefined} />
      </CodeActions>
      <WorkbenchPlaceContext value={panelPlace}>
        <TabOpenerContext value={openTab}>
          <div className="flex min-w-0 flex-1 flex-col">
            <div
              className="min-h-0 flex-1"
              // Double-clicking a divider makes its two sides the same size.
              onDoubleClick={(event) => {
                const sash = event.target instanceof Element && event.target.closest(".dv-sash");
                if (sash instanceof HTMLElement) equalizeAt(sash);
              }}
            >
              <DockviewReact
                className="h-full"
                theme={theme}
                components={dockComponents}
                defaultTabComponent={LoomTab}
                prefixHeaderActionsComponent={GroupGrip}
                rightHeaderActionsComponent={GroupActions}
                watermarkComponent={NothingOpen}
                onReady={(event: DockviewReadyEvent) => setApi(event.api)}
                onDidDrop={(event) => {
                  if (api) dropIntoLayout(api, event);
                }}
                disableFloatingGroups
                disableDnd={touch}
                dndStrategy="html5"
              />
            </div>
            <StatusBar
              place={place}
              showChanges={() => {
                useRightSidebar.getState().show("changes");
                void leaveChat(router);
              }}
            />
          </div>
          <Beside>
            <RightSidebar covered={chat !== undefined} />
            {chat && <ChatBeside place={place} chat={chat} />}
          </Beside>
        </TabOpenerContext>
      </WorkbenchPlaceContext>
    </section>
  );
}

/** At the top bar's end while the sidebar is away, which has the way to hide it itself. */
function RightSidebarToggle({ covered }: { covered: boolean }) {
  const router = useRouter();
  const hidden = useRightSidebar((state) => state.hidden) || covered;
  if (!hidden) return null;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      data-show-right-sidebar=""
      aria-label={t("workbench.showRight")}
      onClick={() => toggleRightSidebar(router)}
    >
      <PanelRight />
    </Button>
  );
}

/** The checkout's own README, once its files are known; undefined while not `wanted`. */
function useReadme(place: CodePlace, wanted: boolean): string | undefined {
  const readable = useCheckoutReadable(place.workspaceId);
  const checkout = place.workspaceId
    ? readable
      ? { workspaceId: place.workspaceId }
      : null
    : { projectId: place.projectId };
  const paths = useFileTree(wanted ? checkout : null).data?.paths;
  return wanted ? paths?.find((path) => /^readme(\.[a-z]+)?$/i.test(path)) : undefined;
}

/** Restores a stored layout; nothing is open when there is none, or it can't be read. */
function restore(api: DockviewApi, dockview: unknown): void {
  if (dockview) {
    try {
      api.fromJSON(dockview as Parameters<DockviewApi["fromJSON"]>[0]);
      normalizeLayout(api);
      return;
    } catch (error) {
      console.warn("[workbench] the stored layout didn't open; starting with none", error);
    }
  }
  api.clear();
}

/** The tab that shows in the active group, else in the first. */
function activeTab(api: DockviewApi): string | undefined {
  const group = api.activeGroup ?? api.groups[0];
  const params = panelParamsOf(group?.activePanel?.params);
  return params && panelId(params);
}
