// Every app action with a default shortcut or a palette entry: one typed list,
// dispatched by the keyboard router and listed by the palette and Settings.
// The `keybindings` setting overrides shortcuts by `id`. Relay's chords are
// the defaults, and every drag in the workbench has an action here that does
// the same (docs/STYLEGUIDE.md, Dragging).

import type { Appearance } from "@loom/contract";
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import { chipOfPath } from "../chats/context-chips.ts";
import { tabChipOf } from "../chats/context-drop.ts";
import { loomStarts } from "../databases/new-database.tsx";
import { askToImport } from "../import/import-store.ts";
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
  pageIdHere,
  pagePlaceHere,
  projectHere,
  workspaceIdHere,
} from "../shell/here.ts";
import { newChatLink, settingsLink } from "../shell/links.ts";
import { useNew } from "../shell/new-store.ts";
import { focusSidebar, toggleSidebar } from "../shell/sidebar-store.ts";
import { focusedRowOrder } from "../shell/tree-store.ts";
import { findHere } from "../find/find-here.ts";
import { askWhereTo } from "../pages/move-page-store.ts";
import { newPage } from "../pages/pages-query.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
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
  sidePlaces,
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
  title: string;
  /** The palette's heading for it, or null to keep it out of the palette. */
  group: ActionGroup | null;
  keywords?: string[];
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
  const place = sidePlaces[side];
  const free = (api: DockviewApi, group: DockviewGroupPanel) =>
    groupOnSide(api, group, side) !== undefined;
  return [
    {
      id: `tab.toGroup.${side}`,
      title: `Move the tab to the group ${place}`,
      group: "Tabs",
      keywords: ["join", "dock", "move"],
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
      title: `Move the group ${side}`,
      group: "Groups",
      keywords: ["dock", "rearrange", "grip"],
      shortcuts: everywhere(),
      ...onGroup((api, group) => moveGroup(api, group, side), free),
    },
    {
      id: `group.join.${side}`,
      title: `Join the group ${place}`,
      group: "Groups",
      keywords: ["merge", "dock", "combine"],
      shortcuts: everywhere(),
      ...onGroup((api, group) => joinNeighbour(api, group, side), free),
    },
  ];
}

