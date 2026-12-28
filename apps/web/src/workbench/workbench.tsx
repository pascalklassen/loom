// The workbench: Code's page, the files and changes of one checkout. The
// address names the checkout and the active tab; the layout around them is the
// Workspace's own, kept by the server. The person arranges it by dragging tabs,
// groups and dividers, or by menu, and can restore a named layout or the
// default one; drafts stay put. Below `md` there is no docking: a phone shows
// one panel at a time (`phone-workbench.tsx`). A touch screen drags nothing;
// menus do what drags do.

import { useNavigate } from "@tanstack/react-router";
import type { WorkbenchLayout } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type DockviewTheme,
} from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import { Files, GitBranch, PanelBottom } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { draftKey, useDrafts } from "../files/drafts.ts";
import type { CodeSearch } from "../search.ts";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { useTouchScreen, useWideScreen } from "../shell/use-wide-screen.ts";
import { useContextOpensChat } from "./agent-context.ts";
import { ClosePrompt } from "./close-tabs.tsx";
import {
  applyDefaultLayout,
  areaShown,
  dropEmptyGroups,
  groupsOf,
  leftPanels,
  normalizeLayout,
  openPanel,
  toggleArea,
  type LeftPanel,
} from "./dock.ts";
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
import { type LayoutCommands, type ToggledArea, useLayoutCommands } from "./layout-commands.ts";
import { LayoutMenu } from "./layout-menu.tsx";
import { storedLayoutOf, useSaveLayout, useStoredLayout } from "./layout-query.ts";
import {
  editsFile,
  isTab,
  panelId,
  panelParamsOf,
  tabParams,
  type CodeParams,
} from "./panel-kinds.ts";
import { dockComponents, EmptyGroup } from "./panels.tsx";
import { PhoneWorkbench } from "./phone-workbench.tsx";
import { ActiveTabContext, placeKey, WorkbenchPlaceContext, type WorkbenchPlace } from "./place.ts";
import { StatusBar } from "./status-bar.tsx";
import { LoomTab } from "./tab.tsx";
import { TabOpenerContext, type TabOpener } from "./tab-opener.ts";
import { openTabIn } from "./tabs.ts";

