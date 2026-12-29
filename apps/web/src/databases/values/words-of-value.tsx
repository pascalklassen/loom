// A value where it is only read: what its button says elsewhere, and no way to change it.
// Where a Formula can't be worked out, Excel's code stands there too, with why on pointing.

import type { Day, Property, StoredValue } from "@loom/contract";
import { heldValue, optionOf, shownType, valueInWords, type Failure } from "@loom/databases";
import { cn } from "@loom/ui/lib/class-names";
import { usePageNames } from "../../pages/linked.ts";
import { OptionTag } from "./option-tag.tsx";

export function WordsOfValue({
  property,
  value,
  failure,
  today,
}: {
  property: Property;
  value: StoredValue | null;
  failure?: Failure | undefined;
  today: Day;
}) {
  const titleOf = usePageNames();
  const isPicked = property.options !== undefined;
  // One of a Choice or a Status, a list of Tags.
  const picked = isPicked ? [heldValue(property, value)].flat() : [];
  const words = failure?.error ?? valueInWords(property, value, { today, titleOf });
  return (
    <span
      title={(failure?.why ?? words) || undefined}
      className={cn(
        "flex min-h-7.5 min-w-10 items-center gap-1.5 px-2",
        shownType(property) === "number" && "in-[td]:justify-end tabular-nums",
      )}
    >
      {isPicked ? (
        picked.flatMap((id) => {
          const option = optionOf(property, id);
          return option ? [<OptionTag key={option.id} option={option} />] : [];
        })
      ) : (
        <span
          className={cn(
            "truncate in-[td:not([data-set])]:max-w-56",
            failure && "text-muted-foreground",
          )}
        >
          {words}
        </span>
      )}
    </span>
  );
}
