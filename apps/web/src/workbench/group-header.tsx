// A group's header around its tabs (Relay): a dotted grip at the front, which
// drags the whole group; "+" right after the last tab, for a new tab of a
// kind it offers (a thread, for now); and at the end Focus and the group's
// menu. The menu does by click what a drag does: split, move the group, join a
// neighbour, focus, equalize the split and close.

import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import {
  LocalSelectionTransfer,
  PanelTransfer,
  type DockviewApi,
  type DockviewGroupPanel,
  type IDockviewHeaderActionsProps,
} from "dockview-react";
import {
  Ellipsis,
  GripVertical,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Plus,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCloseTabs } from "./close-tabs.tsx";
import {
  canSplit,
  capitalized,
  equalizeAround,
  groupOnSide,
  isFocused,
  joinNeighbour,
  moveGroup,
  sidePlaces,
  sides,
  splitTab,
  toggleFocus,
  type Side,
} from "./docking.ts";
import { areaOf, openThreadDraft } from "./dock.ts";
import { markGroupDrag } from "./drops.ts";

/** Whether the group is focused, kept current as focus comes and goes. */
function useFocused(containerApi: DockviewApi, group: DockviewGroupPanel): boolean {
  const [focused, setFocused] = useState(() => isFocused(group));
  useEffect(() => {
    const subscription = containerApi.onDidMaximizedGroupChange(() => setFocused(isFocused(group)));
    return () => subscription.dispose();
  }, [containerApi, group]);
  return focused;
}

/**
 * The grip: dragging it drags the whole group, as dragging the strip's empty
 * end does. It hands dockview the same transfer its own strip does.
 */
export function GroupGrip({ containerApi, group, panels }: IDockviewHeaderActionsProps) {
  const grip = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = grip.current;
    if (!element) return;
    const transfer = LocalSelectionTransfer.getInstance<PanelTransfer>();
    const start = (event: DragEvent) => {
      if (!event.dataTransfer) return;
      event.dataTransfer.effectAllowed = "move";
      markGroupDrag(event, group);
      transfer.setData(
        [new PanelTransfer(containerApi.id, group.id, null)],
        PanelTransfer.prototype,
      );
    };
    // After the drop has been handled: dockview reads the transfer in its drop listeners.
    const end = () => setTimeout(() => transfer.clearData(PanelTransfer.prototype));
    element.addEventListener("dragstart", start);
    element.addEventListener("dragend", end);
    return () => {
      element.removeEventListener("dragstart", start);
      element.removeEventListener("dragend", end);
    };
  }, [containerApi, group]);
  if (panels.length === 0) return null;
  return (
    // Not focusable: the group's menu moves it from the keyboard.
    <span
      ref={grip}
      draggable
      aria-hidden
      data-group-grip
      title="Drag to move the group"
      className="flex h-full w-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground hover:text-foreground active:cursor-grabbing"
    >
      <GripVertical className="size-3.5" />
    </span>
  );
}

/**
 * "+" right after an editor group's last tab: a menu of the tabs it can
 * start, opened in this group. A thread is the one kind for now; terminals
 * join it when Loom has them.
 */
export function NewTabButton({ containerApi, group }: IDockviewHeaderActionsProps) {
  if (areaOf(group) !== "main") return null;
  return (
    <div className="flex h-full items-center px-1">
      {/* Not modal: the tabs and the thread beside it stay readable while it is open. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="New tab">
            <Plus />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => openThreadDraft(containerApi, group)}>
            <MessageSquarePlus />
            New thread
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Focus and the group's menu, at the end of its header. */
export function GroupActions({
  containerApi,
  group,
  panels,
  activePanel,
}: IDockviewHeaderActionsProps) {
  const focused = useFocused(containerApi, group);
  const closeTabs = useCloseTabs();
  if (panels.length === 0) return null;
  const alone = containerApi.groups.length < 2;
  return (
    <div className="flex h-full items-center gap-0.5 px-1">
      <Button
        variant="toggle"
        size="icon-sm"
        aria-label="Focus group"
        aria-pressed={focused}
        disabled={alone && !focused}
        onClick={() => toggleFocus(containerApi, group)}
      >
        {focused ? <Minimize2 /> : <Maximize2 />}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Group menu">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" aria-label="Group menu">
          <DropdownMenuItem
            disabled={!activePanel || !canSplit(activePanel)}
            onSelect={() => activePanel && splitTab(activePanel, "right")}
          >
            Split right
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!activePanel || !canSplit(activePanel)}
            onSelect={() => activePanel && splitTab(activePanel, "down")}
          >
            Split down
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={alone && !focused}
            onSelect={() => toggleFocus(containerApi, group)}
          >
            {focused ? "Leave focus" : "Focus group"}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={focused || alone} onSelect={() => equalizeAround(group)}>
            Equal sizes
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <SideMenu
            label="Move group"
            words={(side) => capitalized(side)}
            has={(side) => groupOnSide(containerApi, group, side) !== undefined}
            onSide={(side) => moveGroup(containerApi, group, side)}
          />
          <SideMenu
            label="Join group"
            words={(side) => capitalized(sidePlaces[side])}
            has={(side) => groupOnSide(containerApi, group, side) !== undefined}
            onSide={(side) => joinNeighbour(containerApi, group, side)}
          />
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void closeTabs([...group.panels])}>
            Close group
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** A submenu of the four sides; a side with no group there is withheld. */
function SideMenu({
  label,
  words,
  has,
  onSide,
}: {
  label: string;
  words: (side: Side) => string;
  has: (side: Side) => boolean;
  onSide: (side: Side) => void;
}) {
  const offered = sides.filter(has);
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={offered.length === 0}>{label}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {sides.map((side) => (
          <DropdownMenuItem
            key={side}
            disabled={!offered.includes(side)}
            onSelect={() => onSide(side)}
          >
            {words(side)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
