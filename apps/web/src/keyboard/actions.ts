// Every app action with a default shortcut or a palette entry: one typed list,
// dispatched by the keyboard router and listed by the palette and Settings.
// The `keybindings` setting overrides shortcuts by `id`. Relay's chords are
// the defaults, and every drag in the workbench has an action here that does
// the same (docs/STYLEGUIDE.md, Dragging).

import { t } from "@loom/language";
import type { Appearance } from "@loom/contract";
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import { chipOfPath } from "../chats/context-chips.ts";
import { tabChipOf } from "../chats/context-drop.ts";
import { loomStarts } from "../databases/new-database.tsx";
import { askToImport } from "../import/import-store.ts";
import { rowBy, stepRow } from "../databases/rows-beside.ts";
import { goBack, mayGoBack } from "../databases/ways-back.ts";
import { focusedTreeFile } from "../files/focused-tree-file.ts";
import { activeFile, saveDraft } from "../files/save-file.ts";
import { lastChatLink } from "../chats/last-chat.ts";
import type { createAppRouter } from "../router.ts";
import { useForward } from "../shell/forward.ts";
import {
  chatPlaceHere,
  checkoutHere,
  databaseIdHere,
  pageHere,
  pageIdHere,
  pagePlaceHere,
  projectHere,
  workspaceIdHere,
} from "../shell/here.ts";
import { newChatLink, settingsLink } from "../shell/links.ts";
import { useNew } from "../shell/new-store.ts";
import { focusSidebar, toggleSidebar } from "../shell/sidebar-store.ts";
import { focusedRowOrder } from "../shell/tree-store.ts";
import {
  closeTabs as closeWindowTabs,
  openNewTab,
  placeTab,
  reopenTab,
  showTabBy as showWindowTabBy,
  useWindowTabs,
} from "../shell/window-tabs.ts";
import { stepped } from "../databases/use-drag-order.tsx";
import { findHere } from "../find/find-here.ts";
import { duplicateHere, whyNoDuplicate } from "../pages/copies.ts";
import { askWhereTo } from "../pages/move-page-store.ts";
import { newPage } from "../pages/pages-query.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { printPage } from "../print/print-store.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { openQuickNote } from "../quick-note/quick-note-store.ts";
import { saveSettings } from "../settings/save-settings.ts";
import { addToAgentContext } from "../workbench/agent-context.ts";
import { closeTabs } from "../workbench/close-tabs.tsx";
import { useDockApi } from "../workbench/dock-api.ts";
import {
  canMoveTabToGroup,
  canSplit,
  equalizeAround,
  focusGroupBy,
  groupOnSide,
  isFocused,
  joinGroup,
  joinNeighbour,
  leaveFocus,
  moveGroup,
  moveTabBy,
  moveTabToGroupBy,
  openToTheSide,
  resizeGroup,
  resizeStep,
  showTabBy,
  sides,
  splitTab,
  toggleFocus,
  type Side,
} from "../workbench/docking.ts";
import { askClaude } from "../workbench/ask-claude.ts";
import { openSectionHere, toggleRightSidebar } from "../workbench/open-tab.ts";
import { fileTabOf, panelParamsOf } from "../workbench/panel-kinds.ts";
import {
  isPinned,
  keepTab,
  otherTabs,
  pinTab,
  tabsToTheRight,
  unpinTab,
} from "../workbench/tabs.ts";
import { isTextField, type Chord } from "./chords.ts";
import type { Platform } from "./platform.ts";
import { workspaceCommands } from "./workspace-commands.ts";

export interface ActionContext {
  router: ReturnType<typeof createAppRouter>;
}

/** The palette's headings, in its order. */
export const actionGroups = [
  "Go",
  "Code",
  "Tabs",
  "Groups",
  "New",
  "Workspaces",
  "Appearance",
] as const;
export type ActionGroup = (typeof actionGroups)[number];

