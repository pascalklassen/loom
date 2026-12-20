// What the workbench does to dockview: the default layout, opening a panel,
// and showing or hiding an area. dockview owns groups, splits and the JSON;
// Loom decides where each kind of panel goes.

import type { PanelKind, PanelParams } from "@loom/contract";
import type {
  AddPanelOptions,
  DockviewApi,
  DockviewGroupPanel,
  IDockviewPanel,
} from "dockview-react";
import {
  newThread,
  panelId,
  panelKinds,
  panelParamsOf,
  panelTitle,
  type Area,
} from "./panel-kinds.ts";

/** Groups the default layout names, so tabs and the reserved bottom area can find them. */
export const mainGroupId = "main";
export const bottomGroupId = "bottom";

/** Relay's proportions, in pixels a 1440 wide window gives them. */
const leftWidth = 260;
// The Needs-you inbox: room for its cards, leaving the main area the rest.
const rightWidth = 320;
const bottomHeight = 220;
/** The left area's panels, in the left rail's order; the rail shows one at a time. */
export const leftPanels = ["workspaces", "files", "changes", "threads"] as const;
export type LeftPanel = (typeof leftPanels)[number];

/**
 * The default layout: the left area on the left, showing the workspace tree,
 * with Files, Changes and Threads behind it in the same group for the left
 * rail to switch to; editor groups in the middle, where threads open as tabs;
 * and an empty group below them kept for the terminal and Preview. The right
 * area is empty until the Needs-you inbox opens in it.
 */
export function applyDefaultLayout(api: DockviewApi): void {
  api.clear();
  addLeft(api);
  const tree = api.getPanel("workspaces")!;
  api.addGroup({ id: mainGroupId, referenceGroup: tree.group, direction: "right" });
  addBottom(api);
  // A split shares the width evenly; the left area takes its own.
  tree.group.api.setSize({ width: leftWidth });
  api.getGroup(mainGroupId)?.api.setActive();
}

/**
 * Brings a layout kept by an older build into this one's shape: the Agent
 * panel goes (threads open as tabs), and the left area's panels join one
 * group without a tab strip, which the left rail switches.
 */
export function normalizeLayout(api: DockviewApi): void {
  const agent = api.getPanel(panelId({ kind: "agent" }));
  agent?.api.close();
  const groups = groupsOf(api, "left");
  const into = groups.find((group) => group.panels.some((panel) => panel.id === "workspaces"));
  const target = into ?? groups[0];
  if (target) {
    for (const group of groups) {
      if (group === target) continue;
      // A copy: moving a panel takes it out of the group's own list.
      for (const panel of group.panels.slice()) {
        panel.api.moveTo({ group: target, skipSetActive: true });
      }
    }
    target.header.hidden = true;
  }
  for (const kind of leftPanels) {
    if (target && !api.getPanel(kind)) {
      addLoomPanel(api, { kind }, { position: { referenceGroup: target }, inactive: true });
    }
  }
  dropEmptyGroups(api);
  // The Agent panel's width went to its neighbours: the left area takes its own back.
  if (agent && target) target.api.setSize({ width: leftWidth });
}

/** Where a new panel goes, and how big it starts. */
export type Placement = Pick<
  AddPanelOptions,
  "position" | "inactive" | "initialWidth" | "initialHeight"
>;

/** Adds Loom's panel for `params`: its id, component and title follow from them. */
export function addLoomPanel(
  api: DockviewApi,
  params: PanelParams,
  placement: Placement = {},
): IDockviewPanel {
  return api.addPanel({
    id: panelId(params),
    component: params.kind,
    title: panelTitle(params),
    params,
    ...placement,
  });
}

/** Opens `params`: an existing panel is focused, a new one goes to its kind's area. */
export function openPanel(api: DockviewApi, params: PanelParams): IDockviewPanel {
  const id = panelId(params);
  const existing = api.getPanel(id);
  if (existing) {
    if (!existing.group.api.isVisible) existing.group.api.setVisible(true);
    existing.api.setActive();
    return existing;
  }
  const area = panelKinds[params.kind].area;
  const group = groupFor(api, area);
  // A tool whose area holds only the workspace tree goes below it: the tree's group has no tabs.
  const tree = group ? undefined : groupsOf(api, area).find((candidate) => candidate.header.hidden);
  return addLoomPanel(
    api,
    params,
    group
      ? { position: { referenceGroup: group } }
      : tree
        ? { position: { referenceGroup: tree, direction: "below" } }
        : { position: { direction: directionOf(area) } },
  );
}

/**
 * The group a new panel of `area` joins: for a tab, the active group when it
 * is in the main area, else the main group; for the left area, its group,
 * whose tab strip is hidden; for another tool, the area's first group that
 * shows tabs.
 */
export function groupFor(api: DockviewApi, area: Area): DockviewGroupPanel | undefined {
  if (area === "left") return groupsOf(api, area)[0];
  const groups = groupsOf(api, area).filter((group) => !group.header.hidden);
  if (area === "main") return groups.find((group) => group === api.activeGroup) ?? groups[0];
  return groups[0];
}

/**
 * Shows the Needs-you inbox: focused where it is, else in the right area, at
 * its width, which it takes from the main area: the left area keeps its own.
 */
export function openInbox(api: DockviewApi): void {
  const params: PanelParams = { kind: "inbox" };
  const left = groupsOf(api, "left").find((group) => group.api.isVisible);
  const width = left?.api.width;
  if (!api.getPanel(panelId(params)) && groupsOf(api, "right").length === 0) {
    addRight(api, params);
    api.getPanel(panelId(params))?.group.api.setSize({ width: rightWidth });
  } else openPanel(api, params);
  if (left && width) left.api.setSize({ width });
}