/** Resizing a group from the keyboard, as dragging its divider does. */
function resize(
  id: string,
  title: string,
  along: "width" | "height",
  by: number,
  keywords: string[],
): Action {
  return {
    id,
    title,
    group: "Groups",
    keywords: ["resize", "size", "divider", ...keywords],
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
    title: "Search",
    group: null,
    shortcuts: everywhere("Mod+K"),
    run: () => usePaletteStore.getState().toggle(),
  },
  {
    id: "find.open",
    title: "Find in Page",
    // It is in the "…" of a Page and of a chat.
    group: null,
    shortcuts: everywhere("Mod+F"),
    // The code editor has its own, and keeps the keys.
    available: () => findHere() !== null,
    run: () => findHere()?.open(),
  },
  {
    id: "go.settings",
    title: "Go to Settings",
    // Listed as a place; this entry gives the place its shortcut.
    group: null,
    shortcuts: everywhere("Mod+Comma"),
    run: ({ router }) => void router.navigate(settingsLink),
  },
  {
    id: "file.save",
    title: "Save the file",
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
    title: "Show or hide the sidebar",
    group: "Go",
    keywords: ["tree", "navigation", "collapse"],
    shortcuts: everywhere(),
    run: toggleSidebar,
  },
  {
    id: "view.workspaces",
    title: "Go to the sidebar",
    group: "Go",
    keywords: ["projects", "workspaces", "tree", "focus"],
    shortcuts: everywhere(),
    run: focusSidebar,
  },
  {
    id: "go.back",
    title: "Go back",
    group: "Go",
    keywords: ["history", "previous place"],
    shortcuts: everywhere(),
    available: ({ router }) => router.history.canGoBack(),
    run: ({ router }) => router.history.back(),
  },
  {
    id: "go.forward",
    title: "Go forward",
    group: "Go",
    keywords: ["history", "next place"],
    shortcuts: everywhere(),
    available: () => useForward.getState().ahead,
    run: ({ router }) => router.history.forward(),
  },
  // The sidebar's row that has the focus: what dragging it does. Search takes the
  // focus from the row, so it never lists them; the row's menu does.
  {
    id: "tree.moveUp",
    title: "Move the sidebar's focused row up",
    group: null,
    shortcuts: everywhere("Alt+ArrowUp"),
    available: () => focusedRowOrder() !== null,
    run: () => focusedRowOrder()?.up?.(),
  },
  {
    id: "tree.moveDown",
    title: "Move the sidebar's focused row down",
    group: null,
    shortcuts: everywhere("Alt+ArrowDown"),
    available: () => focusedRowOrder() !== null,
    run: () => focusedRowOrder()?.down?.(),
  },

  {
    id: "page.move",
    title: "Move the Page to…",
    group: "Go",
    keywords: ["another Project", "Workspace", "inside", "order"],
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

  // Code and the chat of the checkout the person is at: Relay's Alt E, G and A.
  // Alt N and Alt P are reserved for Note and Preview.
  {
    id: "view.files",
    title: "Show the files",
    group: "Code",
    keywords: ["explorer", "tree", "folders", "code"],
    shortcuts: everywhere("Alt+E"),
    available: atCheckout,
    run: ({ router }) => openSectionHere(router, "files"),
  },
  {
    id: "view.changes",
    title: "Show the changes",
    group: "Code",
    keywords: ["git", "staged", "unstaged", "diff", "commit", "status", "code"],
    shortcuts: everywhere("Alt+G"),
    // A Project's own code has no Changes.
    available: ({ router }) => workspaceIdHere(router) !== null,
    run: ({ router }) => openSectionHere(router, "changes"),
  },
  {
    id: "view.search",
    title: "Search in Code",
    group: "Code",
    keywords: ["find", "text", "files", "grep", "contents"],
    shortcuts: everywhere("Mod+Shift+F"),
    available: atCheckout,
    run: ({ router }) => openSectionHere(router, "search"),
  },
  {
    id: "code.sidebar",
    title: "Show or hide the right sidebar",
    group: "Code",
    keywords: ["files", "changes", "panel", "collapse"],
    shortcuts: everywhere(),
    available: docked,
    run: ({ router }) => toggleRightSidebar(router),
  },
  {
    id: "code.askClaude",
    title: "Ask Claude about the code",
    group: "Code",
    keywords: ["chat", "agent", "question", "beside", "selection"],
    shortcuts: everywhere(),
    available: inCode,
    run: ({ router }) => askClaude(router),
  },
  {
    id: "view.threads",
    title: "Show the chat",
    group: "Code",
    keywords: ["agent", "claude", "transcript", "session"],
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
    title: "Show the previous tab",
    group: "Tabs",
    keywords: ["switch", "cycle"],
    shortcuts: everywhere("Alt+BracketLeft"),
    ...onTab(
      ({ panel }) => showTabBy(panel, -1),
      ({ group }) => group.panels.length > 1,
    ),
  },
  {
    id: "tab.next",
    title: "Show the next tab",
    group: "Tabs",
    keywords: ["switch", "cycle"],
    shortcuts: everywhere("Alt+BracketRight"),
    ...onTab(
      ({ panel }) => showTabBy(panel, 1),
      ({ group }) => group.panels.length > 1,
    ),
  },
  {
    id: "tab.close",
    title: "Close the tab",
    group: "Tabs",
    shortcuts: everywhere("Alt+W"),
    ...onTab(({ panel }, { router }) => close(router, [panel])),
  },
  {
    id: "tab.closeOthers",
    title: "Close the other tabs",
    group: "Tabs",
    keywords: ["close others"],
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }, { router }) => close(router, otherTabs(panel)),
      ({ panel }) => otherTabs(panel).length > 0,
    ),
  },
  {
    id: "tab.closeToTheRight",
    title: "Close the tabs to the right",
    group: "Tabs",
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }, { router }) => close(router, tabsToTheRight(panel)),
      ({ panel }) => tabsToTheRight(panel).length > 0,
    ),
  },
  {
    id: "tab.splitRight",
    title: "Split right",
    group: "Tabs",
    keywords: ["side by side", "split"],
    shortcuts: everywhere("Alt+Backslash"),
    ...onTab(
      ({ panel }) => splitTab(panel, "right"),
      ({ panel }) => canSplit(panel),
    ),
  },
  {
    id: "tab.splitDown",
    title: "Split down",
    group: "Tabs",
    keywords: ["split", "below"],
    shortcuts: everywhere("Alt+Shift+Backslash"),
    ...onTab(
      ({ panel }) => splitTab(panel, "down"),
      ({ panel }) => canSplit(panel),
    ),
  },
  {
    id: "tab.moveLeft",
    title: "Move the tab left",
    group: "Tabs",
    keywords: ["reorder"],
    shortcuts: everywhere("Alt+Shift+BracketLeft"),
    ...onTab(
      ({ panel }) => moveTabBy(panel, -1),
      ({ group, panel }) => group.panels.indexOf(panel) > 0,
    ),
  },
  {
    id: "tab.moveRight",
    title: "Move the tab right",
    group: "Tabs",
    keywords: ["reorder"],
    shortcuts: everywhere("Alt+Shift+BracketRight"),
    ...onTab(
      ({ panel }) => moveTabBy(panel, 1),
      ({ group, panel }) => group.panels.indexOf(panel) < group.panels.length - 1,
    ),
  },
  {
    id: "tab.toNextGroup",
    title: "Move the tab to the next group",
    group: "Tabs",
    keywords: ["join", "dock"],
    shortcuts: everywhere("Alt+Shift+Period"),
    ...onTab(
      ({ api, panel }) => moveTabToGroupBy(api, panel, 1),
      ({ api, panel }) => canMoveTabToGroup(api, panel),
    ),
  },
  {
    id: "tab.toPreviousGroup",
    title: "Move the tab to the previous group",
    group: "Tabs",
    keywords: ["join", "dock"],
    shortcuts: everywhere("Alt+Shift+Comma"),
    ...onTab(
      ({ api, panel }) => moveTabToGroupBy(api, panel, -1),
      ({ api, panel }) => canMoveTabToGroup(api, panel),
    ),
  },
  ...sides.flatMap(bySide).filter((action) => action.id.startsWith("tab.")),
  {
    id: "tab.pin",
    title: "Pin the tab",
    group: "Tabs",
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }) => pinTab(panel),
      ({ panel }) => !isPinned(panel),
    ),
  },
  {
    id: "tab.unpin",
    title: "Unpin the tab",
    group: "Tabs",
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }) => unpinTab(panel),
      ({ panel }) => isPinned(panel),
    ),
  },
  {
    id: "tab.keep",
    title: "Keep the tab open",
    group: "Tabs",
    keywords: ["preview"],
    shortcuts: everywhere(),
    ...onTab(
      ({ panel }) => keepTab(panel),
      ({ panel }) => panelParamsOf(panel.params)?.preview === true,
    ),
  },
  // The focused tree file: what dragging it out of Files does.
  {
    id: "files.openToTheSide",
    title: "Open the focused file to the side",
    group: "Code",
    keywords: ["tree", "split", "beside"],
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
    title: "Add the focused file to the agent context",
    group: "Code",
    keywords: ["tree", "context", "chip", "attach", "mention", "composer"],
    shortcuts: everywhere("Alt+Shift+A"),
    available: () => focusedTreeFile() !== null,
    run: () => {
      const path = focusedTreeFile();
      if (path) addToAgentContext([chipOfPath(path)]);
    },
  },
  {
    id: "tab.addToAgent",
    title: "Add the tab to the agent context",
    group: "Tabs",
    keywords: ["context", "chip", "attach", "mention", "composer"],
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
    title: "Focus the next group",
    group: "Groups",
    keywords: ["switch", "move focus", "pane"],
    shortcuts: everywhere("Alt+Period"),
    available: docked,
    run: () => {
      const api = dock();
      if (api) focusGroupBy(api, 1);
    },
  },
  {
    id: "group.previous",
    title: "Focus the previous group",
    group: "Groups",
    keywords: ["switch", "move focus", "pane"],
    shortcuts: everywhere("Alt+Comma"),
    available: docked,
    run: () => {
      const api = dock();
      if (api) focusGroupBy(api, -1);
    },
  },
  {
    id: "view.focusGroup",
    title: "Focus the group, or leave focus",
    group: "Groups",
    keywords: ["maximize", "zoom", "focus mode", "restore panels"],
    shortcuts: everywhere("Alt+F"),
    available: docked,
    run: () => {
      const api = dock();
      if (api) toggleFocus(api, api.activeGroup);
    },
  },
  {
    id: "view.leaveFocus",
    title: "Leave focus",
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
    title: "Make the split's sizes equal",
    group: "Groups",
    keywords: ["equalize", "even", "resize", "divider"],
    shortcuts: everywhere(),
    ...onGroup(
      (_api, group) => equalizeAround(group),
      (api, group) => !isFocused(group) && api.groups.length > 1,
    ),
  },
  resize("group.wider", "Make the group wider", "width", resizeStep, ["grow", "widen"]),
  resize("group.narrower", "Make the group narrower", "width", -resizeStep, ["shrink"]),
  resize("group.taller", "Make the group taller", "height", resizeStep, ["grow"]),
  resize("group.shorter", "Make the group shorter", "height", -resizeStep, ["shrink"]),
  ...sides.flatMap(bySide).filter((action) => action.id.startsWith("group.")),
  {
    id: "group.close",
    title: "Close the group",
    group: "Groups",
    shortcuts: everywhere(),
    ...onTab(({ group }, { router }) => close(router, [...group.panels])),
  },

  // New: what the sidebar's New menu makes, in the Project the person is at, or
  // else their first with a repository. A Page needs none.
  {
    id: "page.new",
    title: "New Page",
    group: "New",
    keywords: ["write", "note", "document", "text"],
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
    title: "New Database",
    group: "New",
    keywords: ["table", "rows", "list", "tasks"],
    shortcuts: everywhere(),
    available: ({ router }) => pagePlaceHere(router) !== null,
    run: ({ router }) => {
      const place = pagePlaceHere(router);
      if (place) void newPage(router, place, { database: true });
    },
  },
  ...loomStarts.map(({ id, name }): Action => ({
    id: `database.new.${id}`,
    title: `New Database: ${name}`,
    group: "New",
    keywords: ["template"],
    shortcuts: everywhere(),
    available: ({ router }) => pagePlaceHere(router) !== null,
    run: ({ router }) => {
      const place = pagePlaceHere(router);
      if (place) void newPage(router, place, { database: id });
    },
  })),
  {
    id: "database.new.csv",
    title: "New Database from a CSV file",
    group: "New",
    keywords: ["import", "spreadsheet", "excel", "table"],
    shortcuts: everywhere(),
    available: ({ router }) => pagePlaceHere(router) !== null,
    run: ({ router }) => {
      const place = pagePlaceHere(router);
      if (place) askToImport({ place });
    },
  },
  {
    id: "quick-note.open",
    title: "Quick note",
    group: "New",
    keywords: ["write down", "capture", "remember", "thought", "task", "photo", "today"],
    // Alt+N is kept for Note.
    shortcuts: everywhere(),
    // Home asks for the first Project.
    available: ({ router }) =>
      Boolean(router.options.context.queryClient.getQueryData(projectsQuery.queryKey)?.length),
    run: openQuickNote,
  },
  ...[false, true].map((again): Action => ({
    id: again ? "database.redo" : "database.undo",
    title: again ? "Redo in the Database" : "Undo in the Database",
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
    title: "New chat",
    group: "New",
    keywords: ["agent", "claude", "start", "thread"],
    shortcuts: everywhere(),
    available: ({ router }) => chatPlaceHere(router) !== null,
    run: ({ router }) => {
      const place = chatPlaceHere(router);
      if (place) void router.navigate(newChatLink(place));
    },
  },
  {
    id: "workspace.new",
    title: "New Workspace",
    group: "New",
    keywords: ["start", "create", "worktree", "branch", "issue", "pull request"],
    // Not Mod+N, which a browser keeps for a new window, nor Alt+N, kept for Note.
    shortcuts: everywhere("Alt+Shift+N"),
    available: ({ router }) => projectHere(router) !== null,
    run: ({ router }) => useNew.getState().setWorkspaceIn(projectHere(router)),
  },
  {
    id: "project.add",
    title: "New Project",
    group: "New",
    keywords: ["repository", "repo", "folder", "add a project", "first"],
    shortcuts: everywhere(),
    run: () => useNew.getState().setAddingProject(true),
  },

  // What a Workspace's own page offers.
  ...workspaceCommands,

  {
    id: "theme.dark",
    title: "Use the dark appearance",
    group: "Appearance",
    keywords: ["theme", "colour", "color", "night"],
    shortcuts: everywhere(),
    run: show("dark"),
  },
  {
    id: "theme.light",
    title: "Use the light appearance",
    group: "Appearance",
    keywords: ["theme", "colour", "color", "day"],
    shortcuts: everywhere(),
    run: show("light"),
  },
  {
    id: "theme.system",
    title: "Follow the system's appearance",
    group: "Appearance",
    keywords: ["theme", "colour", "color", "auto"],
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
