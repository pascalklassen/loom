// The bar of a number that has one, beside it where it stands as a value, and on a line of
// its own with the Property's name where a row is words: on a card and in a list.

import type { Day, Property, RowValues } from "@loom/contract";
import { barOf, valueInWords } from "@loom/databases";
import { cn } from "@loom/ui/lib/class-names";
import { Fragment } from "react";

/** Says nothing to a screen reader: the number beside it does. */
export function Bar({ full, className }: { full: number; className?: string }) {
  return (
    <span
      aria-hidden
      data-bar={full}
      className={cn(
        "h-1.5 min-w-10 shrink overflow-hidden rounded-full bg-foreground/15",
        className,
      )}
    >
      <span
        className="block h-full rounded-full bg-muted-foreground"
        style={{ width: `${full * 100}%` }}
      />
    </span>
  );
}

/** A line for each number of a row that has a bar. Nothing where the View shows none. */
export function RowBars({
  properties,
  values,
  today,
}: {
  properties: readonly Property[];
  values: RowValues;
  today: Day;
}) {
  const bars = properties.flatMap((property) => {
    const value = values[property.id] ?? null;
    const full = barOf(property, value);
    return full === null ? [] : [{ property, value, full }];
  });
  if (bars.length === 0) return null;
  return (
    // One under the other, so that they can be compared.
    <span className="grid max-w-72 grid-cols-[fit-content(50%)_1fr_auto] items-center gap-x-1.5 gap-y-0.5 pt-0.5 text-xs text-muted-foreground">
      {bars.map(({ property, value, full }) => (
        <Fragment key={property.id}>
          <span className="min-w-0 truncate">{property.name}</span>
          <Bar full={full} />
          <span className="text-right tabular-nums">
            {valueInWords(property, value, { today })}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
