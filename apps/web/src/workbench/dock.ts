// What the workbench does to dockview: the default layout, opening a panel,
// and showing or hiding an area. dockview owns groups, splits and the JSON;
// Loom decides where each kind of panel goes (docs/decisions/ui-and-editor.md,
// The workbench).

import type { PanelKind, PanelParams } from "@loom/contract";
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import { panelId, panelKinds, panelParamsOf, panelTitle, type Area } from "./panel-kinds.ts";

/** Groups the default layout names, so tabs and the reserved bottom area can find them. */
export const mainGroupId = "main";
export const bottomGroupId = "bottom";

/** Relay's proportions, in pixels a 1440 wide window gives them. */
const leftWidth = 260;
const rightWidth = 400;
const bottomHeight = 220;
/** The Files panel under the workspace tree: most of the left area's height. */
const filesHeight = 520;
/** The Needs-you inbox above the Agent panel: a few Waiting points' worth. */
const inboxHeight = 300;

/**
 * Relay's default layout: the workspace tree on the left with the Files and
 * Changes panels below it, in one group, editor groups in the middle, an empty group below them kept for
 * the terminal and Preview, and the Agent panel on the right.
 */
export function applyDefaultLayout(api: DockviewApi): void {
  api.clear();
  addLeft(api);
  const tree = api.getPanel("workspaces")!;
  api.addGroup({ id: mainGroupId, referenceGroup: tree.group, direction: "right" });
  addRight(api);
  addBottom(api);
  addFiles(api);
  api.getGroup(mainGroupId)?.api.setActive();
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
  return api.addPanel({
    id,
    component: params.kind,
    title: panelTitle(params),
    params,
    ...(group
      ? { position: { referenceGroup: group } }
      : tree
        ? { position: { referenceGroup: tree, direction: "below" } }
        : { position: { direction: directionOf(area) } }),
  });
}

/**
 * The group a new panel of `area` joins: for a tab, the active group when it
 * is in the main area, else the main group; for a tool, the area's first group
 * that shows tabs.
 */
export function groupFor(api: DockviewApi, area: Area): DockviewGroupPanel | undefined {
  const groups = groupsOf(api, area).filter((group) => !group.header.hidden);
  if (area === "main") return groups.find((group) => group === api.activeGroup) ?? groups[0];
  return groups[0];
}

/**
 * Shows the Agent panel: focused where it is, or back in the right area at
 * its default width when it was closed with everything there.
 */
export function openAgent(api: DockviewApi): void {
  if (!api.getPanel(panelId({ kind: "agent" })) && groupsOf(api, "right").length === 0) {
    addRight(api);
  }
  openPanel(api, { kind: "agent" });
}

/**
 * Shows the Needs-you inbox: focused where it is, else in a group of its own
 * above the Agent panel, so a thread selected in it shows beside it.
 */
export function openInbox(api: DockviewApi): void {
  const params: PanelParams = { kind: "inbox" };
  const agent = api.getPanel(panelId({ kind: "agent" }));
  if (api.getPanel(panelId(params)) || !agent) {
    if (!agent && groupsOf(api, "right").length === 0) addRight(api, params);
    else openPanel(api, params);
    return;
  }
  if (!agent.group.api.isVisible) agent.group.api.setVisible(true);
  api.addPanel({
    id: panelId(params),
    component: params.kind,
    title: panelTitle(params),
    params,
    position: { referenceGroup: agent.group, direction: "above" },
    initialHeight: inboxHeight,
  });
}

/** Shows a dockable panel the URL asks for (`?panel=`), where its kind goes. */
export function showPanel(api: DockviewApi, kind: PanelKind): void {
  if (kind === "agent") openAgent(api);
  else if (kind === "inbox") openInbox(api);
  else openPanel(api, { kind });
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
    if (area === "left") {
      addLeft(api);
      addFiles(api);
    } else if (area === "right") addRight(api);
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
  for (const group of api.groups) {
    if (group.panels.length === 0 && group.id !== mainGroupId && group.id !== bottomGroupId) {
      api.removeGroup(group);
    }
  }
}

function addLeft(api: DockviewApi): void {
  const params: PanelParams = { kind: "workspaces" };
  const tree = api.addPanel({
    id: panelId(params),
    component: params.kind,
    title: panelTitle(params),
    params,
    position: { direction: "left" },
    initialWidth: leftWidth,
  });
  // The tree draws its own header (Relay): a tab strip above it would say "Workspaces" twice.
  tree.group.header.hidden = true;
}

/** The Files panel below the workspace tree, with the Changes panel behind it in its group. */
function addFiles(api: DockviewApi): void {
  const tree = api.getPanel("workspaces");
  const files: PanelParams = { kind: "files" };
  const filesPanel = api.addPanel({
    id: panelId(files),
    component: files.kind,
    title: panelTitle(files),
    params: files,
    position: tree ? { referenceGroup: tree.group, direction: "below" } : { direction: "left" },
    initialHeight: filesHeight,
    inactive: true,
  });
  const changes: PanelParams = { kind: "changes" };
  api.addPanel({
    id: panelId(changes),
    component: changes.kind,
    title: panelTitle(changes),
    params: changes,
    position: { referenceGroup: filesPanel.group },
    inactive: true,
  });
}

function addRight(api: DockviewApi, params: PanelParams = { kind: "agent" }): void {
  api.addPanel({
    id: panelId(params),
    component: params.kind,
    title: panelTitle(params),
    params,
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
