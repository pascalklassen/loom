// One native drag system (docs/decisions/ui-and-editor.md, The workbench):
// drags carry Loom's own data types, and a drop target takes only those (and
// OS files), never bare `text/plain`. dockview moves its own tabs and groups;
// what it doesn't own reaches the layout through `dropHandlers`.

import type {
  DockviewApi,
  DockviewDidDropEvent,
  DockviewGroupPanel,
  DockviewDndOverlayEvent,
  DockviewWillShowOverlayLocationEvent,
  IDockviewPanel,
} from "dockview-react";
import type { PanelParams } from "@loom/contract";
import { fileTabOf, panelParamsOf, panelId, panelTitle } from "./panel-kinds.ts";
import { keepTab } from "./tabs.ts";

/** A tab being dragged: its id, as the URL names it (`file:src/app.ts`). */
export const loomTabType = "application/x-loom-tab";
/** A file being dragged from the Files panel: its path in the checkout. */
export const loomPathType = "application/x-loom-path";
/** Lines of a file dragged from its editor: `{path, start, end}` as JSON. */
export const loomSelectionType = "application/x-loom-selection";
/** A group being dragged by its grip or its strip: the group's id. */
export const loomGroupType = "application/x-loom-group";

/** Marks a tab drag with Loom's type, so drop targets outside the layout know it. */
export function markTabDrag(event: DragEvent | PointerEvent, panel: IDockviewPanel): void {
  const params = panelParamsOf(panel.params);
  if (!(event instanceof DragEvent) || !event.dataTransfer || !params) return;
  event.dataTransfer.setData(loomTabType, panelId(params));
}

/** Marks a group drag with Loom's type. */
export function markGroupDrag(event: DragEvent | PointerEvent, group: DockviewGroupPanel): void {
  if (!(event instanceof DragEvent) || !event.dataTransfer) return;
  event.dataTransfer.setData(loomGroupType, group.id);
}

/** Marks a drag of a file from the Files panel with Loom's type: its path in the checkout. */
export function markPathDrag(event: DragEvent, path: string): void {
  if (!event.dataTransfer) return;
  event.dataTransfer.setData(loomPathType, path);
  // The tree moves rows; Loom's targets copy (the composer) or open (the layout).
  event.dataTransfer.effectAllowed = "copyMove";
}

/**
 * Drops into the layout that dockview doesn't own, by the Loom type they
 * carry: a handler gets the dragged value and where it was dropped (the
 * group, and the edge or centre of it).
 */
export type DropHandler = (api: DockviewApi, value: string, drop: DockviewDidDropEvent) => void;
export const dropHandlers: Partial<Record<string, DropHandler>> = {
  // A file from the tree (plan step 8.14) opens where it was dropped, as a kept tab: on a
  // group's edge in a new group there, on its centre or its tab strip in that group.
  [loomPathType]: (api, path, drop) => openDropped(api, fileTabOf(path), drop),
};

const directions = {
  top: "above",
  bottom: "below",
  left: "left",
  right: "right",
  center: "within",
} as const;

/** Opens a tab where a drop landed; one open already moves there. */
function openDropped(api: DockviewApi, params: PanelParams, drop: DockviewDidDropEvent): void {
  const group = drop.group;
  const existing = api.getPanel(panelId(params));
  if (existing) {
    if (group) {
      existing.api.moveTo({ group, position: drop.position, index: drop.index });
      keepTab(existing);
    }
    existing.api.setActive();
    return;
  }
  api.addPanel({
    id: panelId(params),
    component: params.kind,
    title: panelTitle(params),
    params,
    position: group
      ? drop.position === "center"
        ? { referenceGroup: group, index: drop.index }
        : { referenceGroup: group, direction: directions[drop.position] }
      : { direction: directions[drop.position] === "within" ? "right" : directions[drop.position] },
  });
}

/** Marks an element that takes drops of its own (the agent composer): the layout leaves it alone. */
export const ownDropAttribute = "data-own-drop";

/**
 * dockview is about to light a drop zone: not over an element that takes the
 * drop itself, such as the composer inside the Agent panel. dockview listens
 * on its groups in the capture phase, so the composer can't stop it alone.
 */
export function keepOffOwnDrops(event: DockviewWillShowOverlayLocationEvent): void {
  const target = event.nativeEvent.target;
  if (target instanceof Element && target.closest(`[${ownDropAttribute}]`)) {
    event.preventDefault();
  }
}

/** dockview asks whether to show its drop zones for a drag it doesn't own: only for Loom's types. */
export function acceptUnhandledDrag(event: DockviewDndOverlayEvent): void {
  const types = event.nativeEvent instanceof DragEvent ? event.nativeEvent.dataTransfer?.types : [];
  if (types?.some((type) => dropHandlers[type])) event.accept();
}

/** A drop dockview accepted but doesn't own: the handler of its first Loom type takes it. */
export function dropIntoLayout(api: DockviewApi, drop: DockviewDidDropEvent): void {
  const transfer = drop.nativeEvent instanceof DragEvent ? drop.nativeEvent.dataTransfer : null;
  for (const type of transfer?.types ?? []) {
    const handler = dropHandlers[type];
    if (handler) {
      handler(api, transfer!.getData(type), drop);
      return;
    }
  }
}
