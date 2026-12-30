// A group's header around its tabs: at the front a dotted grip, which drags the
// whole group; at the end Focus and the group's menu. Grip and Focus show only
// where there is another group. The menu does by click what a drag does: split,
// move the group, join a neighbour, focus, equalize the split and close.

import { t } from "@loom/language";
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
import { Ellipsis, GripVertical, Maximize2, Minimize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCloseTabs } from "./close-tabs.tsx";
import {
  canSplit,
  equalizeAround,
  groupOnSide,
  isFocused,
  joinNeighbour,
  moveGroup,
  sides,
  splitTab,
  toggleFocus,
  type Side,
} from "./docking.ts";
import { markGroupDrag } from "./drops.ts";

/** Whether the group is the only one, and whether it is focused, kept current. */
function useStanding(containerApi: DockviewApi, group: DockviewGroupPanel) {
  const [alone, setAlone] = useState(() => containerApi.groups.length < 2);
  const [focused, setFocused] = useState(() => isFocused(group));
  useEffect(() => {
    const read = () => {
      setAlone(containerApi.groups.length < 2);
      setFocused(isFocused(group));
    };
    read();
    const subscriptions = [
      containerApi.onDidLayoutChange(read),
      containerApi.onDidMaximizedGroupChange(read),
    ];
    return () => subscriptions.forEach((subscription) => subscription.dispose());
  }, [containerApi, group]);
  return { alone, focused };
}

/**
 * The grip: dragging it drags the whole group, as dragging the strip's empty
 * end does. It hands dockview the same transfer its own strip does.
 */
export function GroupGrip(props: IDockviewHeaderActionsProps) {
  const { alone } = useStanding(props.containerApi, props.group);
  return alone ? null : <Grip {...props} />;
}

function Grip({ containerApi, group }: IDockviewHeaderActionsProps) {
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
  return (
    // Not focusable: the group's menu moves it from the keyboard.
    <span
      ref={grip}
      draggable
      aria-hidden
      data-group-grip
      title={t("workbench.dragGroup")}
      className="flex h-full w-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground hover:text-foreground active:cursor-grabbing"
    >
      <GripVertical className="size-3.5" />
    </span>
  );
}

/** Focus and the group's menu, at the end of its header. */
export function GroupActions({ containerApi, group, activePanel }: IDockviewHeaderActionsProps) {
  const { alone, focused } = useStanding(containerApi, group);
  const closeTabs = useCloseTabs();
  return (
    <div className="flex h-full items-center gap-0.5 pr-2 pl-1">
      {(!alone || focused) && (
        <Button
          variant="toggle"
          size="icon-sm"
          aria-label={t("workbench.focusGroup")}
          aria-pressed={focused}
          onClick={() => toggleFocus(containerApi, group)}
        >
          {focused ? <Minimize2 /> : <Maximize2 />}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t("workbench.moreForGroup")}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" aria-label={t("workbench.moreForGroup")}>
          <DropdownMenuItem
            disabled={!activePanel || !canSplit(activePanel)}
            onSelect={() => activePanel && splitTab(activePanel, "right")}
          >
            {t("workbench.splitRight")}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!activePanel || !canSplit(activePanel)}
            onSelect={() => activePanel && splitTab(activePanel, "down")}
          >
            {t("workbench.splitDown")}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={alone && !focused}
            onSelect={() => toggleFocus(containerApi, group)}
          >
            {t(focused ? "workbench.leaveFocus" : "workbench.focusGroup")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={focused || alone} onSelect={() => equalizeAround(group)}>
            {t("workbench.equal")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <SideMenu
            label={t("workbench.moveGroup")}
            words={(side) => t(`workbench.toward.${side}`)}
            has={(side) => groupOnSide(containerApi, group, side) !== undefined}
            onSide={(side) => moveGroup(containerApi, group, side)}
          />
          <SideMenu
            label={t("workbench.joinGroup")}
            words={(side) => t(`workbench.groupAt.${side}`)}
            has={(side) => groupOnSide(containerApi, group, side) !== undefined}
            onSide={(side) => joinNeighbour(containerApi, group, side)}
          />
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void closeTabs([...group.panels])}>
            {t("workbench.closeGroup")}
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
