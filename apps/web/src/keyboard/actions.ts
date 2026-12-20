// Every app action with a default shortcut or a palette entry: one typed list,
// dispatched by the keyboard router and listed by the palette and Settings.
// The `keybindings` setting overrides shortcuts by `id`. Relay's chords are
// the defaults, and every drag in the workbench has an action here that does
// the same (docs/STYLEGUIDE.md, Dragging).

import type { ThemePreference } from "@loom/ui/lib/document-theme";
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import type { Project } from "@loom/contract";
import { chipOfPath } from "../chats/context-chips.ts";
import { tabChipOf } from "../chats/context-drop.ts";
import { focusedTreeFile } from "../files/focused-tree-file.ts";
import { activeFile, saveDraft } from "../files/save-file.ts";
import type { createAppRouter } from "../router.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { saveSettings } from "../settings/save-settings.ts";
import { addToAgentContext } from "../workbench/agent-context.ts";
import { closeTabs } from "../workbench/close-tabs.tsx";
import { openPanel, openThreadDraft } from "../workbench/dock.ts";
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
import { type ToggledArea, useLayoutCommands } from "../workbench/layout-commands.ts";
import { openPanelHere, openTab, workspaceIdIn } from "../workbench/open-tab.ts";
import { fileTabOf, panelParamsOf } from "../workbench/panel-kinds.ts";
import {
  isPinned,
  keepTab,
  otherTabs,
  pinTab,
  tabsToTheRight,
  unpinTab,
} from "../workbench/tabs.ts";
import { useTreeStore } from "../workbench/tree-store.ts";
import type { Chord } from "./chords.ts";
import type { Platform } from "./platform.ts";
import { workspaceCommands } from "./workspace-commands.ts";

export interface ActionContext {
  router: ReturnType<typeof createAppRouter>;
}

