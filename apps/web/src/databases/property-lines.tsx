// Properties to pick from and to put in order: those that are picked first, in their order,
// and the others under a heading. The picked ones move by dragging, by Alt+↑ and Alt+↓, or
// by their arrows, where their order can be another, and a switch picks or drops each.

import type { Property } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DragHandle } from "@loom/ui/components/drag-handle";
import { Switch } from "@loom/ui/components/switch";
import { cn } from "@loom/ui/lib/class-names";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useRef } from "react";
import { BrokenSign, withWhy, type Broken } from "./broken-formula.tsx";
import { TypeSign } from "./property-types.tsx";
import { DropLine, stepped, useDragOrder, useFocusAfter } from "./use-drag-order.tsx";

export const lineClass = "flex min-h-row min-w-0 flex-1 items-center gap-2 rounded-lg px-2";
export const pressedLine =
  "text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

const stay = () => {};

export function PropertyLines({
  properties,
  picked: ids,
  words,
  place,
  pick,
  broken,
  open,
}: {
  /** All there are to pick from. */
  properties: readonly Property[];
  /** Those that are, by their ids, in order. */
  picked: readonly string[];
  words: {
    /** What the two lists are called: "In this View", "Not in this View". */
    picked: string;
    others: string;
    /** What a switch does to one: "Show Hours". */
    pick: (property: string) => string;
  };
  /** Without it they stay in the order they have. */
  place?: (id: string, before: string | null) => void;
  pick: (id: string, isPicked: boolean) => void;
  /** The Formulas that don't work any more. */
  broken?: ReadonlyMap<string, Broken>;
  /** Goes on to one of them; without it a line leads nowhere. */
  open?: (id: string) => void;
}) {
  const lists = useRef<HTMLDivElement>(null);
  const picked = ids.flatMap((id) => properties.find((each) => each.id === id) ?? []);
  const others = properties.filter((each) => !picked.includes(each));
  const shownIds = picked.map(({ id }) => id);
  const focusAfter = useFocusAfter(shownIds);
  const order = useDragOrder({ ids: shownIds, place: place ?? stay });
  const partOf = (id: string, part = "") =>
    lists.current?.querySelector<HTMLElement>(`[data-line="${id}"] ${part}`);
  const step = (id: string, by: 1 | -1) => {
    const before = stepped(shownIds, id, by);
    if (before === undefined) return;
    const { activeElement } = document;
    focusAfter(() =>
      // An arrow that has nowhere on to go gives the focus to the first of the line that can have it.
      activeElement instanceof HTMLButtonElement && !activeElement.disabled
        ? activeElement
        : partOf(id, "button:enabled"),
    );
    order.glides();
    place?.(id, before);
  };

  const lineFor = (property: Property) => {
    const { id, name, type } = property;
    const at = shownIds.indexOf(id);
    const isPicked = at >= 0;
    const moves = isPicked && place !== undefined;
    const says = (
      <>
        <TypeSign type={type} />
        <span className="truncate">{name}</span>
        <BrokenSign broken={broken?.get(id)} />
      </>
    );
    return (
      <li
        key={id}
        data-line={id}
        className={cn("relative flex items-center gap-0.5", order.isDragged(id) && "opacity-50")}
        {...(moves && order.target(id))}
        onKeyDown={(event) => {
          const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
          if (!moves || !event.altKey || !by) return;
          event.preventDefault();
          step(id, by);
        }}
      >
        <DropLine edge={order.lineAt(id)} />
        {moves && <DragHandle {...order.source(id)} className="-mr-1.5" />}
        {open ? (
          <button
            type="button"
            data-property={id}
            {...withWhy(property, broken?.get(id))}
            {...(moves && order.source(id))}
            onClick={() => open(id)}
            className={cn(lineClass, pressedLine)}
          >
            {says}
          </button>
        ) : (
          <span className={lineClass} {...(moves && order.source(id))}>
            {says}
          </span>
        )}
        {moves && (
          <>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t("databases.setup.up", { property: name })}
              disabled={at === 0}
              onClick={() => step(id, -1)}
            >
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t("databases.setup.down", { property: name })}
              disabled={at === shownIds.length - 1}
              onClick={() => step(id, 1)}
            >
              <ArrowDown />
            </Button>
          </>
        )}
        <Switch
          aria-label={words.pick(name)}
          className="mx-1.5"
          checked={isPicked}
          onCheckedChange={(on) => {
            focusAfter(() => partOf(id, "[role=switch]"));
            pick(id, on);
          }}
        />
      </li>
    );
  };
  return (
    <div ref={lists} className="flex flex-col gap-1.5">
      {picked.length > 0 && (
        <ul aria-label={words.picked} className="-mx-1 flex flex-col">
          {picked.map(lineFor)}
        </ul>
      )}
      {others.length > 0 && (
        <section aria-label={words.others}>
          <h3 className="flex min-h-7 items-center px-1 text-xs text-muted-foreground">
            {words.others}
          </h3>
          <ul aria-label={words.others} className="-mx-1 flex flex-col">
            {others.map(lineFor)}
          </ul>
        </section>
      )}
    </div>
  );
}
