// The workbench: one docked shell for the person's Projects and Workspaces. The
// URL names the place and the active tab; the layout around them is the
// Workspace's own, kept by the server. The person arranges it by dragging tabs,
// groups and dividers, or by menu, and can restore a named layout or the
// default one; drafts stay put. Below `md` there is no docking: a phone shows
// one panel at a time (`phone-workbench.tsx`). A touch screen drags nothing;
// menus do what drags do.

import { useNavigate, useParams, useRouter, useSearch } from "@tanstack/react-router";
import type { PanelParams, WorkbenchLayout } from "@loom/contract";
import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type DockviewTheme,
} from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import { useEffect, useRef, useState } from "react";
import { draftKey, useDrafts } from "../files/drafts.ts";
import type { DockablePanel } from "../search.ts";
import { useFileEvents } from "../files/file-events.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { useGitEvents } from "../git/git-events.ts";
import { ClosePrompt } from "./close-tabs.tsx";
import {
  applyDefaultLayout,
  areaShown,
  dropEmptyGroups,
  groupsOf,
  leftPanels,
  normalizeLayout,
  openInbox,
  openPanel,
  openThread,
  showPanel,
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
import { GroupActions, GroupGrip, NewTabButton } from "./group-header.tsx";
import { type LayoutCommands, useLayoutCommands } from "./layout-commands.ts";
import { LayoutMenu } from "./layout-menu.tsx";
import { storedLayoutOf, useSaveLayout, useStoredLayout } from "./layout-query.ts";
import { openTab as openTabByUrl } from "./open-tab.ts";
import { editsFile, isTab, newThread, panelId, panelParamsOf, tabParams } from "./panel-kinds.ts";
import { dockComponents, EmptyGroup } from "./panels.tsx";
import { PhoneWorkbench } from "./phone-workbench.tsx";
import { LeftRail, RightRail } from "./rails.tsx";
import { ActiveTabContext, placeKey, WorkbenchPlaceContext, type WorkbenchPlace } from "./place.ts";
import { StatusBar } from "./status-bar.tsx";
import { LoomTab } from "./tab.tsx";
import { TabOpenerContext, type TabOpener } from "./tab-opener.ts";
import { openTabIn } from "./tabs.ts";
import { TopBar, type AreaToggles, type ToggledArea } from "./top-bar.tsx";
import { useTouchScreen, useWideScreen } from "./use-wide-screen.ts";

export function Workbench() {
  const params = useParams({ strict: false }) as { projectId?: string; workspaceId?: string };
  // Read through the route's `workbenchSearch`, so a malformed value is already dropped.
  const { tab, thread, panel } = useSearch({ from: "/_workbench" });
  const place: WorkbenchPlace = {
    projectId: params.projectId ?? null,
    workspaceId: params.workspaceId ?? null,
    threadId: thread ?? null,
  };
  const wide = useWideScreen();
  // The Workspace's files follow its Worktree on disk, in the tree and in their tabs.
  useFileEvents(place.workspaceId);
  // Its git status follows the Worktree's files and index, in Changes, the tree and its tabs.
  useGitEvents(place.workspaceId);
  return (
    <WorkbenchPlaceContext value={place}>
      <ActiveTabContext value={tab}>
        {wide ? (
          <WideWorkbench place={place} tab={tab} panel={panel} />
        ) : (
          <PhoneWorkbench place={place} tab={tab} panel={panel} />
        )}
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

const allShown: Record<ToggledArea, boolean> = { left: true, bottom: true, right: true };

/** What the rails mark: the left area's panel that shows, and whether the inbox shows. */
interface RailsShown {
  left: LeftPanel | null;
  inbox: boolean;
}
const railsAtFirst: RailsShown = { left: "workspaces", inbox: false };

function WideWorkbench({
  place,
  tab,
  panel: askedPanel,
}: {
  place: WorkbenchPlace;
  tab: string | undefined;
  /** A dockable panel the URL asks to show (`?panel=inbox`). */
  panel: DockablePanel | undefined;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [shown, setShown] = useState(allShown);
  const [rails, setRails] = useState(railsAtFirst);
  /** The areas and rails, read again after the layout changed. */
  const refresh = (from: DockviewApi) => {
    setShown(areasShown(from));
    setRails(railsShown(from));
  };
  const [appliedKey, setAppliedKey] = useState<string | null>(null);
  // The place whose layout dockview holds. Until the new place's layout is
  // restored, the panels go on showing the old place: else they would show
  // the new one for a moment in panels the restore then makes afresh, and a
  // press in that moment (Allow on an approval, say) went nowhere.
  const [appliedPlace, setAppliedPlace] = useState<WorkbenchPlace | null>(null);
  const stored = useStoredLayout(place.workspaceId);
  const workspace = useWorkspace(place.workspaceId ?? "");
  // A Workspace whose agent is at work opens on its current thread.
  const currentThread =
    workspace?.sessionId && workspace.state !== "setting-up" ? workspace.sessionId : null;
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
    /** The Workspace's current thread, when its agent is at work. */
    currentThread,
    /** The place whose layout dockview holds. */
    applied: "",
    /** The place and tab last opened from the URL. */
    opened: "",
    /** The place and thread last shown from the URL. */
    threadShown: "",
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
    current.current.currentThread = currentThread;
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

  /**
   * Puts a tab in the URL: a new tab is a step Back can undo; a closed one is
   * replaced. `?thread=` follows a thread's tab, so a link to the place shows it.
   */
  const showTab = (next: string | undefined, replace: boolean) => {
    if (next === current.current.tab) return;
    current.current.tab = next;
    const thread = threadOf(next);
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({
        ...prev,
        tab: next,
        thread:
          thread ?? (next?.startsWith("thread:") ? (prev.thread as string | undefined) : undefined),
      }),
      replace,
    });
  };

  // The place's layout, once it has loaded; then the tab the URL names.
  useEffect(() => {
    if (!api || stored === undefined) return;
    const state = current.current;
    const restoredNow = state.applied !== key;
    if (restoredNow) {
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
      if (!tab) {
        // A place with nothing open shows its own page, and a Workspace whose
        // agent is at work its current thread in front of it.
        if (!activeTab(api) && place.projectId && !place.threadId) {
          openPanel(api, { kind: "overview" });
          if (state.currentThread) openThread(api, state.currentThread);
        }
        const active = activeTab(api);
        if (active) showTab(active, true);
      }
    }
    // A panel the URL asks for shows, at every place it is carried to; then the thread.
    const asked = `${key}|${askedPanel ?? ""}`;
    if (state.panelShown !== asked) {
      state.panelShown = asked;
      if (askedPanel) showPanel(api, askedPanel);
    }
    // A thread the URL names shows in its tab, which opens again if it was closed.
    const thread = `${key}|${place.threadId ?? ""}`;
    if (state.threadShown !== thread) {
      state.threadShown = thread;
      if (place.threadId) openThread(api, place.threadId);
    }
    // Only when the URL's tab changes: a save that refreshes `stored` mustn't steal focus.
    const wanted = `${key}|${tab ?? ""}`;
    if (state.opened === wanted) return;
    state.opened = wanted;
    const params = tab ? tabParams(tab) : undefined;
    if (params) openPanel(api, params);
    // A link to the place itself, naming no tab and no thread, shows its own page.
    else if (!restoredNow && !place.threadId && place.projectId) {
      openPanel(api, { kind: "overview" });
    }
  }, [api, key, stored, tab, place.threadId, askedPanel]);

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
        setRails(railsShown(api));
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

  const areas: AreaToggles = {
    shown,
    toggle: (area) => {
      if (!api) return;
      toggleArea(api, area);
      refresh(api);
    },
    // The rails show and hide the left and right areas.
    which: ["bottom"],
  };

  /** The left rail: shows a panel, or hides the area when it is the one that shows. */
  const showLeft = (panel: LeftPanel) => {
    if (!api) return;
    if (rails.left === panel) toggleArea(api, "left");
    else {
      if (groupsOf(api, "left").length === 0) toggleArea(api, "left");
      openPanel(api, { kind: panel });
    }
    refresh(api);
  };

  /** The right rail's Needs you: shows the inbox, or hides it when it shows. */
  const toggleInbox = () => {
    if (!api) return;
    const inbox = api.getPanel(panelId({ kind: "inbox" }));
    if (rails.inbox && inbox) {
      inbox.group.api.setVisible(false);
      forgetPanel();
    } else openInbox(api);
    refresh(api);
  };

  // The palette and the keyboard reach the layout menu and the area toggles through the store.
  const commands = useRef<LayoutCommands>({ restore: () => {}, toggleArea: () => {} });
  useEffect(() => {
    commands.current.restore = restoreLayout;
    commands.current.toggleArea = areas.toggle;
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
    <div className="flex h-svh flex-col overflow-hidden bg-chrome">
      <TopBar
        railed
        place={place}
        areas={areas}
        layoutMenu={
          <LayoutMenu
            current={() => (api ? storedLayoutOf(api.toJSON()) : undefined)}
            restore={restoreLayout}
          />
        }
      />
      <div className="flex min-h-0 flex-1">
        <LeftRail shown={rails.left} show={showLeft} />
        <main
          aria-label="Workbench"
          aria-busy={appliedKey !== key ? true : undefined}
          className="min-h-0 min-w-0 flex-1"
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
                leftHeaderActionsComponent={NewTabButton}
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
        </main>
        <RightRail
          inboxShown={rails.inbox}
          toggleInbox={toggleInbox}
          activeTab={tab}
          openPage={(page) => openTabByUrl(router, page)}
        />
      </div>
      <StatusBar place={place} />
      <ClosePrompt />
    </div>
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
function draftedTabs(api: DockviewApi, workspaceId: string | null): PanelParams[] {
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

/** The Session a thread tab's id names (`thread:<id>`); none for the new-thread draft. */
function threadOf(tab: string | undefined): string | undefined {
  const params = tab ? tabParams(tab) : undefined;
  return params?.kind === "thread" && params.path !== newThread ? params.path : undefined;
}

function railsShown(api: DockviewApi): RailsShown {
  const group = groupsOf(api, "left").find((candidate) => candidate.api.isVisible);
  const kind = panelParamsOf(group?.activePanel?.params)?.kind;
  const left = leftPanels.find((panel) => panel === kind) ?? null;
  const inbox = api.getPanel(panelId({ kind: "inbox" }));
  return {
    left,
    inbox: inbox !== undefined && inbox.group.api.isVisible && inbox.group.activePanel === inbox,
  };
}

function areasShown(api: DockviewApi): Record<ToggledArea, boolean> {
  return {
    left: areaShown(api, "left"),
    bottom: areaShown(api, "bottom"),
    right: areaShown(api, "right"),
  };
}
