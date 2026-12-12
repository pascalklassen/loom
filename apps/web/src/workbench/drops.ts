// One native drag system (docs/decisions/ui-and-editor.md, The workbench):
// drags carry Loom's own data types, and a drop target takes only those (and
// OS files), never bare `text/plain`. dockview moves its own tabs and groups;
// what it doesn't own reaches the layout through `dropHandlers`.

import type {
  DockviewApi,
  DockviewDidDropEvent,
  DockviewGroupPanel,
  DockviewDndOverlayEvent,
  IDockviewPanel,
} from "dockview-react";
import { panelParamsOf, panelId } from "./panel-kinds.ts";

/** A tab being dragged: its id, as the URL names it (`file:src/app.ts`). */
export const loomTabType = "application/x-loom-tab";
/** A file being dragged from the Files panel: its path in the checkout. */
export const loomPathType = "application/x-loom-path";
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

/**
 * Drops into the layout that dockview doesn't own, by the Loom type they
 * carry: a handler gets the dragged value and where it was dropped (the
 * group, and the edge or centre of it). The tree's files are the first
 * (plan step 8.14): `[loomPathType]: (api, path, drop) => ...`.
 */
export type DropHandler = (api: DockviewApi, value: string, drop: DockviewDidDropEvent) => void;
export const dropHandlers: Partial<Record<string, DropHandler>> = {};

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