/** The palette's headings, in its order. */
export const actionGroups = [
  "Panels",
  "Tabs",
  "Groups",
  "Layout",
  "Workspaces",
  "Go",
  "Theme",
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

/** The same chords on every platform; `Mod` already adapts. */
function everywhere(...chords: Chord[]): Record<Platform, Chord[]> {
  return { mac: chords, windows: chords, linux: chords };
}

const theme =
  (preference: ThemePreference) =>
  ({ router }: ActionContext) =>
    saveSettings(router.options.context.queryClient, { theme: preference });

// The workbench's layout, while a wide one shows (a phone docks nothing).
const dock = (): DockviewApi | null => useDockApi.getState().api;
const docked = () => dock() !== null;

/** The group the keyboard is in, and its shown tab: not the workspace tree, which has no tabs. */
function activeTab(): {
  api: DockviewApi;
  group: DockviewGroupPanel;
  panel: IDockviewPanel;
} | null {
  const api = dock();
  const group = api?.activeGroup;
  const panel = group?.activePanel;
  if (!api || !group || !panel || group.header.hidden) return null;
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
  void closeTabs(panels, workspaceIdIn(router), router.options.context.queryClient);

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

function areaToggle(area: ToggledArea, title: string): Action {
  return {
    id: `layout.toggle.${area}`,
    title,
    group: "Layout",
    keywords: ["area", "hide", "show", "panel", area],
    shortcuts: everywhere(),
    available: () => useLayoutCommands.getState().commands !== null,
    run: () => useLayoutCommands.getState().commands?.toggleArea(area),
  };
}

export const actions: readonly Action[] = [
  {
    id: "palette.toggle",
    title: "Search places and actions",
    group: null,
    shortcuts: everywhere("Mod+K"),
    run: () => usePaletteStore.getState().toggle(),
  },
  {
    id: "go.settings",
    title: "Go to Settings",
    // Listed as a place; this entry gives the place its shortcut.
    group: null,
    shortcuts: everywhere("Mod+Comma"),
    run: ({ router }) => openTab(router, "settings"),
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

  // Panels: Relay's Alt E, G and A. Alt N and Alt P are reserved for Note and Preview.
  {
    id: "view.workspaces",
    title: "Show the workspace tree",
    group: "Panels",
    keywords: ["projects", "workspaces", "tree", "sidebar"],
    shortcuts: everywhere(),
    available: docked,
    run: () => {
      const api = dock();
      if (api) openPanel(api, { kind: "workspaces" });
    },
  },
  {
    id: "view.files",
    title: "Show the Files panel",
    group: "Panels",
    keywords: ["explorer", "tree", "files", "folders"],
    shortcuts: everywhere("Alt+E"),
    available: docked,
    run: () => {
      const api = dock();
      if (api) openPanel(api, { kind: "files" });
    },
  },
  {
    id: "view.changes",
    title: "Show the Changes panel",
    group: "Panels",
    keywords: ["git", "staged", "unstaged", "diff", "commit", "status"],
    shortcuts: everywhere("Alt+G"),
    available: docked,
    run: () => {
      const api = dock();
      if (api) openPanel(api, { kind: "changes" });
    },
  },
  {
    id: "view.threads",
    title: "Show the Threads panel",
    group: "Panels",
    keywords: ["agent", "claude", "thread", "chat", "transcript", "sessions"],
    shortcuts: everywhere("Alt+A"),
    // Only the wide workbench docks panels; a phone shows the Agent panel by place.
    available: docked,
    run: () => {
      const api = dock();
      if (api) openPanel(api, { kind: "threads" });
    },
  },
  {
    id: "thread.new",
    title: "Start a new thread",
    group: "Panels",
    keywords: ["agent", "claude", "chat", "new", "tab"],
    shortcuts: everywhere(),
    available: docked,
    run: () => {
      const api = dock();
      if (api) openThreadDraft(api);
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
  // The focused tree file: what dragging it out of the Files panel does.
  {
    id: "files.openToTheSide",
    title: "Open the focused file to the side",
    group: "Panels",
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
    group: "Panels",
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

  // Layout: the top bar's area toggles and layout menu.
  areaToggle("left", "Show or hide the left area"),
  areaToggle("bottom", "Show or hide the bottom area"),
  areaToggle("right", "Show or hide the right area"),
  {
    id: "layout.save",
    title: "Save the layout…",
    group: "Layout",
    keywords: ["named layout", "arrangement"],
    shortcuts: everywhere(),
    available: () => useLayoutCommands.getState().commands !== null,
    run: () => useLayoutCommands.getState().setSaving(true),
  },
  {
    id: "layout.default",
    title: "Use the default layout",
    group: "Layout",
    keywords: ["reset", "restore", "arrangement"],
    shortcuts: everywhere(),
    available: () => useLayoutCommands.getState().commands !== null,
    run: () => useLayoutCommands.getState().commands?.restore(null),
  },

  // Workspaces: what the workspace tree starts, and what a Workspace's Changes panel offers.
  {
    id: "workspace.new",
    title: "New Workspace",
    group: "Workspaces",
    keywords: ["start", "create", "worktree", "branch", "issue", "pull request"],
    // Not Mod+N, which a browser keeps for a new window, nor Alt+N, kept for Note.
    shortcuts: everywhere("Alt+Shift+N"),
    // In the Project the person is at, or else their first.
    available: ({ router }) => newWorkspaceProject(router) !== null,
    run: ({ router }) => {
      const projectId = newWorkspaceProject(router);
      if (!projectId) return;
      openPanelHere(router, "workspaces");
      useTreeStore.getState().setStartingIn(projectId);
    },
  },
  ...workspaceCommands,
  {
    id: "project.add",
    title: "Add a Project",
    group: "Workspaces",
    keywords: ["repository", "repo", "folder", "new project"],
    shortcuts: everywhere(),
    run: ({ router }) => {
      openPanelHere(router, "workspaces");
      useTreeStore.getState().setAdding(true);
    },
  },

  // Go: the top bar's Back and Forward.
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
    run: ({ router }) => router.history.forward(),
  },

  {
    id: "theme.dark",
    title: "Use the soft dark theme",
    group: "Theme",
    keywords: ["appearance", "colour", "color", "night"],
    shortcuts: everywhere(),
    run: theme("dark"),
  },
  {
    id: "theme.light",
    title: "Use the light theme",
    group: "Theme",
    keywords: ["appearance", "colour", "color", "day"],
    shortcuts: everywhere(),
    run: theme("light"),
  },
  {
    id: "theme.system",
    title: "Follow the system theme",
    group: "Theme",
    keywords: ["appearance", "colour", "color", "auto"],
    shortcuts: everywhere(),
    run: theme("system"),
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
  return tabChipOf(params, queryClient, workspaceIdIn(router));
}

/** Where New Workspace opens: the Project the person is at, or else their first. */
export function newWorkspaceProject(router: ActionContext["router"]): string | null {
  const here = projectIdIn(router);
  if (here) return here;
  const projects = router.options.context.queryClient.getQueryData<Project[]>(
    projectsQuery.queryKey,
  );
  return projects?.[0]?.id ?? null;
}

/** The Project the router's place is in, or null nowhere. */
function projectIdIn(router: ActionContext["router"]): string | null {
  for (const match of router.state.matches) {
    const { projectId } = match.params as { projectId?: string };
    if (projectId) return projectId;
  }
  return null;
}
