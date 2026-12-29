// A value where it is only read: what its button says elsewhere, and no way to change it.

import type { Day, Property, StoredValue } from "@loom/contract";
import { heldValue, optionOf, valueInWords } from "@loom/databases";
import { cn } from "@loom/ui/lib/class-names";
import { useLinkNames } from "../../pages/linked-pages.ts";
import { OptionTag } from "./option-tag.tsx";

export function WordsOfValue({
  property,
  value,
  today,
}: {
  property: Property;
  value: StoredValue | null;
  today: Day;
}) {
  const titleOf = useLinkNames();
  const isPicked = property.options !== undefined;
  // One of a Choice or a Status, a list of Tags.
  const picked = isPicked ? [heldValue(property, value)].flat() : [];
  const words = valueInWords(property, value, { today, titleOf });
  return (
    <span
      title={words || undefined}
      className={cn(
        "flex min-h-7.5 min-w-10 items-center gap-1.5 px-2",
        property.type === "number" && "in-[td]:justify-end tabular-nums",
      )}
    >
      {isPicked ? (
        picked.flatMap((id) => {
          const option = optionOf(property, id);
          return option ? [<OptionTag key={option.id} option={option} />] : [];
        })
      ) : (
        <span className="truncate in-[td:not([data-set])]:max-w-56">{words}</span>
      )}
    </span>
  );
}
