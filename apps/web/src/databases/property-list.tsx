// "Properties" in a View's "…": all that its Database has, those the View shows first,
// in its order. They move by dragging, by Alt+↑ and Alt+↓, or by their arrows, and a
// switch shows or hides each. A press on one leads on to its setup.

import { titleColumn, type Property } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Switch } from "@loom/ui/components/switch";
import { cn } from "@loom/ui/lib/class-names";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { BrokenSign, withWhy, type Broken } from "./broken-formula.tsx";
import { TypeSign } from "./property-types.tsx";
import { DropLine, stepped, useDragOrder, useFocusAfter } from "./use-drag-order.tsx";
import type { ViewHandle } from "./view-changes.ts";

const lineClass =
  "flex min-h-row min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

export function PropertyList({
  properties,
  titleName,
  view,
  change,
  from,
  broken,
  open,
}: ViewHandle & {
  /** All of the Database's. */
  properties: readonly Property[];
  /** What the rows' titles are called. They show in every View, first. */
  titleName: string;
  /** The one the person comes back from, which has the focus. */
  from: string | undefined;
  /** The Formulas that don't work any more. */
  broken: ReadonlyMap<string, Broken>;
  /** Goes on to one of them, to the titles (`titleColumn`), or with null to a new one. */
  open: (id: string | null) => void;
}) {
  const lists = useRef<HTMLDivElement>(null);
  const lineOf = (id: string) =>
    lists.current?.querySelector<HTMLElement>(`[data-property="${id}"]`);
  useLayoutEffect(() => {
    if (from) lineOf(from)?.focus();
    // Only as it appears.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const shown = view.shown.flatMap((id) => properties.find((each) => each.id === id) ?? []);
  const hidden = properties.filter((each) => !shown.includes(each));
  const ids = shown.map(({ id }) => id);
  const focusAfter = useFocusAfter(ids);
  const place = (id: string, before: string | null) => change({ column: { id, before } });
  const order = useDragOrder({ ids, place });
  const step = (id: string, by: 1 | -1) => {
    const before = stepped(ids, id, by);
    if (before === undefined) return;
    const { activeElement } = document;
    focusAfter(() =>
      // An arrow that has nowhere on to go gives the focus to the name.
      activeElement instanceof HTMLButtonElement && !activeElement.disabled
        ? activeElement
        : lineOf(id),
    );
    place(id, before);
  };

  const lineFor = (property: Property) => {
    const { id, name, type } = property;
    const at = ids.indexOf(id);
    const isShown = at >= 0;
    return (
      <li
        key={id}
        className={cn("relative flex items-center gap-0.5", order.isDragged(id) && "opacity-50")}
        {...(isShown && order.target(id))}
        onKeyDown={(event) => {
          const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
          if (!isShown || !event.altKey || !by) return;
          event.preventDefault();
          step(id, by);
        }}
      >
        <DropLine edge={order.lineAt(id)} />
        <button
          type="button"
          data-property={id}
          {...withWhy(property, broken.get(id))}
          {...(isShown && order.source(id))}
          onClick={() => open(id)}
          className={lineClass}
        >
          <TypeSign type={type} />
          <span className="truncate">{name}</span>
          <BrokenSign broken={broken.get(id)} />
        </button>
        {isShown && (
          <>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${name} up`}
              disabled={at === 0}
              onClick={() => step(id, -1)}
            >
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${name} down`}
              disabled={at === ids.length - 1}
              onClick={() => step(id, 1)}
            >
              <ArrowDown />
            </Button>
          </>
        )}
        <Switch
          aria-label={`Show ${name}`}
          data-shows={id}
          className="mx-1.5"
          checked={isShown}
          onCheckedChange={(on) => {
            focusAfter(() => lists.current?.querySelector<HTMLElement>(`[data-shows="${id}"]`));
            change({ column: { id, shown: on } });
          }}
        />
      </li>
    );
  };
  return (
    <div ref={lists} className="flex flex-col gap-1.5">
      <div className="-mx-1 flex">
        <button
          type="button"
          data-property={titleColumn}
          onClick={() => open(titleColumn)}
          className={lineClass}
        >
          <TypeSign type="text" />
          <span className="truncate">{titleName}</span>
        </button>
      </div>
      {shown.length > 0 && (
        <ul aria-label="In this View" className="-mx-1 flex flex-col">
          {shown.map(lineFor)}
        </ul>
      )}
      {hidden.length > 0 && (
        <section aria-label="Not in this View">
          <h3 className="flex min-h-7 items-center px-1 text-xs text-muted-foreground">
            Not in this View
          </h3>
          <ul aria-label="Not in this View" className="-mx-1 flex flex-col">
            {hidden.map(lineFor)}
          </ul>
        </section>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="-ml-1.5 self-start touch:-ml-2.5"
        onClick={() => open(null)}
      >
        <Plus />
        Add a Property
      </Button>
    </div>
  );
}
