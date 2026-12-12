// Loom's tab rules on top of dockview (docs/decisions/ui-and-editor.md, Tabs):
// preview tabs, which the next preview replaces; keeping a tab; pinned tabs,
// which sit at the front of their group; and the tab menu's closing. dockview
// keeps the tabs; Loom decides what opening, keeping and pinning do to them,
// and records it in the panel's params, so a stored layout keeps it.

import type { PanelParams } from "@loom/contract";
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import { groupFor, openPanel } from "./dock.ts";
import { isTab, panelId, panelKinds, panelParamsOf, panelTitle } from "./panel-kinds.ts";

/**
 * Opens a tab. A preview goes where the group's preview is, replacing it; a
 * tab that is open already is focused, and kept when the open isn't a preview.
 */
export function openTabIn(api: DockviewApi, params: PanelParams): IDockviewPanel {
  const existing = api.getPanel(panelId(params));
  if (existing) {
    if (!params.preview) keepTab(existing);
    return openPanel(api, params);
  }
  if (!params.preview || !isTab(params.kind) || panelKinds[params.kind].single) {
    return openPanel(api, { ...params, preview: undefined });
  }
  const group = groupFor(api, "main");
  const replaced = group?.panels.find((panel) => panelParamsOf(panel.params)?.preview);
  if (!group || !replaced) return openPanel(api, params);
  const opened = api.addPanel({
    id: panelId(params),
    component: params.kind,
    title: panelTitle(params),
    params,
    position: { referenceGroup: group, index: group.panels.indexOf(replaced) },
  });
  replaced.api.close();
  return opened;
}

/** A preview tab becomes a kept one, which the next preview leaves alone. */
export function keepTab(panel: IDockviewPanel): void {
  if (panelParamsOf(panel.params)?.preview) panel.api.updateParameters({ preview: undefined });
}

/** Pins a tab: it is kept, and moves to the end of the pinned tabs at the front. */
export function pinTab(panel: IDockviewPanel): void {
  const group = panel.group;
  const front = pinnedOf(group).filter((other) => other !== panel).length;
  panel.api.updateParameters({ pinned: true, preview: undefined });
  moveWithin(panel, group, front);
}

/** Unpins a tab: it moves to just after the tabs still pinned. */
export function unpinTab(panel: IDockviewPanel): void {
  const group = panel.group;
  panel.api.updateParameters({ pinned: undefined });
  moveWithin(panel, group, pinnedOf(group).filter((other) => other !== panel).length);
}

export function isPinned(panel: IDockviewPanel): boolean {
  return panelParamsOf(panel.params)?.pinned === true;
}

export function isPreview(panel: IDockviewPanel): boolean {
  return panelParamsOf(panel.params)?.preview === true;
}

/** Closes the group's other tabs; pinned tabs stay. */
export function closeOtherTabs(panel: IDockviewPanel): void {
  const closing = panel.group.panels.filter((other) => other !== panel && !isPinned(other));
  for (const other of closing) other.api.close();
}

/** Closes the tabs after this one in its group; pinned tabs stay. */
export function closeTabsToTheRight(panel: IDockviewPanel): void {
  const panels = panel.group.panels;
  const closing = panels.slice(panels.indexOf(panel) + 1).filter((other) => !isPinned(other));
  for (const other of closing) other.api.close();
}

/** Whether closing to the right would close anything. */
export function hasTabsToTheRight(panel: IDockviewPanel): boolean {
  const panels = panel.group.panels;
  return panels.slice(panels.indexOf(panel) + 1).some((other) => !isPinned(other));
}

/** Whether closing the others would close anything. */
export function hasOtherTabs(panel: IDockviewPanel): boolean {
  return panel.group.panels.some((other) => other !== panel && !isPinned(other));
}

function pinnedOf(group: DockviewGroupPanel): IDockviewPanel[] {
  return group.panels.filter(isPinned);
}

function moveWithin(panel: IDockviewPanel, group: DockviewGroupPanel, index: number): void {
  if (group.panels.indexOf(panel) === index) return;
  panel.api.moveTo({ group, index });
}