/**
 * Shows a dockable panel the URL asks for (`?panel=`), where its kind goes.
 * `agent` is the phone's: a thread link carries it, and here the thread opens
 * as a tab instead.
 */
export function showPanel(api: DockviewApi, kind: PanelKind): void {
  if (kind === "agent") return;
  if (kind === "inbox") openInbox(api);
  else openPanel(api, { kind });
}

/** The draft tab that starts a thread, whose composer sends its first message. */
export const threadDraft: PanelParams = { kind: "thread", path: newThread };

/**
 * Opens a thread's tab. One started from the draft tab takes the draft's
 * place: the draft was the thread before it had a Session.
 */
export function openThread(api: DockviewApi, sessionId: string): IDockviewPanel {
  const params: PanelParams = { kind: "thread", path: sessionId };
  const draft = api.getPanel(panelId(threadDraft));
  if (!api.getPanel(panelId(params)) && draft?.api.isActive) {
    const opened = addLoomPanel(api, params, { position: { referenceGroup: draft.group } });
    draft.api.close();
    return opened;
  }
  return openPanel(api, params);
}

/** Opens the draft tab for a new thread, in `group` when it is new; an open one is focused. */
export function openThreadDraft(api: DockviewApi, group?: DockviewGroupPanel): IDockviewPanel {
  const existing = api.getPanel(panelId(threadDraft));
  if (existing || !group) return openPanel(api, threadDraft);
  return addLoomPanel(api, threadDraft, { position: { referenceGroup: group } });
}

/**
 * The thread tab context from a menu goes to: the main area's active one, else
 * the one open last; undefined when no thread is open.
 */
export function threadTabFor(api: DockviewApi): IDockviewPanel | undefined {
  const threads = api.panels.filter((panel) => {
    const params = panelParamsOf(panel.params);
    return params?.kind === "thread" && params.path !== newThread;
  });
  const active = api.activeGroup?.activePanel;
  return threads.find((panel) => panel === active) ?? threads.at(-1);
}

/** Which area a group belongs to: by its name, else by the panels in it. */
export function areaOf(group: DockviewGroupPanel): Area {
  if (group.id === mainGroupId) return "main";
  if (group.id === bottomGroupId) return "bottom";
  for (const panel of group.panels) {
    const params = panelParamsOf(panel.params);
    if (params) return panelKinds[params.kind].area;
  }
  return "main";
}

/** The groups of an area, the named one first. */
export function groupsOf(api: DockviewApi, area: Area): DockviewGroupPanel[] {
  const named = area === "main" ? mainGroupId : area === "bottom" ? bottomGroupId : undefined;
  return api.groups
    .filter((group) => areaOf(group) === area)
    .toSorted((a, b) => Number(b.id === named) - Number(a.id === named));
}

/** Whether any group of the area shows. */
export function areaShown(api: DockviewApi, area: Area): boolean {
  return groupsOf(api, area).some((group) => group.api.isVisible);
}

/** Hides an area that shows, or shows it again; an area with nothing left gets its default back. */
export function toggleArea(api: DockviewApi, area: Exclude<Area, "main">): void {
  const groups = groupsOf(api, area);
  if (groups.length === 0) {
    if (area === "left") addLeft(api);
    else if (area === "right") addRight(api, { kind: "inbox" });
    else addBottom(api);
    return;
  }
  const show = !groups.some((group) => group.api.isVisible);
  for (const group of groups) group.api.setVisible(show);
}

/**
 * A group left empty by closing its last panel goes, except the named ones:
 * the main group stays for tabs, and the bottom group stays reserved.
 */
export function dropEmptyGroups(api: DockviewApi): void {
  const empty = api.groups.filter(
    (group) => group.panels.length === 0 && group.id !== mainGroupId && group.id !== bottomGroupId,
  );
  if (empty.length === 0) return;
  // A dropped group's width goes to its neighbours; the left area keeps its own.
  const left = groupsOf(api, "left").find((group) => group.api.isVisible);
  const width = left?.api.width;
  for (const group of empty) api.removeGroup(group);
  if (left && width && !empty.includes(left)) left.api.setSize({ width });
}

/**
 * The left area: one group holding the workspace tree and, behind it, Files,
 * Changes and Threads. The left rail switches between them, so the group
 * shows no tab strip; each panel draws its own header.
 */
function addLeft(api: DockviewApi): void {
  const tree = addLoomPanel(
    api,
    { kind: "workspaces" },
    { position: { direction: "left" }, initialWidth: leftWidth },
  );
  tree.group.header.hidden = true;
  for (const kind of leftPanels.slice(1)) {
    addLoomPanel(api, { kind }, { position: { referenceGroup: tree.group }, inactive: true });
  }
}

function addRight(api: DockviewApi, params: PanelParams): void {
  addLoomPanel(api, params, {
    position: { direction: "right" },
    initialWidth: rightWidth,
    inactive: true,
  });
}

function addBottom(api: DockviewApi): void {
  const main = api.getGroup(mainGroupId);
  api.addGroup({
    id: bottomGroupId,
    ...(main ? { referenceGroup: main, direction: "below" } : { direction: "below" }),
    initialHeight: bottomHeight,
    skipSetActive: true,
  } as Parameters<DockviewApi["addGroup"]>[0]);
}

function directionOf(area: Area) {
  return area === "left"
    ? "left"
    : area === "right"
      ? "right"
      : area === "bottom"
        ? "below"
        : "right";
}
