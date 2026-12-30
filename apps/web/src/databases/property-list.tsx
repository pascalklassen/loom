// "Properties" in a View's "…": all that its Database has, those the View shows first,
// in its order, with a switch that shows or hides each. A press on one leads on to its setup.

import { titleColumn, type Property } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Plus } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import type { Broken } from "./broken-formula.tsx";
import { lineClass, pressedLine, PropertyLines } from "./property-lines.tsx";
import { TypeSign } from "./property-types.tsx";
import type { ViewHandle } from "./view-changes.ts";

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
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (from) list.current?.querySelector<HTMLElement>(`[data-property="${from}"]`)?.focus();
    // Only as it appears.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={list} className="flex flex-col gap-1.5">
      <div className="-mx-1 flex">
        <button
          type="button"
          data-property={titleColumn}
          onClick={() => open(titleColumn)}
          className={cn(lineClass, pressedLine)}
        >
          <TypeSign type="text" />
          <span className="truncate">{titleName}</span>
        </button>
      </div>
      <PropertyLines
        properties={properties}
        picked={view.shown}
        words={{
          picked: t("databases.setup.inView"),
          others: t("databases.setup.notInView"),
          pick: (property) => t("databases.setup.show", { property }),
        }}
        place={(id, before) => change({ column: { id, before } })}
        pick={(id, shown) => change({ column: { id, shown } })}
        broken={broken}
        open={open}
      />
      <Button
        variant="ghost"
        size="sm"
        className="-ml-1.5 self-start touch:-ml-2.5"
        onClick={() => open(null)}
      >
        <Plus />
        {t("databases.setup.add")}
      </Button>
    </div>
  );
}
