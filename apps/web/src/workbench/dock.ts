// What the workbench does to dockview: bringing an older layout into shape, and
// opening a tab. dockview owns groups, splits and the JSON; Loom decides where a
// tab goes. A group goes with its last tab, so an empty Code holds no group.

import type {
  AddPanelOptions,
  DockviewApi,
  DockviewGroupPanel,
  IDockviewPanel,
} from "dockview-react";
import { panelId, panelParamsOf, panelTitle, type CodeParams } from "./panel-kinds.ts";

/**
 * Brings a layout kept by an older build into this one's shape: what is in the
 * right sidebar or a page of its own now leaves it, and so do the groups that
 * held nothing else.
 */
export function normalizeLayout(api: DockviewApi): void {
  // Copies: closing a panel, or a group, takes it out of the list.
  for (const panel of api.panels.slice()) {
    const params = panelParamsOf(panel.params);
    if (!params) panel.api.close();
    // The title is kept with the layout, in the language of that time.
    else if (panel.title !== panelTitle(params)) panel.api.setTitle(panelTitle(params));
  }
  for (const group of api.groups.slice()) {
    if (group.panels.length === 0) api.removeGroup(group);
    else group.header.hidden = false;
  }
}

/** Where a new tab goes. */
export type Placement = Pick<AddPanelOptions, "position">;

/** Adds Loom's tab for `params`: its id, component and title follow from them. */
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

/** Opens `params`: a tab open already is focused, a new one goes last in the active group. */
export function openPanel(api: DockviewApi, params: CodeParams): IDockviewPanel {
  const existing = api.getPanel(panelId(params));
  if (existing) {
    existing.api.setActive();
    return existing;
  }
  const group = groupFor(api);
  return addLoomPanel(api, params, group ? { position: { referenceGroup: group } } : {});
}

/** The group a new tab joins: the active one, else the first; none while nothing is open. */
export function groupFor(api: DockviewApi): DockviewGroupPanel | undefined {
  return api.activeGroup ?? api.groups[0];
}
