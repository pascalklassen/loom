// The workspace tree from the keyboard: one Tab stop, then ↑ ↓ (Home, End)
// between Project headers and Workspaces, ← → to fold and unfold or step out
// to the Project, Enter to open, and Alt+↑ ↓ to move the item. Shift+F10 and
// the Menu key open the item's own right-click menu, as the browser sends them.

import type { KeyboardEvent } from "react";

export interface TreeKeyHandlers {
  isFolded: (projectId: string) => boolean;
  setFolded: (projectId: string, folded: boolean) => void;
  /** Moves a Project or a live Workspace a place; Closed rows don't move. */
  move: (
    item: { kind: "project" | "workspace"; id: string; projectId: string },
    by: -1 | 1,
  ) => void;
}

/** Each item's key, kind and Project, as the rows set them. */
interface TreeItem {
  element: HTMLElement;
  key: string;
  kind: string;
  projectId: string;
}

function itemOf(element: HTMLElement): TreeItem {
  return {
    element,
    key: element.dataset["treeItem"] ?? "",
    kind: element.dataset["treeKind"] ?? "",
    projectId: element.dataset["treeProject"] ?? "",
  };
}

export function onTreeKeyDown(event: KeyboardEvent<HTMLElement>, handlers: TreeKeyHandlers): void {
  const target = event.target as HTMLElement;
  if (!target.matches("[data-tree-item]")) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-tree-item]")];
  const at = items.indexOf(target);
  const item = itemOf(target);
  const focus = (element: HTMLElement | undefined) => {
    if (!element) return;
    event.preventDefault();
    element.focus();
  };

  if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    if (item.kind !== "project" && item.kind !== "workspace") return;
    event.preventDefault();
    handlers.move(
      { kind: item.kind, id: item.key.slice(2), projectId: item.projectId },
      event.key === "ArrowUp" ? -1 : 1,
    );
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return;

  switch (event.key) {
    case "ArrowDown":
      return focus(items[at + 1]);
    case "ArrowUp":
      return focus(items[at - 1]);
    case "Home":
      return focus(items[0]);
    case "End":
      return focus(items.at(-1));
    case "ArrowRight":
      if (item.kind !== "project") return;
      if (handlers.isFolded(item.projectId)) {
        event.preventDefault();
        handlers.setFolded(item.projectId, false);
        return;
      }
      return focus(
        items[at + 1] &&
          itemOf(items[at + 1]!).projectId === item.projectId &&
          itemOf(items[at + 1]!).kind !== "project"
          ? items[at + 1]
          : undefined,
      );
    case "ArrowLeft":
      if (item.kind === "project") {
        if (!handlers.isFolded(item.projectId)) {
          event.preventDefault();
          handlers.setFolded(item.projectId, true);
        }
        return;
      }
      return focus(
        items.find(
          (candidate) =>
            candidate.dataset["treeKind"] === "project" &&
            candidate.dataset["treeProject"] === item.projectId,
        ),
      );
  }
}