export function Workbench({
  projectId,
  workspaceId = null,
  tab,
  panel,
}: {
  projectId: string;
  /** The Workspace whose Worktree it shows; without one, the Project's main checkout. */
  workspaceId?: string | null;
} & CodeSearch) {
  const place = useMemo<WorkbenchPlace>(
    () => ({ projectId, workspaceId }),
    [projectId, workspaceId],
  );
  const wide = useWideScreen();
  useContextOpensChat({ projectId, workspaceId });
  return (
    <WorkbenchPlaceContext value={place}>
      <ActiveTabContext value={tab}>
        <h1 className="sr-only">Code</h1>
        {wide ? (
          <WideWorkbench place={place} tab={tab} panel={panel} />
        ) : (
          <PhoneWorkbench tab={tab} panel={panel} />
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

/** What the top bar's toggles say: the panel the left area shows, and whether the bottom area does. */
interface AreasShown {
  left: LeftPanel | null;
  bottom: boolean;
}

function WideWorkbench({
  place,
  tab,
  panel: askedPanel,
}: {
  place: WorkbenchPlace;
  tab: string | undefined;
  /** The left area's panel the URL asks to show (`?panel=changes`). */
  panel: LeftPanel | undefined;
}) {
  const navigate = useNavigate();
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [shown, setShown] = useState<AreasShown>({ left: "files", bottom: true });
  /** The areas, read again after the layout changed. */
  const refresh = (from: DockviewApi) => setShown(areasShown(from));
  const [appliedKey, setAppliedKey] = useState<string | null>(null);
  // The place whose layout dockview holds. Until the new place's layout is
  // restored, the panels go on showing the old place: else they would show
  // the new one for a moment in panels the restore then makes afresh, and a
  // press in that moment went nowhere.
  const [appliedPlace, setAppliedPlace] = useState<WorkbenchPlace | null>(null);
  const stored = useStoredLayout(place.workspaceId);
  const save = useSaveLayout();
  const key = placeKey(place);
  const panelPlace = appliedKey === key || appliedPlace === null ? place : appliedPlace;
  // A finger scrolls and taps; it doesn't drag tabs and groups. Menus do what drags do.
  const touch = useTouchScreen();

  // What the layout's listeners need to know now, without re-subscribing.
  const current = useRef({
    key,
    workspaceId: place.workspaceId,
    tab,
    panel: askedPanel,
    /** The place whose layout dockview holds. */
    applied: "",
    /** The place and tab last opened from the URL. */
    opened: "",
    /** The place and panel last shown from the URL. */
    panelShown: "",
    /** True while a layout is restored, and until dockview has reported it. */
    applying: false,
    /** The container's size at the last layout change: a change of it is the window's, not the person's. */
    size: "",
  });
  useEffect(() => {
    current.current.key = key;
    current.current.workspaceId = place.workspaceId;
    current.current.tab = tab;
    current.current.panel = askedPanel;
  });

  /** Takes a closed panel out of the URL, so a reload doesn't bring it back. */
  const forgetPanel = () => {
    if (!current.current.panel) return;
    current.current.panel = undefined;
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, panel: undefined }),
      replace: true,
    });
  };

  /** Puts a tab in the URL: a new tab is a step Back can undo; a closed one is replaced. */
  const showTab = (next: string | undefined, replace: boolean) => {
    if (next === current.current.tab) return;
    current.current.tab = next;
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, tab: next }),
      replace,
    });
  };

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
      refresh(api);
      // The URL names the active tab: a restored one that it doesn't name takes its place.
      const active = tab ? undefined : activeTab(api);
      if (active) showTab(active, true);
    }
    // A panel the URL asks for shows, at every place it is carried to.
    const asked = `${key}|${askedPanel ?? ""}`;
    if (state.panelShown !== asked) {
      state.panelShown = asked;
      if (askedPanel) openPanel(api, { kind: askedPanel });
    }
    // Only when the URL's tab changes: a save that refreshes `stored` mustn't steal focus.
    const wanted = `${key}|${tab ?? ""}`;
    if (state.opened === wanted) return;
    state.opened = wanted;
    const params = tab ? tabParams(tab) : undefined;
    if (params) openPanel(api, params);
  }, [api, key, stored, tab, askedPanel]);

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
        refresh(api);
        if (state.applying) return;
        const params = panelParamsOf(panel?.params);
        if (params && isTab(params.kind)) showTab(panelId(params), false);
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
          if (removed && removed === state.panel && !api.getPanel(removed)) forgetPanel();
          dropEmptyGroups(api);
        });
      }),
      api.onDidLayoutChange(({ reasons }) => {
        refresh(api);
        const size = `${api.width}x${api.height}`;
        const resized = size !== state.size;
        state.size = size;
        // Only the person's changes are saved: not a restore, nor the window resizing it.
        if (resized && [...reasons].every((reason) => reason === "geometry")) return;
        if (state.applying || state.applied !== state.key || !state.workspaceId) return;
        const layout = storedLayoutOf(api.toJSON());
        if (layout) save(state.workspaceId, layout);
      }),
    ];
    return () => {
      for (const listener of listeners) listener.dispose();
    };
  }, [api]);

  /**
   * Restores a named layout, or the default one (null), on the place shown.
   * The restore itself isn't saved back as the person's change (`applying`);
   * the result is saved once, as this Workspace's layout. A tab with a draft
   * stays open, so restoring never hides unsaved work.
   */
  const restoreLayout = (layout: WorkbenchLayout | null) => {
    if (!api) return;
    const state = current.current;
    const drafted = draftedTabs(api, state.workspaceId);
    state.applying = true;
    try {
      restore(api, layout?.dockview);
      for (const params of drafted) openPanel(api, params);
    } finally {
      setTimeout(() => (state.applying = false));
    }
    refresh(api);
    showTab(activeTab(api), true);
    if (state.panel && !api.getPanel(state.panel)) forgetPanel();
    const kept = storedLayoutOf(api.toJSON());
    if (state.workspaceId && kept) save(state.workspaceId, kept);
  };

  // Panels open tabs through Loom's tab rules, so a preview replaces the last one.
  const openTab: TabOpener = (params) => {
    if (api) openTabIn(api, params);
  };

  /** Shows a panel of the left area, or hides the area when it is the one that shows. */
  const showLeft = (panel: LeftPanel) => {
    if (!api) return;
    if (shown.left === panel) {
      toggleArea(api, "left");
      forgetPanel();
    } else {
      if (groupsOf(api, "left").length === 0) toggleArea(api, "left");
      openPanel(api, { kind: panel });
    }
    refresh(api);
  };

  const toggle = (area: ToggledArea) => {
    if (!api) return;
    toggleArea(api, area);
    refresh(api);
  };

  // The palette and the keyboard reach the layout menu and the area toggles through the store.
  const commands = useRef<LayoutCommands>({ restore: () => {}, toggleArea: () => {} });
  useEffect(() => {
    commands.current.restore = restoreLayout;
    commands.current.toggleArea = toggle;
  });
  useEffect(() => {
    const own = commands.current;
    const mine: LayoutCommands = {
      restore: (layout) => own.restore(layout),
      toggleArea: (area) => own.toggleArea(area),
    };
    useLayoutCommands.getState().setCommands(mine);
    return () => {
      if (useLayoutCommands.getState().commands === mine) {
        useLayoutCommands.getState().setCommands(null);
      }
    };
  }, []);

  return (
    <section
      aria-label="Code"
      aria-busy={appliedKey !== key ? true : undefined}
      className="flex h-full min-h-0 flex-col bg-chrome"
    >
      <TopBarEnd>
        <div role="group" aria-label="Areas" className="flex items-center">
          <AreaToggle on={shown.left === "files"} label="Files" toggle={() => showLeft("files")}>
            <Files />
          </AreaToggle>
          <AreaToggle
            on={shown.left === "changes"}
            label="Changes"
            toggle={() => showLeft("changes")}
          >
            <GitBranch />
          </AreaToggle>
          <AreaToggle on={shown.bottom} label="Bottom area" toggle={() => toggle("bottom")}>
            <PanelBottom />
          </AreaToggle>
        </div>
        <LayoutMenu
          current={() => (api ? storedLayoutOf(api.toJSON()) : undefined)}
          restore={restoreLayout}
        />
      </TopBarEnd>
      <div
        className="min-h-0 flex-1"
        // Double-clicking a divider makes its two sides the same size.
        onDoubleClick={(event) => {
          const sash = event.target instanceof Element && event.target.closest(".dv-sash");
          if (sash instanceof HTMLElement) equalizeAt(sash);
        }}
      >
        <WorkbenchPlaceContext value={panelPlace}>
          <TabOpenerContext value={openTab}>
            <DockviewReact
              className="h-full"
              theme={theme}
              components={dockComponents}
              defaultTabComponent={LoomTab}
              prefixHeaderActionsComponent={GroupGrip}
              rightHeaderActionsComponent={GroupActions}
              watermarkComponent={EmptyGroup}
              onReady={(event: DockviewReadyEvent) => setApi(event.api)}
              onDidDrop={(event) => {
                if (api) dropIntoLayout(api, event);
              }}
              closeEmptyGroups={false}
              disableFloatingGroups
              disableDnd={touch}
              dndStrategy="html5"
            />
          </TabOpenerContext>
        </WorkbenchPlaceContext>
      </div>
      <StatusBar place={place} />
    </section>
  );
}