export interface Action {
  id: string;
  title: () => string;
  /** The palette's heading for it, or null to keep it out of the palette. */
  group: ActionGroup | null;
  /** What else finds it in Search. */
  keywords?: () => string;
  shortcuts: Record<Platform, Chord[]>;
  /**
   * When the keyboard router hears it: before any component (`capture`, the
   * default), or only once nothing on the page took the key (`bubble`), so a
   * dialog, a menu or an editor widget keeps its own Esc.
   */
  phase?: "capture" | "bubble";
  /** Hidden from the palette and ignored by the keyboard while false. */
  available?: (context: ActionContext) => boolean;
  /**
   * Why it can't run now, in words, while it can't: the palette lists it
   * disabled with them (a Workspace action the lifecycle withholds).
   */
  withheld?: (context: ActionContext) => string | null;
  run: (context: ActionContext) => void;
}

/**
 * Chords kept for actions that come later (Relay's Note and Preview): no
 * default may take them (tested).
 */
export const reservedChords: readonly Chord[] = ["Alt+N", "Alt+P"];

const inCode = ({ router }: ActionContext) =>
  router.state.matches.at(-1)?.routeId.endsWith("/code") ?? false;
const atCheckout = ({ router }: ActionContext) => checkoutHere(router) !== null;

const windowTabs = () => useWindowTabs.getState().tabs.length;
/** In front of which tab the one that shows goes, a step on or back; undefined at the end. */
function windowTabBefore(by: 1 | -1): string | null | undefined {
  const { tabs, shown } = useWindowTabs.getState();
  return stepped(
    tabs.map(({ id }) => id),
    shown,
    by,
  );
}

/** The same chords on every platform; `Mod` already adapts. */
function everywhere(...chords: Chord[]): Record<Platform, Chord[]> {
  return { mac: chords, windows: chords, linux: chords };
}

const show =
  (appearance: Appearance) =>
  ({ router }: ActionContext) =>
    saveSettings(router.options.context.queryClient, { appearance });

// The workbench's layout, while a wide one shows (a phone docks nothing).
const dock = (): DockviewApi | null => useDockApi.getState().api;
const docked = () => dock() !== null;

/** The group the keyboard is in, and its shown tab. */
function activeTab(): {
  api: DockviewApi;
  group: DockviewGroupPanel;
  panel: IDockviewPanel;
} | null {
  const api = dock();
  const group = api?.activeGroup;
  const panel = group?.activePanel;
  if (!api || !group || !panel) return null;
  return { api, group, panel };
}

/** An action on the shown tab of the group the keyboard is in. */
function onTab(
  run: (
    tab: { api: DockviewApi; group: DockviewGroupPanel; panel: IDockviewPanel },
    context: ActionContext,
  ) => void,
  can: (tab: {
    api: DockviewApi;
    group: DockviewGroupPanel;
    panel: IDockviewPanel;
  }) => boolean = () => true,
): Pick<Action, "available" | "run"> {
  return {
    available: () => {
      const tab = activeTab();
      return tab !== null && can(tab);
    },
    run: (context) => {
      const tab = activeTab();
      if (tab && can(tab)) run(tab, context);
    },
  };
}

/** The group the keyboard is in. */
function activeGroup(): { api: DockviewApi; group: DockviewGroupPanel } | null {
  const api = dock();
  const group = api?.activeGroup;
  return api && group ? { api, group } : null;
}

/** An action on the group the keyboard is in. */
function onGroup(
  run: (api: DockviewApi, group: DockviewGroupPanel) => void,
  can: (api: DockviewApi, group: DockviewGroupPanel) => boolean = () => true,
): Pick<Action, "available" | "run"> {
  return {
    available: () => {
      const found = activeGroup();
      return found !== null && can(found.api, found.group);
    },
    run: () => {
      const found = activeGroup();
      if (found && can(found.api, found.group)) run(found.api, found.group);
    },
  };
}

/** Closes tabs as the tab menu does: a draft asks first. */
const close = (router: ActionContext["router"], panels: readonly IDockviewPanel[]) =>
  void closeTabs(panels, workspaceIdHere(router), router.options.context.queryClient);

