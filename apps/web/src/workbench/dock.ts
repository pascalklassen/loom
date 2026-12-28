// What the workbench does to dockview: the default layout, opening a panel,
// and showing or hiding an area. dockview owns groups, splits and the JSON;
// Loom decides where each kind of panel goes.

import type {
  AddPanelOptions,
  DockviewApi,
  DockviewGroupPanel,
  IDockviewPanel,
} from "dockview-react";
import {
  panelId,
  panelKinds,
  panelParamsOf,
  panelTitle,
  type Area,
  type CodeParams,
} from "./panel-kinds.ts";

/** Groups the default layout names, so tabs and the reserved bottom area can find them. */
export const mainGroupId = "main";
export const bottomGroupId = "bottom";

/** Relay's proportions, in pixels a 1440 wide window gives them. */
const leftWidth = 260;
const bottomHeight = 220;
/** The left area's panels, in the top bar's order; one shows at a time. */
export const leftPanels = ["files", "changes"] as const;
export type LeftPanel = (typeof leftPanels)[number];

/**
 * The default layout: the left area, showing Files with Changes behind it for
 * the top bar to switch to; editor groups beside it; and an empty group below
 * them kept for the terminal and Preview.
 */
export function applyDefaultLayout(api: DockviewApi): void {
  api.clear();
  const left = addLeft(api);
  api.addGroup({ id: mainGroupId, referenceGroup: left, direction: "right" });
  addBottom(api);
  // A split shares the width evenly; the left area takes its own.
  left.api.setSize({ width: leftWidth });
  api.getGroup(mainGroupId)?.api.setActive();
}

/**
 * Brings a layout kept by an older build into this one's shape: what is a page
 * of its own now leaves it, and the left area's panels join one group without
 * a tab strip.
 */
export function normalizeLayout(api: DockviewApi): void {
  const gone = api.panels.filter((panel) => !panelParamsOf(panel.params));
  const groups = groupsOf(api, "left");
  // The left area may have held only what has gone, the workspace tree say.
  const target = groups[0] ?? gone.find(({ id }) => id === "workspaces" || id === "threads")?.group;
  if (target) {
    for (const group of groups) {
      if (group === target) continue;
      // A copy: moving a panel takes it out of the group's own list.
      for (const panel of group.panels.slice()) {
        panel.api.moveTo({ group: target, skipSetActive: true });
      }
    }
    target.header.hidden = true;
    for (const kind of leftPanels) {
      if (api.getPanel(kind)) continue;
      addLoomPanel(api, { kind }, { position: { referenceGroup: target }, inactive: true });
    }
  }
  for (const panel of gone) panel.api.close();
  dropEmptyGroups(api);
}

/** Where a new panel goes, and how big it starts. */
export type Placement = Pick<
  AddPanelOptions,
  "position" | "inactive" | "initialWidth" | "initialHeight"
>;

/** Adds Loom's panel for `params`: its id, component and title follow from them. */
export function addLoomPanel(
  api: DockviewApi,
  params: CodeParams,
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
export function openPanel(api: DockviewApi, params: CodeParams): IDockviewPanel {
  const id = panelId(params);
  const existing = api.getPanel(id);
  if (existing) {
    if (!existing.group.api.isVisible) existing.group.api.setVisible(true);
    existing.api.setActive();
    return existing;
  }
  const area = panelKinds[params.kind].area;
  const group = groupFor(api, area);
  return addLoomPanel(
    api,
    params,
    group
      ? { position: { referenceGroup: group } }
      : { position: { direction: area === "left" ? "left" : "right" } },
  );
}

/**
 * The group a new panel of `area` joins: for a tab, the active group when it
 * is in the main area, else the main group; for a tool, its area's group.
 */
export function groupFor(api: DockviewApi, area: Area): DockviewGroupPanel | undefined {
  const groups = groupsOf(api, area);
  if (area === "main") return groups.find((group) => group === api.activeGroup) ?? groups[0];
  return groups[0];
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
 * The left area: one group holding Files and, behind it, Changes. The top bar
 * switches between them, so the group shows no tab strip; each panel draws its
 * own header.
 */
function addLeft(api: DockviewApi): DockviewGroupPanel {
  const files = addLoomPanel(
    api,
    { kind: "files" },
    { position: { direction: "left" }, initialWidth: leftWidth },
  );
  files.group.header.hidden = true;
  addLoomPanel(
    api,
    { kind: "changes" },
    { position: { referenceGroup: files.group }, inactive: true },
  );
  return files.group;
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
