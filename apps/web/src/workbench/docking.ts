// What the person does to the layout's groups by menu and by divider
// (docs/decisions/ui-and-editor.md, The workbench): split, join and reorder
// tabs, move groups, focus a group and equalize a split. Every drag dockview
// does has one of these as its menu equivalent; keyboard actions can call them
// too. dockview's free core does the moving; Loom decides what each one means.

import type { PanelParams } from "@loom/contract";
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel, Position } from "dockview-react";
import { addLoomPanel, groupFor } from "./dock.ts";
import { panelId } from "./panel-kinds.ts";

/** Where a group lies from another, as the menus say it. */
export type Side = "left" | "right" | "up" | "down";
export const sides: readonly Side[] = ["left", "right", "up", "down"];

const edgeOf: Record<Side, Position> = { left: "left", right: "right", up: "top", down: "bottom" };

/** Where a side's group lies, in words: "on the left", "above". */
export const sidePlaces: Record<Side, string> = {
  left: "on the left",
  right: "on the right",
  up: "above",
  down: "below",
};

/** The same words starting a menu item: "On the left", "Up". */
export function capitalized(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A tab can leave its group for a new one only when something stays behind. */
export function canSplit(panel: IDockviewPanel): boolean {
  return panel.group.panels.length > 1;
}

/**
 * Split right or down: the tab leaves its group for a new group on that side
 * of it, and the keyboard goes with it, whether a key or a menu asked.
 */
export function splitTab(panel: IDockviewPanel, side: "right" | "down"): void {
  if (!canSplit(panel)) return;
  panel.api.moveTo({ group: panel.group, position: edgeOf[side] });
  focusInside(panel.group);
}

/**
 * The group next to `group` on `side` that tabs can join: one that shows and
 * has a tab strip (the workspace tree's group has none).
 */
export function neighbour(
  api: DockviewApi,
  group: DockviewGroupPanel,
  side: Side,
): DockviewGroupPanel | undefined {
  const next = api.adjacentGroupInDirection(group, side);
  const found = next && api.groups.find((candidate) => candidate.id === next.id);
  return found && found.api.isVisible && !found.header.hidden ? found : undefined;
}

/** The group a tab or a group can go to on `side`: none while `group` is focused. */
export function groupOnSide(
  api: DockviewApi,
  group: DockviewGroupPanel,
  side: Side,
): DockviewGroupPanel | undefined {
  return isFocused(group) ? undefined : neighbour(api, group, side);
}

/**
 * Joins a tab to another group, as a drop on that group's centre does: it
 * goes last, shows, and the keyboard goes with it.
 */
export function joinGroup(panel: IDockviewPanel, target: DockviewGroupPanel): void {
  if (target === panel.group) return;
  panel.api.moveTo({ group: target, position: "center", index: target.panels.length });
  panel.api.setActive();
  focusInside(target);
}

/** Moves a tab `by` places along its strip, as a drop between two tabs does. */
export function moveTabBy(panel: IDockviewPanel, by: -1 | 1): void {
  const group = panel.group;
  const index = group.panels.indexOf(panel) + by;
  if (index < 0 || index >= group.panels.length) return;
  panel.api.moveTo({ group, index });
}

/** Moves a whole group to the far side of its neighbour, as a drop on that neighbour's edge does. */
export function moveGroup(api: DockviewApi, group: DockviewGroupPanel, side: Side): void {
  const target = neighbour(api, group, side);
  if (target) group.api.moveTo({ group: target, position: edgeOf[side] });
}

/** Moves every tab of a group into its neighbour, as a drop on that neighbour's centre does. */
export function joinNeighbour(api: DockviewApi, group: DockviewGroupPanel, side: Side): void {
  const target = neighbour(api, group, side);
  if (target) group.api.moveTo({ group: target, position: "center" });
}

/**
 * The groups the keyboard moves between, in reading order (left to right,
 * then top to bottom): the ones on screen that hold something, and with
 * `tabsOnly` only those of them that show a tab strip, the ones a tab can
 * join. An empty group, such as the default layout's bottom area, is passed
 * over. In focus, only the focused group.
 */
export function groupsInOrder(
  api: DockviewApi,
  { tabsOnly = false }: { tabsOnly?: boolean } = {},
): DockviewGroupPanel[] {
  const focused = api.groups.find(isFocused);
  if (focused) return [focused];
  return api.groups
    .filter((group) => group.api.isVisible)
    .filter((group) => group.panels.length > 0 && !(tabsOnly && group.header.hidden))
    .map((group) => ({ group, box: group.element.getBoundingClientRect() }))
    .toSorted((a, b) => a.box.left - b.box.left || a.box.top - b.box.top)
    .map(({ group }) => group);
}

/** The group `by` places after `group` in reading order, wrapping; undefined when there is no other. */
function groupBeside(
  groups: readonly DockviewGroupPanel[],
  group: DockviewGroupPanel | undefined,
  by: -1 | 1,
): DockviewGroupPanel | undefined {
  const at = group ? groups.indexOf(group) : -1;
  if (at === -1) return by === 1 ? groups[0] : groups.at(-1);
  const next = groups[(at + by + groups.length) % groups.length];
  return next === group ? undefined : next;
}

/** Moves the keyboard to the next or previous group, as a click in it would. */
export function focusGroupBy(api: DockviewApi, by: -1 | 1): void {
  const next = groupBeside(groupsInOrder(api), api.activeGroup, by);
  if (next) focusInside(next);
}

/** Shows the next or previous tab of the tab's group, wrapping, as a click on it would. */
export function showTabBy(panel: IDockviewPanel, by: -1 | 1): void {
  const panels = panel.group.panels;
  if (panels.length < 2) return;
  const next = panels[(panels.indexOf(panel) + by + panels.length) % panels.length];
  if (!next) return;
  next.api.setActive();
  focusInside(next.group);
}

/** Moves a tab into the next or previous group a tab can join, as a drop on its centre does. */
export function moveTabToGroupBy(api: DockviewApi, panel: IDockviewPanel, by: -1 | 1): void {
  const target = groupBeside(groupsInOrder(api, { tabsOnly: true }), panel.group, by);
  if (target) joinGroup(panel, target);
}

/** Whether `moveTabToGroupBy` has somewhere to go. */
export function canMoveTabToGroup(api: DockviewApi, panel: IDockviewPanel): boolean {
  return groupsInOrder(api, { tabsOnly: true }).some((group) => group !== panel.group);
}

const focusable = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "textarea:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/**
 * Makes a group the active one and puts the keyboard in it: on the first
 * thing its shown panel lets the keyboard reach (an editor, a list), else on
 * its active tab.
 */
export function focusInside(group: DockviewGroupPanel): void {
  group.api.setActive();
  const content = group.element.querySelector(".dv-content-container");
  const target =
    content?.querySelector<HTMLElement>(focusable) ??
    group.element.querySelector<HTMLElement>(".dv-tab.dv-active-tab");
  target?.focus();
}

/** A step of resizing a group from the keyboard, in pixels. */
export const resizeStep = 48;

/** Makes a group wider or narrower (`width`), or taller or shorter (`height`), as dragging its divider does. */
export function resizeGroup(
  group: DockviewGroupPanel,
  along: "width" | "height",
  by: number,
): void {
  const now = along === "width" ? group.api.width : group.api.height;
  group.api.setSize({ [along]: Math.max(0, now + by) });
}

/** Whether a group fills the workbench alone. */
export function isFocused(group: DockviewGroupPanel): boolean {
  return group.api.isMaximized();
}

/** Focuses a group, or leaves focus when one is focused. */
export function toggleFocus(api: DockviewApi, group: DockviewGroupPanel | undefined): void {
  if (api.hasMaximizedGroup()) api.exitMaximizedGroup();
  else if (group && api.groups.length > 1) group.api.maximize();
}

/** Leaves focus; false when no group was focused. */
export function leaveFocus(api: DockviewApi): boolean {
  if (!api.hasMaximizedGroup()) return false;
  api.exitMaximizedGroup();
  return true;
}

/**
 * Makes the two sides of a divider the same size. It drags the divider
 * itself, so dockview keeps every group's minimum size and reports the
 * change as if the person had dragged it, which saves the layout.
 */
export function equalizeAt(sash: HTMLElement): void {
  const split = sash.closest(".dv-split-view-container");
  const views = split?.querySelector(":scope > .dv-view-container");
  if (!split || !views) return;
  const across = split.classList.contains("dv-horizontal") ? "x" : "y";
  const box = sash.getBoundingClientRect();
  const at = across === "x" ? box.left + box.width / 2 : box.top + box.height / 2;
  const spans = [...views.children]
    .map((view) => view.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) =>
      across === "x"
        ? { start: rect.left, end: rect.right }
        : { start: rect.top, end: rect.bottom },
    );
  const closest = (distance: (span: { start: number; end: number }) => number) =>
    spans.toSorted((a, b) => distance(a) - distance(b))[0];
  const before = closest((span) => Math.abs(span.end - at));
  const after = closest((span) => Math.abs(span.start - at));
  if (!before || !after || before === after) return;
  const by = Math.round((after.end - after.start - (before.end - before.start)) / 2);
  if (by === 0) return;
  dragDivider(sash, across, by);
}