/** The drags onto a neighbouring group, one action per side. */
function bySide(side: Side): Action[] {
  const free = (api: DockviewApi, group: DockviewGroupPanel) =>
    groupOnSide(api, group, side) !== undefined;
  return [
    {
      id: `tab.toGroup.${side}`,
      title: () => t(`actions.titles.tabToGroup.${side}`),
      group: "Tabs",
      keywords: () => t("actions.keywords.tabToGroup"),
      shortcuts: everywhere(),
      ...onTab(
        ({ api, group, panel }) => {
          const target = groupOnSide(api, group, side);
          if (target) joinGroup(panel, target);
        },
        ({ api, group }) => free(api, group),
      ),
    },
    {
      id: `group.move.${side}`,
      title: () => t(`actions.titles.groupMove.${side}`),
      group: "Groups",
      keywords: () => t("actions.keywords.groupMove"),
      shortcuts: everywhere(),
      ...onGroup((api, group) => moveGroup(api, group, side), free),
    },
    {
      id: `group.join.${side}`,
      title: () => t(`actions.titles.groupJoin.${side}`),
      group: "Groups",
      keywords: () => t("actions.keywords.groupJoin"),
      shortcuts: everywhere(),
      ...onGroup((api, group) => joinNeighbour(api, group, side), free),
    },
  ];
}

const resizeNames = {
  wider: "groupWider",
  narrower: "groupNarrower",
  taller: "groupTaller",
  shorter: "groupShorter",
} as const;

/** Resizing a group from the keyboard, as dragging its divider does. */
function resize(
  to: "wider" | "narrower" | "taller" | "shorter",
  along: "width" | "height",
  by: number,
): Action {
  const name = resizeNames[to];
  return {
    id: `group.${to}`,
    title: () => t(`actions.titles.${name}`),
    group: "Groups",
    keywords: () => t(`actions.keywords.${name}`),
    shortcuts: everywhere(),
    ...onGroup(
      (_api, group) => resizeGroup(group, along, by),
      (api, group) => !isFocused(group) && api.groups.length > 1,
    ),
  };
}

