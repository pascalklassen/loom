// The sidebar's tree from the keyboard: one Tab stop, then ↑ ↓ (Home, End)
// between the rows that show, ← → to fold and unfold or step out to the row
// above, and Enter to open. Tab goes on to the row's own "…" and "+". Shift+F10
// and the Menu key open the row's menu, as the browser sends them. Moving a row
// among its like is an action (`tree.moveUp` in keyboard/actions.ts).

import type { KeyboardEvent } from "react";

export interface TreeKeyHandlers {
  setUnfolded: (key: string, unfolded: boolean) => void;
}

const rowSelector = "[data-tree-item]";

export function onTreeKeyDown(event: KeyboardEvent<HTMLElement>, handlers: TreeKeyHandlers): void {
  const target = event.target as HTMLElement;
  const key = target.dataset["treeItem"];
  if (!key) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(rowSelector)];
  const at = rows.indexOf(target);
  const unfolded = target.getAttribute("aria-expanded");
  const focus = (element: HTMLElement | undefined) => {
    if (!element) return;
    event.preventDefault();
    element.focus();
  };
  const fold = (to: boolean) => {
    event.preventDefault();
    handlers.setUnfolded(key, to);
  };

  if (event.altKey || event.ctrlKey || event.metaKey) return;

  switch (event.key) {
    case "ArrowDown":
      return focus(rows[at + 1]);
    case "ArrowUp":
      return focus(rows[at - 1]);
    case "Home":
      return focus(rows[0]);
    case "End":
      return focus(rows.at(-1));
    case "ArrowRight":
      if (unfolded === "false") return fold(true);
      if (unfolded === "true") return focus(rows[at + 1]);
      return;
    case "ArrowLeft":
      if (unfolded === "true") return fold(false);
      // The row this one is under.
      return focus(
        target.closest("ul")?.closest("li")?.querySelector<HTMLElement>(rowSelector) ?? undefined,
      );
  }
}