function AreaToggle({
  on,
  label,
  toggle,
  children,
}: {
  on: boolean;
  label: string;
  toggle: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="toggle"
      size="icon-thumb"
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={toggle}
    >
      {children}
    </Button>
  );
}

/** A stored layout, or the default when there is none or it can't be read. */
function restore(api: DockviewApi, dockview: unknown): void {
  if (dockview) {
    try {
      api.fromJSON(dockview as Parameters<DockviewApi["fromJSON"]>[0]);
      normalizeLayout(api);
      return;
    } catch (error) {
      console.warn("[workbench] the stored layout didn't open; using the default", error);
    }
  }
  applyDefaultLayout(api);
}

/** The file tabs with a draft in this Workspace, kept open across a restore. */
function draftedTabs(api: DockviewApi, workspaceId: string | null): CodeParams[] {
  if (!workspaceId) return [];
  const drafts = useDrafts.getState().drafts;
  return api.panels.flatMap((panel) => {
    const params = panelParamsOf(panel.params);
    if (!params?.path || !editsFile(params.kind) || !drafts[draftKey(workspaceId, params.path)]) {
      return [];
    }
    return [{ kind: params.kind, path: params.path, ...(params.pinned ? { pinned: true } : {}) }];
  });
}

/** The tab the main area shows: its active group's tab, else its first group's. */
function activeTab(api: DockviewApi): string | undefined {
  const groups = groupsOf(api, "main");
  const group = groups.find((candidate) => candidate === api.activeGroup) ?? groups[0];
  const params = panelParamsOf(group?.activePanel?.params);
  return params && isTab(params.kind) ? panelId(params) : undefined;
}

function areasShown(api: DockviewApi): AreasShown {
  const group = groupsOf(api, "left").find((candidate) => candidate.api.isVisible);
  const kind = panelParamsOf(group?.activePanel?.params)?.kind;
  return {
    left: leftPanels.find((panel) => panel === kind) ?? null,
    bottom: areaShown(api, "bottom"),
  };
}