/**
 * Equalizes the split a group sits in, by menu: the divider after it, or
 * before it when it is the last of its split.
 */
export function equalizeAround(group: DockviewGroupPanel): void {
  const view = group.element.closest(".dv-view");
  const split = view?.closest(".dv-split-view-container");
  if (!view || !split) return;
  const across = split.classList.contains("dv-horizontal") ? "x" : "y";
  const rect = view.getBoundingClientRect();
  const sashes = [...split.querySelectorAll<HTMLElement>(":scope > .dv-sash-container > .dv-sash")]
    .map((sash) => ({ sash, box: sash.getBoundingClientRect() }))
    .filter(({ box }) => box.width > 0 && box.height > 0);
  const near = (edge: number) =>
    sashes.find(({ box }) => {
      const at = across === "x" ? box.left + box.width / 2 : box.top + box.height / 2;
      return Math.abs(at - edge) <= 4;
    })?.sash;
  const sash =
    near(across === "x" ? rect.right : rect.bottom) ?? near(across === "x" ? rect.left : rect.top);
  if (sash) equalizeAt(sash);
}

function dragDivider(sash: HTMLElement, across: "x" | "y", by: number): void {
  const box = sash.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const at = (dx: number, dy: number): PointerEventInit => ({
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    isPrimary: true,
    button: 0,
    clientX: x + dx,
    clientY: y + dy,
  });
  const document = sash.ownerDocument;
  sash.dispatchEvent(new PointerEvent("pointerdown", at(0, 0)));
  const end = across === "x" ? at(by, 0) : at(0, by);
  document.dispatchEvent(new PointerEvent("pointermove", end));
  document.dispatchEvent(new PointerEvent("pointerup", end));
}

/**
 * Opens a tab beside the main area's active group, in a new group on its
 * right: a tree file's "Open to the side". A tab open already moves there,
 * unless it is the only tab of its group.
 */
export function openToTheSide(api: DockviewApi, params: PanelParams): void {
  const existing = api.getPanel(panelId(params));
  if (existing) {
    if (canSplit(existing)) splitTab(existing, "right");
    existing.api.setActive();
    return;
  }
  const group = groupFor(api, "main");
  addLoomPanel(api, params, {
    position: group ? { referenceGroup: group, direction: "right" } : { direction: "right" },
  });
}