export const actions: readonly Action[] = [
  {
    id: "palette.toggle",
    title: () => t("actions.titles.paletteToggle"),
    group: null,
    shortcuts: everywhere("Mod+K"),
    run: () => usePaletteStore.getState().toggle(),
  },
  {
    id: "find.open",
    title: () => t("actions.titles.findOpen"),
    // It is in the "…" of a Page and of a chat.
    group: null,
    shortcuts: everywhere("Mod+F"),
    // The code editor has its own, and keeps the keys.
    available: () => findHere() !== null,
    run: () => findHere()?.open(),
  },
  {
    id: "go.settings",
    title: () => t("actions.titles.goSettings"),
    // Listed as a place; this entry gives the place its shortcut.
    group: null,
    shortcuts: everywhere("Mod+Comma"),
    run: ({ router }) => void router.navigate(settingsLink),
  },
  {
    id: "file.save",
    title: () => t("actions.titles.fileSave"),
    group: null,
    shortcuts: everywhere("Mod+S"),
    // Where the active tab is a Workspace's file; a main checkout's files are read-only.
    available: ({ router }) => activeFile(router) !== null,
    run: ({ router }) => {
      const file = activeFile(router);
      if (file) {
        void saveDraft(router.options.context.queryClient, file.workspaceId, file.path);
      }
    },
  },

  // The frame: the sidebar, the page before and after, the Inbox.
  {
    id: "sidebar.toggle",
    title: () => t("actions.titles.sidebarToggle"),
    group: "Go",
    keywords: () => t("actions.keywords.sidebarToggle"),
    shortcuts: everywhere(),
    run: toggleSidebar,
  },
  {
    id: "view.workspaces",
    title: () => t("actions.titles.viewWorkspaces"),
    group: "Go",
    keywords: () => t("actions.keywords.viewWorkspaces"),
    shortcuts: everywhere(),
    run: focusSidebar,
  },
  {
    id: "go.back",
    title: () => t("actions.titles.goBack"),
    group: "Go",
    keywords: () => t("actions.keywords.goBack"),
    shortcuts: everywhere(),
    available: ({ router }) => router.history.canGoBack(),
    run: ({ router }) => router.history.back(),
  },
  {
    id: "go.forward",
    title: () => t("actions.titles.goForward"),
    group: "Go",
    keywords: () => t("actions.keywords.goForward"),
    shortcuts: everywhere(),
    available: () => useForward.getState().ahead,
    run: ({ router }) => router.history.forward(),
  },
  // The window's own tabs, which only the desktop app has: the chords a browser has for its.
  {
    id: "windowTab.new",
    title: () => t("actions.titles.windowTabNew"),
    group: "Go",
    keywords: () => t("actions.keywords.windowTabNew"),
    shortcuts: everywhere("Mod+T"),
    available: () => windowTabs() > 0,
    run: openNewTab,
  },
  {
    id: "windowTab.close",
    title: () => t("actions.titles.windowTabClose"),
    group: "Go",
    shortcuts: everywhere("Mod+W"),
    // With the last one it is the window that the menu's own Ctrl+W closes.
    available: () => windowTabs() > 1,
    run: () => closeWindowTabs([useWindowTabs.getState().shown]),
  },
  {
    id: "windowTab.reopen",
    title: () => t("actions.titles.windowTabReopen"),
    group: "Go",
    keywords: () => t("actions.keywords.windowTabReopen"),
    shortcuts: everywhere("Mod+Shift+T"),
    available: () => useWindowTabs.getState().closed.length > 0,
    run: reopenTab,
  },
  ...([1, -1] as const).map((by): Action => ({
    id: by === 1 ? "windowTab.next" : "windowTab.previous",
    title: () => t(by === 1 ? "actions.titles.windowTabNext" : "actions.titles.windowTabPrevious"),
    group: "Go",
    keywords: () => t("actions.keywords.windowTabNext"),
    shortcuts:
      by === 1
        ? { mac: ["Ctrl+Tab"], windows: ["Mod+Tab"], linux: ["Mod+Tab"] }
        : { mac: ["Ctrl+Shift+Tab"], windows: ["Mod+Shift+Tab"], linux: ["Mod+Shift+Tab"] },
    available: () => windowTabs() > 1,
    run: () => showWindowTabBy(by),
  })),
  ...([-1, 1] as const).map((by): Action => ({
    id: by === 1 ? "windowTab.moveRight" : "windowTab.moveLeft",
    title: () => t(by === 1 ? "actions.titles.windowTabRight" : "actions.titles.windowTabLeft"),
    group: "Go",
    keywords: () => t("actions.keywords.windowTabMove"),
    shortcuts: everywhere(),
    available: () => windowTabBefore(by) !== undefined,
    run: () => {
      const before = windowTabBefore(by);
      if (before !== undefined) placeTab(useWindowTabs.getState().shown, before);
    },
  })),
  // The sidebar's row that has the focus: what dragging it does. Search takes the
  // focus from the row, so it never lists them; the row's menu does.
  {
    id: "tree.moveUp",
    title: () => t("actions.titles.treeMoveUp"),
    group: null,
    shortcuts: everywhere("Alt+ArrowUp"),
    available: () => focusedRowOrder() !== null,
    run: () => focusedRowOrder()?.up?.(),
  },
  {
    id: "tree.moveDown",
    title: () => t("actions.titles.treeMoveDown"),
    group: null,
    shortcuts: everywhere("Alt+ArrowDown"),
    available: () => focusedRowOrder() !== null,
    run: () => focusedRowOrder()?.down?.(),
  },

  // Of a row beside its list. As on J and K in many a list: the next one, the one before.
  ...([-1, 1] as const).map((by): Action => ({
    id: by === 1 ? "row.next" : "row.previous",
    title: () => t(by === 1 ? "actions.titles.rowNext" : "actions.titles.rowPrevious"),
    group: "Go",
    keywords: () => t("actions.keywords.rowStep"),
    shortcuts: everywhere(by === 1 ? "Alt+J" : "Alt+K"),
    available: ({ router }) => rowBy(router, by) !== undefined,
    run: ({ router }) => stepRow(router, by),
  })),

  {
    id: "page.move",
    title: () => t("actions.titles.pageMove"),
    group: "Go",
    keywords: () => t("actions.keywords.pageMove"),
    shortcuts: everywhere("Alt+Shift+M"),
    // The sidebar's row that has the focus, else the Page that shows.
    available: ({ router }) =>
      focusedRowOrder()?.to !== undefined || (!focusedRowOrder() && pageIdHere(router) !== null),
    run: ({ router }) => {
      const row = focusedRowOrder();
      const page = pageIdHere(router);
      if (row) row.to?.();
      else if (page) askWhereTo(page);
    },
  },

  {
    id: "page.duplicate",
    title: () => t("actions.titles.pageDuplicate"),
    group: "Go",
    keywords: () => t("actions.keywords.pageDuplicate"),
    shortcuts: everywhere(),
    available: ({ router }) => pageHere(router) !== undefined,
    withheld: ({ router }) => {
      const page = pageHere(router);
      return page ? whyNoDuplicate(router.options.context.queryClient, page) : null;
    },
    run: ({ router }) => {
      const page = pageHere(router);
      if (page) void duplicateHere(router, page);
    },
  },

  {
    id: "page.print",
    title: () => t("actions.titles.pagePrint"),
    group: "Go",
    keywords: () => t("actions.keywords.pagePrint"),
    // Elsewhere a browser prints what shows, as it always does.
    shortcuts: everywhere("Mod+P"),
    available: ({ router }) => pageIdHere(router) !== null,
    run: ({ router }) => printPage(pageIdHere(router)!, "printer"),
  },

  // Code and the chat of the checkout the person is at: Relay's Alt E, G and A.
  // Alt N and Alt P are reserved for Note and Preview.
  {
    id: "view.files",
    title: () => t("actions.titles.viewFiles"),
    group: "Code",
    keywords: () => t("actions.keywords.viewFiles"),
    shortcuts: everywhere("Alt+E"),
    available: atCheckout,
    run: ({ router }) => openSectionHere(router, "files"),
  },
  {
    id: "view.changes",
    title: () => t("actions.titles.viewChanges"),
    group: "Code",
    keywords: () => t("actions.keywords.viewChanges"),
    shortcuts: everywhere("Alt+G"),
    // A Project's own code has no Changes.
    available: ({ router }) => workspaceIdHere(router) !== null,
    run: ({ router }) => openSectionHere(router, "changes"),
  },
  {
    id: "view.search",
    title: () => t("actions.titles.viewSearch"),
    group: "Code",
    keywords: () => t("actions.keywords.viewSearch"),
    shortcuts: everywhere("Mod+Shift+F"),
    available: atCheckout,
    run: ({ router }) => openSectionHere(router, "search"),
  },
  {
    id: "code.sidebar",
    title: () => t("actions.titles.codeSidebar"),
    group: "Code",
    keywords: () => t("actions.keywords.codeSidebar"),
    shortcuts: everywhere(),
    available: docked,
    run: ({ router }) => toggleRightSidebar(router),
  },
  {
    id: "code.askClaude",
    title: () => t("actions.titles.codeAskClaude"),
    group: "Code",
    keywords: () => t("actions.keywords.codeAskClaude"),
    shortcuts: everywhere(),
    available: inCode,
    run: ({ router }) => askClaude(router),
  },
  {
    id: "view.threads",
    title: () => t("actions.titles.viewThreads"),
    group: "Code",
    keywords: () => t("actions.keywords.viewThreads"),
    shortcuts: everywhere("Alt+A"),
    available: atCheckout,
    run: ({ router }) => {
      const checkout = checkoutHere(router);
      if (checkout) void router.navigate(lastChatLink(router, checkout));
    },
  },

  // Tabs, in the group the keyboard is in.
  {
    id: "tab.previous",
    title: () => t("actions.titles.tabPrevious"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabPrevious"),
    shortcuts: everywhere("Alt+BracketLeft"),
    ...onTab(
      ({ panel }) => showTabBy(panel, -1),
      ({ group }) => group.panels.length > 1,
    ),
  },
  {
    id: "tab.next",
    title: () => t("actions.titles.tabNext"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabNext"),
    shortcuts: everywhere("Alt+BracketRight"),
    ...onTab(
      ({ panel }) => showTabBy(panel, 1),
      ({ group }) => group.panels.length > 1,
    ),
  },
  {
    id: "tab.close",
    title: () => t("actions.titles.tabClose"),
    group: "Tabs",
    shortcuts: everywhere("Alt+W"),
    ...onTab(({ panel }, { router }) => close(router, [panel])),
  },
  {
    id: "tab.closeOthers",
    title: () => t("actions.titles.tabCloseOthers"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabCloseOthers"),
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }, { router }) => close(router, otherTabs(panel)),
      ({ panel }) => otherTabs(panel).length > 0,
    ),
  },
  {
    id: "tab.closeToTheRight",
    title: () => t("actions.titles.tabCloseToTheRight"),
    group: "Tabs",
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }, { router }) => close(router, tabsToTheRight(panel)),
      ({ panel }) => tabsToTheRight(panel).length > 0,
    ),
  },
  {
    id: "tab.splitRight",
    title: () => t("actions.titles.tabSplitRight"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabSplitRight"),
    shortcuts: everywhere("Alt+Backslash"),
    ...onTab(
      ({ panel }) => splitTab(panel, "right"),
      ({ panel }) => canSplit(panel),
    ),
  },
  {
    id: "tab.splitDown",
    title: () => t("actions.titles.tabSplitDown"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabSplitDown"),
    shortcuts: everywhere("Alt+Shift+Backslash"),
    ...onTab(
      ({ panel }) => splitTab(panel, "down"),
      ({ panel }) => canSplit(panel),
    ),
  },
  {
    id: "tab.moveLeft",
    title: () => t("actions.titles.tabMoveLeft"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabMoveLeft"),
    shortcuts: everywhere("Alt+Shift+BracketLeft"),
    ...onTab(
      ({ panel }) => moveTabBy(panel, -1),
      ({ group, panel }) => group.panels.indexOf(panel) > 0,
    ),
  },
  {
    id: "tab.moveRight",
    title: () => t("actions.titles.tabMoveRight"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabMoveRight"),
    shortcuts: everywhere("Alt+Shift+BracketRight"),
    ...onTab(
      ({ panel }) => moveTabBy(panel, 1),
      ({ group, panel }) => group.panels.indexOf(panel) < group.panels.length - 1,
    ),
  },
  {
    id: "tab.toNextGroup",
    title: () => t("actions.titles.tabToNextGroup"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabToNextGroup"),
    shortcuts: everywhere("Alt+Shift+Period"),
    ...onTab(
      ({ api, panel }) => moveTabToGroupBy(api, panel, 1),
      ({ api, panel }) => canMoveTabToGroup(api, panel),
    ),
  },
  {
    id: "tab.toPreviousGroup",
    title: () => t("actions.titles.tabToPreviousGroup"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabToPreviousGroup"),
    shortcuts: everywhere("Alt+Shift+Comma"),
    ...onTab(
      ({ api, panel }) => moveTabToGroupBy(api, panel, -1),
      ({ api, panel }) => canMoveTabToGroup(api, panel),
    ),
  },
  ...sides.flatMap(bySide).filter((action) => action.id.startsWith("tab.")),
  {
    id: "tab.pin",
    title: () => t("actions.titles.tabPin"),
    group: "Tabs",
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }) => pinTab(panel),
      ({ panel }) => !isPinned(panel),
    ),
  },
  {
    id: "tab.unpin",
    title: () => t("actions.titles.tabUnpin"),
    group: "Tabs",
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }) => unpinTab(panel),
      ({ panel }) => isPinned(panel),
    ),
  },
  {
    id: "tab.keep",
    title: () => t("actions.titles.tabKeep"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabKeep"),
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }) => keepTab(panel),
      ({ panel }) => panelParamsOf(panel.params)?.preview === true,
    ),
  },
  // The focused tree file: what dragging it out of Files does.
  {
    id: "files.openToTheSide",
    title: () => t("actions.titles.filesOpenToTheSide"),
    group: "Code",
    keywords: () => t("actions.keywords.filesOpenToTheSide"),
    shortcuts: everywhere("Mod+Enter"),
    available: () => docked() && focusedTreeFile() !== null,
    run: () => {
      const api = dock();
      const path = focusedTreeFile();
      if (api && path) openToTheSide(api, fileTabOf(path));
    },
  },
  {
    id: "files.addToAgent",
    title: () => t("actions.titles.filesAddToAgent"),
    group: "Code",
    keywords: () => t("actions.keywords.filesAddToAgent"),
    shortcuts: everywhere("Alt+Shift+A"),
    available: () => focusedTreeFile() !== null,
    run: () => {
      const path = focusedTreeFile();
      if (path) addToAgentContext([chipOfPath(path)]);
    },
  },
  {
    id: "tab.addToAgent",
    title: () => t("actions.titles.tabAddToAgent"),
    group: "Tabs",
    keywords: () => t("actions.keywords.tabAddToAgent"),
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }, { router }) => {
        const chip = tabChip(panel, router);
        if (chip) addToAgentContext([chip]);
      },
      ({ panel }) => panelParamsOf(panel.params)?.path !== undefined,
    ),
  },

  // Groups: moving between them, focus, sizes, and the group drags.
  {
    id: "group.next",
    title: () => t("actions.titles.groupNext"),
    group: "Groups",
    keywords: () => t("actions.keywords.groupNext"),
    shortcuts: everywhere("Alt+Period"),
    available: docked,
    run: () => {
      const api = dock();
      if (api) focusGroupBy(api, 1);
    },
  },
  {
    id: "group.previous",
    title: () => t("actions.titles.groupPrevious"),
    group: "Groups",
    keywords: () => t("actions.keywords.groupPrevious"),
    shortcuts: everywhere("Alt+Comma"),
    available: docked,
    run: () => {
      const api = dock();
      if (api) focusGroupBy(api, -1);
    },
  },
  {
    id: "view.focusGroup",
    title: () => t("actions.titles.viewFocusGroup"),
    group: "Groups",
    keywords: () => t("actions.keywords.viewFocusGroup"),
    shortcuts: everywhere("Alt+F"),
    available: docked,
    run: () => {
      const api = dock();
      if (api) toggleFocus(api, api.activeGroup);
    },
  },
  {
    id: "view.leaveFocus",
    title: () => t("actions.titles.viewLeaveFocus"),
    // "Focus the group, or leave focus" is the palette's entry.
    group: null,
    shortcuts: everywhere("Escape"),
    // After a dialog, a menu or an editor widget had the chance to take Esc.
    phase: "bubble",
    available: () => dock()?.hasMaximizedGroup() === true,
    run: () => {
      const api = dock();
      if (api) leaveFocus(api);
    },
  },
  {
    id: "group.equalize",
    title: () => t("actions.titles.groupEqualize"),
    group: "Groups",
    keywords: () => t("actions.keywords.groupEqualize"),
    shortcuts: everywhere(),
    ...onGroup(
      (_api, group) => equalizeAround(group),
      (api, group) => !isFocused(group) && api.groups.length > 1,
    ),
  },
  resize("wider", "width", resizeStep),
  resize("narrower", "width", -resizeStep),
  resize("taller", "height", resizeStep),
  resize("shorter", "height", -resizeStep),
  ...sides.flatMap(bySide).filter((action) => action.id.startsWith("group.")),
  {
    id: "group.close",
    title: () => t("actions.titles.groupClose"),
    group: "Groups",
    shortcuts: everywhere(),
    ...onTab(({ group }, { router }) => close(router, [...group.panels])),
  },

  // New: what the sidebar's New menu makes, in the Project the person is at, or
  // else their first with a repository. A Page needs none.
  {
    id: "page.new",
    title: () => t("actions.titles.pageNew"),
    group: "New",
    keywords: () => t("actions.keywords.pageNew"),
    // Alt+N is kept for Note.
    shortcuts: everywhere(),
    available: ({ router }) => pagePlaceHere(router) !== null,
    run: ({ router }) => {
      const place = pagePlaceHere(router);
      if (place) void newPage(router, place);
    },
  },
  {
    id: "database.new",
    title: () => t("actions.titles.databaseNew"),
    group: "New",
    keywords: () => t("actions.keywords.databaseNew"),
    shortcuts: everywhere(),
    available: ({ router }) => pagePlaceHere(router) !== null,
    run: ({ router }) => {
      const place = pagePlaceHere(router);
      if (place) void newPage(router, place, { database: true });
    },
  },
  ...loomStarts.map(({ id, name }): Action => ({
    id: `database.new.${id}`,
    title: () => t("actions.titles.databaseNewFrom", { template: name() }),
    group: "New",
    keywords: () => t("actions.keywords.databaseNewFrom"),
    shortcuts: everywhere(),
    available: ({ router }) => pagePlaceHere(router) !== null,
    run: ({ router }) => {
      const place = pagePlaceHere(router);
      if (place) void newPage(router, place, { database: id });
    },
  })),
  {
    id: "database.new.csv",
    title: () => t("actions.titles.databaseNewCsv"),
    group: "New",
    keywords: () => t("actions.keywords.databaseNewCsv"),
    shortcuts: everywhere(),
    available: ({ router }) => pagePlaceHere(router) !== null,
    run: ({ router }) => {
      const place = pagePlaceHere(router);
      if (place) askToImport({ place });
    },
  },
  {
    id: "page.import",
    title: () => t("actions.titles.pageImport"),
    group: "New",
    keywords: () => t("actions.keywords.pageImport"),
    shortcuts: everywhere(),
    available: ({ router }) => pagePlaceHere(router) !== null,
    run: ({ router }) => {
      const place = pagePlaceHere(router);
      if (place) askToImport({ place, withPages: true });
    },
  },
  {
    id: "quick-note.open",
    title: () => t("actions.titles.quickNoteOpen"),
    group: "New",
    keywords: () => t("actions.keywords.quickNoteOpen"),
    // Alt+N is kept for Note.
    shortcuts: everywhere(),
    // Home asks for the first Project.
    available: ({ router }) =>
      Boolean(router.options.context.queryClient.getQueryData(projectsQuery.queryKey)?.length),
    run: openQuickNote,
  },
  ...[false, true].map((again): Action => ({
    id: again ? "database.redo" : "database.undo",
    title: () => t(again ? "actions.titles.databaseRedo" : "actions.titles.databaseUndo"),
    group: null,
    shortcuts: everywhere(again ? "Mod+Shift+Z" : "Mod+Z"),
    // What is typed has an undo of its own: a field's, or that of a Page's text.
    available: ({ router }) => {
      const databaseId = databaseIdHere(router);
      return (
        databaseId !== null &&
        mayGoBack(router.options.context.queryClient, databaseId, again) &&
        !isTextField(document.activeElement)
      );
    },
    run: ({ router }) => {
      const databaseId = databaseIdHere(router);
      if (databaseId) goBack(router.options.context.queryClient, databaseId, again);
    },
  })),
  {
    id: "thread.new",
    title: () => t("actions.titles.threadNew"),
    group: "New",
    keywords: () => t("actions.keywords.threadNew"),
    shortcuts: everywhere(),
    available: ({ router }) => chatPlaceHere(router) !== null,
    run: ({ router }) => {
      const place = chatPlaceHere(router);
      if (place) void router.navigate(newChatLink(place));
    },
  },
  {
    id: "workspace.new",
    title: () => t("actions.titles.workspaceNew"),
    group: "New",
    keywords: () => t("actions.keywords.workspaceNew"),
    // Not Mod+N, which a browser keeps for a new window, nor Alt+N, kept for Note.
    shortcuts: everywhere("Alt+Shift+N"),
    available: ({ router }) => projectHere(router) !== null,
    run: ({ router }) => useNew.getState().setWorkspaceIn(projectHere(router)),
  },
  {
    id: "project.add",
    title: () => t("actions.titles.projectAdd"),
    group: "New",
    keywords: () => t("actions.keywords.projectAdd"),
    shortcuts: everywhere(),
    run: () => useNew.getState().setAddingProject(true),
  },

  // What a Workspace's own page offers.
  ...workspaceCommands,

  {
    id: "theme.dark",
    title: () => t("actions.titles.themeDark"),
    group: "Appearance",
    keywords: () => t("actions.keywords.themeDark"),
    shortcuts: everywhere(),
    run: show("dark"),
  },
  {
    id: "theme.light",
    title: () => t("actions.titles.themeLight"),
    group: "Appearance",
    keywords: () => t("actions.keywords.themeLight"),
    shortcuts: everywhere(),
    run: show("light"),
  },
  {
    id: "theme.system",
    title: () => t("actions.titles.themeSystem"),
    group: "Appearance",
    keywords: () => t("actions.keywords.themeSystem"),
    shortcuts: everywhere(),
    run: show("system"),
  },
];

export function actionById(id: string): Action | undefined {
  return actions.find((action) => action.id === id);
}

/** A tab's context chip, as the tab menu's "Add to agent context" makes it. */
function tabChip(panel: IDockviewPanel, router: ActionContext["router"]) {
  const params = panelParamsOf(panel.params);
  if (!params) return null;
  const queryClient = router.options.context.queryClient;
  return tabChipOf(params, queryClient, workspaceIdHere(router));
}
