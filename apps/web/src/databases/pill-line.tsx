// The pills of a Database's Views. They go on to a further line where there is room for all of
// them. Where part of the View is under a panel they keep to one, so that the rows under them
// stay as high as they are: the last ones stand in a menu then, and the one that shows never does.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { ChevronDown } from "lucide-react";
import { use, useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { RoomContext } from "./use-room.ts";

/** What stands around each pill. */
export const pillMark = (viewId: string) => ({ "data-pill": viewId });

/** The room between two of them, for "+", and for the menu, in pixels. */
const gap = 2;
const addRoom = 32;
const menuRoom = 84;

export function PillLine({
  line,
  views,
  shown,
  show,
  toFocus,
  add,
  children,
}: {
  line: RefObject<HTMLDivElement | null>;
  views: readonly { id: string; name: string }[];
  /** The one that shows. */
  shown: string;
  show: (viewId: string) => void;
  /** The one the keyboard went on to, which may not be drawn before it shows. */
  toFocus: RefObject<string | null>;
  /** The way to one more. */
  add: ReactNode;
  children: ReactNode;
}) {
  const { cut } = use(RoomContext);
  const [hidden, setHidden] = useState<readonly string[]>([]);
  const names = views.map(({ id, name }) => `${id} ${name}`).join("\n");
  useLayoutEffect(() => {
    const element = line.current!;
    const pills = [...element.querySelectorAll<HTMLElement>("[data-pill]")];
    for (const pill of pills) pill.hidden = false;
    // Measured once, all of them drawn: as the panel is dragged only the line gets narrower.
    const widths = cut ? pills.map(widthOf) : [];
    let last: string | null = null;
    const fit = (room: number) => {
      const left = cut ? pillsLeft(widths, shown, room) : [];
      if (left.join() === last) return;
      last = left.join();
      for (const pill of pills) pill.hidden = left.includes(pill.dataset["pill"]!);
      setHidden((now) => (now.join() === last ? now : left));
      const next = pills.find((pill) => pill.dataset["pill"] === toFocus.current);
      if (next && !next.hidden) {
        next.querySelector("button")?.focus();
        toFocus.current = null;
      }
    };
    fit(element.clientWidth);
    if (!cut) return;
    const observer = new ResizeObserver(([entry]) => fit(entry!.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [line, cut, names, shown, toFocus]);
  const others = views.filter(({ id }) => hidden.includes(id));
  return (
    <div
      ref={line}
      data-one-line={cut || undefined}
      className={cn(
        "group/pills flex min-w-0 items-center gap-x-0.5",
        cut ? "flex-1" : "flex-wrap gap-y-1.5",
      )}
    >
      {children}
      {others.length > 0 && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="pill" size="pill">
              {t("databases.view.moreViews", { count: others.length })}
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <TreeDropdownItems
            align="start"
            items={others.map(({ id, name }) => ({ label: name, run: () => show(id) }))}
          />
        </DropdownMenu>
      )}
      {add}
    </div>
  );
}

interface Pill {
  id: string;
  width: number;
}

/** The ids of those a line of this width has no room for, beside the one that shows. */
function pillsLeft(all: readonly Pill[], shown: string, width: number): string[] {
  const sum = all.reduce((total, pill) => total + pill.width, addRoom);
  if (sum <= width) return [];
  let room = width - addRoom - menuRoom - (all.find(({ id }) => id === shown)?.width ?? 0);
  const left: string[] = [];
  for (const pill of all) {
    if (pill.id === shown) continue;
    // Once one has no room the later ones have none either, so that their order holds.
    if (left.length === 0 && pill.width <= room) room -= pill.width;
    else left.push(pill.id);
  }
  return left;
}

/** How wide it is with the room after it, also of one whose name is cut off. */
function widthOf(pill: HTMLElement): Pill {
  const name = pill.querySelector<HTMLElement>(".truncate");
  const whole = pill.offsetWidth + (name ? name.scrollWidth - name.clientWidth : 0);
  return { id: pill.dataset["pill"]!, width: whole + gap };
}
